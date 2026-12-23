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
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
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
        }

        return try {
            val conn = (URL("$serverUrl/api/mdm/dpc/sync").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 15000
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
            if (policy != null) {
                PwxPolicyEnforcer.applyPolicy(applicationContext, policy)
            }
            val commands = resp.optJSONArray("pendingCommands")
            if (commands != null) {
                for (i in 0 until commands.length()) {
                    val cmd = commands.optJSONObject(i) ?: continue
                    PwxPolicyEnforcer.executeCommand(
                        applicationContext,
                        cmd.optString("type", ""),
                        policy
                    )
                }
            }
            PwxConfig.setLastSync(applicationContext, Instant.now().toString())
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "pwx_mdm_periodic_sync"

        fun schedulePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<PwxSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req
            )
        }

        fun runNow(context: Context) {
            val req = OneTimeWorkRequestBuilder<PwxSyncWorker>().build()
            WorkManager.getInstance(context).enqueue(req)
        }
    }
}
