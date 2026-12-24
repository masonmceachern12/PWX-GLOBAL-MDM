package com.pwxglobal.mdmagent

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.util.concurrent.TimeUnit

class PwxSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    @SuppressLint("HardwareIds")
    override suspend fun doWork(): Result {
        val serverUrl = PwxConfig.serverUrl(applicationContext)
        val token = PwxConfig.checkinToken(applicationContext)
        if (!serverUrl.startsWith("http") || token.isBlank()) return Result.failure()

        val deviceId = Settings.Secure.getString(
            applicationContext.contentResolver,
            Settings.Secure.ANDROID_ID
        ) ?: "android-device"

        val batteryIntent = applicationContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val batteryPct = if (level >= 0 && scale > 0) (level * 100) / scale else JSONObject.NULL

        val body = JSONObject().apply {
            put("deviceId", deviceId)
            put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}")
            put("platform", "Android")
            put("osVersion", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
            put("model", "${Build.MANUFACTURER} ${Build.MODEL}")
            put("serialNumber", deviceId)
            put("diskEncrypted", true)
            put("passcodeCompliant", true)
            put("batteryPct", batteryPct)
            put("agentVersionCode", PwxPolicyEnforcer.currentVersionCode(applicationContext))
            put("lastUpdateStatus", PwxConfig.lastUpdateStatus(applicationContext))
            put("accessibilityEnabled", PwxRemoteAccessibilityService.isEnabled())
            put("remoteSessionActive", PwxRemoteAccessibilityService.isAnySessionActive())
        }

        return try {
            val conn = (URL("$serverUrl/api/mdm/dpc/sync").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 20000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "application/json")
            }
            OutputStreamWriter(conn.outputStream).use { it.write(body.toString()) }
            val code = conn.responseCode
            if (code !in 200..299) return Result.retry()

            val respText = conn.inputStream.bufferedReader().use { it.readText() }
            val resp = JSONObject(respText)
            val policy = resp.optJSONObject("policy")
            val scripts = resp.optJSONArray("scripts")
            val commands = resp.optJSONArray("pendingCommands")
            val hasExplicitUpdate = (0 until (commands?.length() ?: 0)).any { idx ->
                commands?.optJSONObject(idx)?.optString("type") == "UPDATE_AGENT"
            }
            val hasExplicitPlayInstall = (0 until (commands?.length() ?: 0)).any { idx ->
                val t = commands?.optJSONObject(idx)?.optString("type")
                t == "INSTALL_PLAY_APPS" || t == "UPDATE_ALL_PLAY_APPS"
            }
            val initialUpdateStatus = PwxConfig.lastUpdateStatus(applicationContext)
            if (policy != null) {
                PwxPolicyEnforcer.applyPolicy(
                    applicationContext,
                    policy,
                    skipAutoOta = hasExplicitUpdate,
                    skipAutoPlayInstall = hasExplicitPlayInstall
                )
            }

            // Auto-run newly published/updated enabled scripts targeting this device or all devices
            val logsToSend = JSONArray()
            if (scripts != null) {
                val executedKeys = PwxConfig.lastScriptVersions(applicationContext).toMutableSet()
                for (i in 0 until scripts.length()) {
                    val s = scripts.optJSONObject(i) ?: continue
                    if (!s.optBoolean("enabled", true)) continue
                    val scope = s.optString("targetScope", "all")
                    val targetDev = s.optString("targetDeviceId", "")
                    if (scope == "device" && targetDev != deviceId) continue
                    val scriptId = s.optString("id", "")
                    val updatedAt = s.optString("updatedAtIso", "")
                    val key = "$scriptId:$updatedAt"
                    if (scriptId.isNotEmpty() && !executedKeys.contains(key)) {
                        val log = PwxScriptRunner.runScript(
                            applicationContext,
                            scriptId,
                            s.optString("name", scriptId),
                            s.optJSONArray("actions") ?: JSONArray(),
                            policy
                        )
                        logsToSend.put(log)
                        executedKeys.add(key)
                    }
                }
                PwxConfig.setLastScriptVersions(applicationContext, executedKeys)
            }

            if (commands != null) {
                for (i in 0 until commands.length()) {
                    val cmd = commands.optJSONObject(i) ?: continue
                    val log = PwxPolicyEnforcer.executeCommand(
                        applicationContext,
                        cmd.optString("type", ""),
                        policy,
                        cmd.optJSONObject("payload"),
                        scripts
                    )
                    if (log != null) logsToSend.put(log)
                }
            }

            val hasExplicitAvScan = (0 until (commands?.length() ?: 0)).any { idx ->
                commands?.optJSONObject(idx)?.optString("type") == "SCAN_ANTIVIRUS"
            }
            if (!hasExplicitAvScan && (policy?.optBoolean("avScanEnabled", true) != false)) {
                val intervalHours = (policy?.optInt("avScanIntervalHours", 6) ?: 6).coerceIn(1, 168)
                val intervalMs = intervalHours * 60L * 60L * 1000L
                val lastScan = PwxConfig.lastAvScanMs(applicationContext)
                if (System.currentTimeMillis() - lastScan >= intervalMs) {
                    val autoSuspend = policy?.optBoolean("avAutoSuspendMalicious", false) ?: false
                    val avLog = PwxAntivirusScanner.scanAndReport(
                        context = applicationContext,
                        serverUrl = serverUrl,
                        token = token,
                        autoSuspendMalicious = autoSuspend,
                        forceFullScan = false
                    )
                    if (avLog != null) logsToSend.put(avLog)
                }
            }

            if (logsToSend.length() > 0) {
                postScriptLogs(serverUrl, token, deviceId, logsToSend)
            }

            val finalUpdateStatus = PwxConfig.lastUpdateStatus(applicationContext)
            if (finalUpdateStatus != initialUpdateStatus && finalUpdateStatus.isNotBlank()) {
                reportUpdateStatus(serverUrl, token, body, finalUpdateStatus)
            }

            PwxConfig.setLastSync(applicationContext, Instant.now().toString())
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    private fun postScriptLogs(serverUrl: String, token: String, deviceId: String, logs: JSONArray) {
        try {
            val payload = JSONObject().apply {
                put("deviceId", deviceId)
                put("logs", logs)
            }
            val conn = (URL("$serverUrl/api/mdm/dpc/script-logs").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 12000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "application/json")
            }
            OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
            conn.responseCode
        } catch (_: Exception) {}
    }

    private fun reportUpdateStatus(serverUrl: String, token: String, baseBody: JSONObject, status: String) {
        try {
            val payload = JSONObject(baseBody.toString()).apply {
                put("agentVersionCode", PwxPolicyEnforcer.currentVersionCode(applicationContext))
                put("lastUpdateStatus", status)
            }
            val conn = (URL("$serverUrl/api/mdm/dpc/sync").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "application/json")
            }
            OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
            conn.responseCode
            conn.disconnect()
        } catch (_: Exception) {}
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "pwx_mdm_periodic_sync"
        private const val MANUAL_WORK_NAME = "pwx_mdm_manual_sync"

        fun schedulePeriodic(context: Context, replaceExisting: Boolean = false) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<PwxSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                if (replaceExisting) ExistingPeriodicWorkPolicy.UPDATE else ExistingPeriodicWorkPolicy.KEEP,
                req
            )
        }

        fun runNow(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<PwxSyncWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                MANUAL_WORK_NAME,
                ExistingWorkPolicy.KEEP,
                req
            )
        }
    }
}
