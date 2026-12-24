package com.pwxglobal.mdmagent

import android.annotation.SuppressLint
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Silent background APK hash scanner for enterprise MDM / EDR.
 * Computes SHA-256 digests of installed non-system APKs and reports ONLY package
 * metadata and hashes to the authenticated server-side antivirus proxy
 * (`/api/mdm/dpc/av/scan`). Never shows notifications, toasts, or scan dialogs
 * on the device. Never reads or uploads personal files or user data.
 */
object PwxAntivirusScanner {
    private val HIGH_RISK_PERMS = setOf(
        "android.permission.BIND_ACCESSIBILITY_SERVICE",
        "android.permission.READ_SMS",
        "android.permission.SEND_SMS",
        "android.permission.RECEIVE_SMS",
        "android.permission.READ_CALL_LOG",
        "android.permission.REQUEST_INSTALL_PACKAGES",
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.BIND_DEVICE_ADMIN",
        "android.permission.RECORD_AUDIO",
        "android.permission.READ_CONTACTS",
        "android.permission.PROCESS_OUTGOING_CALLS",
    )

    @SuppressLint("HardwareIds")
    fun scanAndReport(
        context: Context,
        serverUrl: String,
        token: String,
        autoSuspendMalicious: Boolean,
        forceFullScan: Boolean = false
    ): JSONObject? {
        if (!serverUrl.startsWith("https://") || token.isBlank()) return null

        val pm = context.packageManager
        val deviceId = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ANDROID_ID
        ) ?: "android-device"

        val installed = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getInstalledPackages(PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong()))
            } else {
                @Suppress("DEPRECATION")
                pm.getInstalledPackages(PackageManager.GET_PERMISSIONS)
            }
        } catch (_: Throwable) {
            return null
        }

        val previousHashes = if (forceFullScan) emptySet() else PwxConfig.avScannedHashes(context)
        val currentHashes = mutableSetOf<String>()
        val items = JSONArray()

        for (pkgInfo in installed) {
            val appInfo = pkgInfo.applicationInfo ?: continue
            val pkgName = pkgInfo.packageName ?: continue
            if (pkgName == context.packageName) continue

            val isPureSystem = (appInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0 &&
                (appInfo.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0
            if (isPureSystem) continue

            val srcPath = appInfo.sourceDir ?: continue
            val apkFile = File(srcPath)
            if (!apkFile.exists() || !apkFile.canRead() || apkFile.length() > 150L * 1024L * 1024L) {
                continue
            }

            val sha256 = sha256Hex(apkFile) ?: continue
            val verCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pkgInfo.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pkgInfo.versionCode.toLong()
            }
            val cacheKey = "$pkgName:$verCode:$sha256"
            currentHashes.add(cacheKey)

            if (!forceFullScan && previousHashes.contains(cacheKey)) {
                continue
            }

            val installer = try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    pm.getInstallSourceInfo(pkgName).installingPackageName ?: ""
                } else {
                    @Suppress("DEPRECATION")
                    pm.getInstallerPackageName(pkgName) ?: ""
                }
            } catch (_: Throwable) {
                ""
            }

            val appLabel = try {
                pm.getApplicationLabel(appInfo).toString().take(80)
            } catch (_: Throwable) {
                pkgName
            }

            val riskyPerms = JSONArray()
            val reqPerms = pkgInfo.requestedPermissions
            if (reqPerms != null) {
                for (perm in reqPerms) {
                    if (HIGH_RISK_PERMS.contains(perm)) {
                        riskyPerms.put(perm.substringAfterLast('.'))
                    }
                }
            }

            items.put(JSONObject().apply {
                put("packageName", pkgName)
                put("appName", appLabel)
                put("versionName", (pkgInfo.versionName ?: "").take(40))
                put("versionCode", verCode)
                put("sha256", sha256)
                put("installerPackage", installer.take(120))
                put("sizeBytes", apkFile.length())
                put("riskyPermissions", riskyPerms)
            })

            if (items.length() >= 80) break
        }

        // Update timestamp silently even when nothing new needs scanning
        PwxConfig.setLastAvScanMs(context, System.currentTimeMillis())

        if (items.length() == 0 && !forceFullScan) {
            PwxConfig.setAvScannedHashes(context, currentHashes)
            return null
        }

        val payload = JSONObject().apply {
            put("deviceId", deviceId)
            put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}")
            put("fullScan", forceFullScan)
            put("apps", items)
        }

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$serverUrl/api/mdm/dpc/av/scan").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 25000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "application/json")
            }
            OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
            if (conn.responseCode !in 200..299) {
                return null
            }
            val respText = conn.inputStream.bufferedReader().use { it.readText() }
            val resp = JSONObject(respText)

            PwxConfig.setAvScannedHashes(context, currentHashes)

            // Silent auto-remediation if policy enables suspending confirmed malicious apps
            val maliciousArr = resp.optJSONArray("maliciousPackages")
            val shouldSuspend = autoSuspendMalicious || resp.optBoolean("autoSuspend", false)
            val suspendedList = mutableListOf<String>()
            if (shouldSuspend && maliciousArr != null && maliciousArr.length() > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
                val admin = PwxDeviceAdminReceiver.componentName(context)
                if (dpm.isDeviceOwnerApp(context.packageName)) {
                    for (i in 0 until maliciousArr.length()) {
                        val pkg = maliciousArr.optString(i, "").trim()
                        if (pkg.isNotEmpty() && pkg != context.packageName) {
                            suspendedList.add(pkg)
                        }
                    }
                    if (suspendedList.isNotEmpty()) {
                        runCatching { dpm.setPackagesSuspended(admin, suspendedList.toTypedArray(), true) }
                    }
                }
            }

            val scannedCount = resp.optInt("scannedCount", items.length())
            val threatsCount = resp.optInt("threatsCount", 0)
            val provider = resp.optString("provider", "local_heuristic")
            val steps = JSONArray().apply {
                put(JSONObject().apply {
                    put("index", 0)
                    put("action", "avScan($provider)")
                    put("status", "ok")
                    put("message", "Scanned $scannedCount app(s), $threatsCount threat(s) flagged${if (suspendedList.isNotEmpty()) ", auto-suspended ${suspendedList.size}" else ""}.")
                })
            }
            JSONObject().apply {
                put("scriptId", "silent_av_scan")
                put("scriptName", "Background Antivirus Scan")
                put("ok", true)
                put("steps", steps)
            }
        } catch (_: Throwable) {
            null
        } finally {
            runCatching { conn?.disconnect() }
        }
    }

    private fun sha256Hex(file: File): String? {
        return try {
            val md = MessageDigest.getInstance("SHA-256")
            FileInputStream(file).use { input ->
                val buf = ByteArray(16 * 1024)
                while (true) {
                    val read = input.read(buf)
                    if (read <= 0) break
                    md.update(buf, 0, read)
                }
            }
            val bytes = md.digest()
            val sb = StringBuilder(bytes.size * 2)
            for (b in bytes) {
                val v = b.toInt() and 0xFF
                sb.append(HEX[v ushr 4])
                sb.append(HEX[v and 0x0F])
            }
            sb.toString()
        } catch (_: Throwable) {
            null
        }
    }

    private val HEX = "0123456789abcdef".toCharArray()
}
