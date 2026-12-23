package com.pwxglobal.mdmagent

import android.app.PendingIntent
import android.app.WallpaperManager
import android.app.admin.DevicePolicyManager
import android.app.admin.SystemUpdatePolicy
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.graphics.BitmapFactory
import android.os.Build
import android.os.UserManager
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object PwxPolicyEnforcer {
    fun applyPolicy(context: Context, policy: JSONObject, forceWallpaper: Boolean = false) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = PwxDeviceAdminReceiver.componentName(context)
        if (!dpm.isDeviceOwnerApp(context.packageName)) return

        fun toggleRestriction(key: String, disabled: Boolean) {
            try {
                if (disabled) dpm.addUserRestriction(admin, key)
                else dpm.clearUserRestriction(admin, key)
            } catch (_: Exception) {}
        }

        // Passcode, Wipe Attempts & Lock Timeout
        try {
            dpm.setCameraDisabled(admin, policy.optBoolean("cameraDisabled", false))
            dpm.setScreenCaptureDisabled(admin, policy.optBoolean("screenCaptureDisabled", false))
            val minLen = policy.optInt("minPasswordLength", 6).coerceIn(4, 16)
            val quality = policy.optString("passwordQuality", "NUMERIC_COMPLEX")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val complexity = when (quality) {
                    "COMPLEX", "ALPHANUMERIC" -> DevicePolicyManager.PASSWORD_COMPLEXITY_HIGH
                    "NUMERIC_COMPLEX", "ALPHABETIC" -> DevicePolicyManager.PASSWORD_COMPLEXITY_MEDIUM
                    "NUMERIC" -> DevicePolicyManager.PASSWORD_COMPLEXITY_LOW
                    else -> when {
                        minLen >= 8 -> DevicePolicyManager.PASSWORD_COMPLEXITY_HIGH
                        minLen >= 6 -> DevicePolicyManager.PASSWORD_COMPLEXITY_MEDIUM
                        else -> DevicePolicyManager.PASSWORD_COMPLEXITY_LOW
                    }
                }
                dpm.setRequiredPasswordComplexity(complexity)
            } else {
                @Suppress("DEPRECATION")
                dpm.setPasswordMinimumLength(admin, minLen)
                @Suppress("DEPRECATION")
                val dpmQuality = when (quality) {
                    "NUMERIC" -> DevicePolicyManager.PASSWORD_QUALITY_NUMERIC
                    "NUMERIC_COMPLEX" -> DevicePolicyManager.PASSWORD_QUALITY_NUMERIC_COMPLEX
                    "ALPHABETIC" -> DevicePolicyManager.PASSWORD_QUALITY_ALPHABETIC
                    "ALPHANUMERIC" -> DevicePolicyManager.PASSWORD_QUALITY_ALPHANUMERIC
                    "COMPLEX" -> DevicePolicyManager.PASSWORD_QUALITY_COMPLEX
                    else -> DevicePolicyManager.PASSWORD_QUALITY_UNSPECIFIED
                }
                @Suppress("DEPRECATION")
                dpm.setPasswordQuality(admin, dpmQuality)
            }

            val maxFailed = policy.optInt("maximumFailedPasswordsForWipe", 0)
            dpm.setMaximumFailedPasswordsForWipe(admin, maxFailed.coerceIn(0, 100))

            val maxLockSec = policy.optInt("maximumTimeToLockSeconds", 0)
            dpm.setMaximumTimeToLock(admin, if (maxLockSec > 0) maxLockSec.toLong() * 1000L else 0L)
        } catch (_: Exception) {}

        // Hardware & System Restrictions (all 21)
        toggleRestriction(UserManager.DISALLOW_USB_FILE_TRANSFER, policy.optBoolean("usbFileTransferDisabled", false))
        toggleRestriction(UserManager.DISALLOW_DEBUGGING_FEATURES, !policy.optBoolean("debuggingFeaturesAllowed", false))
        toggleRestriction(UserManager.DISALLOW_FACTORY_RESET, policy.optBoolean("factoryResetDisabled", false))
        toggleRestriction(UserManager.DISALLOW_INSTALL_APPS, policy.optBoolean("installAppsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_UNINSTALL_APPS, policy.optBoolean("uninstallAppsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_SET_WALLPAPER, policy.optBoolean("setWallpaperDisabled", false))
        toggleRestriction(UserManager.DISALLOW_BLUETOOTH, policy.optBoolean("bluetoothDisabled", false))
        toggleRestriction(UserManager.DISALLOW_CONFIG_WIFI, policy.optBoolean("wifiConfigDisabled", false))
        toggleRestriction(UserManager.DISALLOW_CONFIG_TETHERING, policy.optBoolean("tetheringConfigDisabled", false))
        toggleRestriction(UserManager.DISALLOW_MOUNT_PHYSICAL_MEDIA, policy.optBoolean("mountPhysicalMediaDisabled", false))
        toggleRestriction(UserManager.DISALLOW_SAFE_BOOT, policy.optBoolean("safeBootDisabled", false))
        toggleRestriction(UserManager.DISALLOW_OUTGOING_BEAM, policy.optBoolean("outgoingBeamDisabled", false))
        toggleRestriction(UserManager.DISALLOW_SMS, policy.optBoolean("smsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_OUTGOING_CALLS, policy.optBoolean("outgoingCallsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_ADJUST_VOLUME, policy.optBoolean("adjustVolumeDisabled", false))
        toggleRestriction(UserManager.DISALLOW_ADD_USER, policy.optBoolean("addUserDisabled", false))
        toggleRestriction(UserManager.DISALLOW_REMOVE_USER, policy.optBoolean("removeUserDisabled", false))
        toggleRestriction(UserManager.DISALLOW_MODIFY_ACCOUNTS, policy.optBoolean("modifyAccountsDisabled", false))

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            toggleRestriction(UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES_GLOBALLY, policy.optBoolean("blockUnknownSources", true))
        } else {
            toggleRestriction(UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES, policy.optBoolean("blockUnknownSources", true))
        }

        try {
            dpm.setStatusBarDisabled(admin, policy.optBoolean("statusBarDisabled", false))
        } catch (_: Exception) {}

        // Location Mode
        val locMode = policy.optString("locationMode", "LOCATION_MODE_UNSPECIFIED")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                when (locMode) {
                    "LOCATION_ENFORCED" -> {
                        dpm.setLocationEnabled(admin, true)
                        toggleRestriction(UserManager.DISALLOW_CONFIG_LOCATION, true)
                    }
                    "LOCATION_DISABLED" -> {
                        dpm.setLocationEnabled(admin, false)
                        toggleRestriction(UserManager.DISALLOW_CONFIG_LOCATION, true)
                    }
                    "LOCATION_USER_CHOICE" -> toggleRestriction(UserManager.DISALLOW_CONFIG_LOCATION, false)
                }
            } catch (_: Exception) {}
        }

        // Always-On VPN
        val vpnPkg = policy.optString("alwaysOnVpnPackage", "").trim()
        val vpnLockdown = policy.optBoolean("alwaysOnVpnLockdown", false)
        try {
            if (vpnPkg.isNotEmpty()) {
                dpm.setAlwaysOnVpnPackage(admin, vpnPkg, vpnLockdown)
            } else {
                dpm.setAlwaysOnVpnPackage(admin, null, false)
            }
        } catch (_: Exception) {}

        // System Updates & Stay-On Power
        try {
            when (policy.optString("systemUpdateType", "SYSTEM_UPDATE_TYPE_UNSPECIFIED")) {
                "AUTOMATIC" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createAutomaticInstallPolicy())
                "WINDOWED" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createWindowedInstallPolicy(120, 300))
                "POSTPONE" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createPostponeInstallPolicy())
            }
        } catch (_: Exception) {}

        try {
            val stayOn = policy.optBoolean("stayOnPluggedIn", false)
            dpm.setGlobalSetting(admin, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, if (stayOn) "7" else "0")
        } catch (_: Exception) {}

        // Lock Screen & Support Messages
        val lockMsg = policy.optString("lockScreenMessage", "")
        val supportMsg = policy.optString("shortSupportMessage", "")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                dpm.setDeviceOwnerLockScreenInfo(admin, lockMsg.ifBlank { null })
                dpm.setShortSupportMessage(admin, supportMsg.ifBlank { null })
            } catch (_: Exception) {}
        }

        // Kiosk Mode & Features (automatically clears when blanked)
        val kioskPkg = policy.optString("kioskPackageName", "").trim()
        try {
            if (kioskPkg.isNotEmpty()) {
                dpm.setLockTaskPackages(admin, arrayOf(kioskPkg, context.packageName))
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    var features = DevicePolicyManager.LOCK_TASK_FEATURE_NONE
                    if (!policy.optBoolean("kioskDisablePowerMenu", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_GLOBAL_ACTIONS
                    }
                    if (!policy.optBoolean("kioskDisableStatusBar", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO
                    }
                    dpm.setLockTaskFeatures(admin, features)
                }
            } else {
                dpm.setLockTaskPackages(admin, emptyArray())
            }
        } catch (_: Exception) {}

        // Blocked Apps (hide new ones AND unhide removed ones without re-enrolling)
        val newBlocked = mutableSetOf<String>()
        val blocked = policy.optJSONArray("blockedPackages")
        if (blocked != null) {
            for (i in 0 until blocked.length()) {
                val pkg = blocked.optString(i, "").trim()
                if (pkg.isNotEmpty() && pkg != context.packageName) {
                    newBlocked.add(pkg)
                }
            }
        }
        val prevBlocked = PwxConfig.lastBlocked(context)
        for (pkg in prevBlocked - newBlocked) {
            try {
                dpm.setApplicationHidden(admin, pkg, false)
            } catch (_: Exception) {}
        }
        for (pkg in newBlocked) {
            try {
                dpm.setApplicationHidden(admin, pkg, true)
            } catch (_: Exception) {}
        }
        PwxConfig.setLastBlocked(context, newBlocked)

        // Custom Wallpaper across ALL Android brands
        val wallpaperUrl = policy.optString("wallpaperUrl", "").trim()
        if (wallpaperUrl.startsWith("https://") && (forceWallpaper || wallpaperUrl != PwxConfig.lastWallpaper(context))) {
            if (applyWallpaperFromUrl(context, wallpaperUrl)) {
                PwxConfig.setLastWallpaper(context, wallpaperUrl)
            }
        }

        // Auto-install newly added silent APK URLs (no re-enrollment needed)
        val apkUrlsArr = policy.optJSONArray("silentInstallApkUrls")
        if (apkUrlsArr != null) {
            val desiredUrls = mutableSetOf<String>()
            val newUrls = JSONArray()
            val alreadyInstalled = PwxConfig.lastInstalledApks(context)
            for (i in 0 until apkUrlsArr.length()) {
                val u = apkUrlsArr.optString(i, "").trim()
                if (u.startsWith("https://")) {
                    desiredUrls.add(u)
                    if (!alreadyInstalled.contains(u)) {
                        newUrls.put(u)
                    }
                }
            }
            if (newUrls.length() > 0) {
                val okUrls = installApks(context, newUrls)
                PwxConfig.setLastInstalledApks(context, (alreadyInstalled.intersect(desiredUrls)) + okUrls)
            } else {
                PwxConfig.setLastInstalledApks(context, alreadyInstalled.intersect(desiredUrls))
            }
        }

        // Silent OTA Agent Self-Update (same signing key + higher versionCode = zero re-enroll)
        val updateUrl = policy.optString("agentUpdateUrl", "").trim()
        val updateVer = policy.optInt("agentUpdateVersionCode", 0)
        if (updateUrl.startsWith("https://") && updateVer > 0) {
            selfUpdateAgentIfNeeded(context, updateUrl, updateVer, force = false)
        }
    }

    fun applyWallpaperFromUrl(context: Context, imageUrl: String): Boolean {
        return try {
            val conn = (URL(imageUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10000
                readTimeout = 15000
                instanceFollowRedirects = true
            }
            conn.inputStream.use { stream ->
                val bitmap = BitmapFactory.decodeStream(stream) ?: return false
                val wm = WallpaperManager.getInstance(context)
                wm.setBitmap(bitmap)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    wm.setBitmap(bitmap, null, true, WallpaperManager.FLAG_LOCK)
                }
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    fun currentVersionCode(context: Context): Int {
        return try {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode.toInt()
            } else {
                @Suppress("DEPRECATION")
                info.versionCode
            }
        } catch (_: Exception) {
            1
        }
    }

    fun installApks(context: Context, urls: JSONArray?): Set<String> {
        val succeeded = mutableSetOf<String>()
        if (urls == null) return succeeded
        val installer = context.packageManager.packageInstaller
        for (i in 0 until urls.length()) {
            val apkUrl = urls.optString(i, "").trim()
            if (!apkUrl.startsWith("https://")) continue
            try {
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                val sessionId = installer.createSession(params)
                installer.openSession(sessionId).use { session ->
                    val conn = (URL(apkUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 10000
                        readTimeout = 60000
                        instanceFollowRedirects = true
                    }
                    conn.inputStream.use { input ->
                        session.openWrite("pwx_$i.apk", 0, -1).use { out ->
                            input.copyTo(out)
                            session.fsync(out)
                        }
                    }
                    val intent = Intent(context, MainActivity::class.java)
                    val pi = PendingIntent.getActivity(
                        context,
                        sessionId,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                    )
                    session.commit(pi.intentSender)
                }
                succeeded.add(apkUrl)
            } catch (_: Exception) {}
        }
        return succeeded
    }

    fun selfUpdateAgentIfNeeded(context: Context, updateUrl: String, targetVersionCode: Int, force: Boolean) {
        if (!updateUrl.startsWith("https://")) return
        val curVer = currentVersionCode(context)
        if (!force && (targetVersionCode <= curVer || PwxConfig.lastUpdateAttemptVersion(context) == targetVersionCode)) {
            return
        }
        PwxConfig.setLastUpdateAttemptVersion(context, targetVersionCode)
        val arr = JSONArray().apply { put(updateUrl) }
        installApks(context, arr)
    }

    fun executeCommand(context: Context, commandType: String, policy: JSONObject?) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = PwxDeviceAdminReceiver.componentName(context)
        if (!dpm.isDeviceOwnerApp(context.packageName)) return
        when (commandType) {
            "LOCK" -> try { dpm.lockNow() } catch (_: Exception) {}
            "REBOOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try { dpm.reboot(admin) } catch (_: Exception) {}
            }
            "WIPE" -> try { dpm.wipeData(0) } catch (_: Exception) {}
            "SET_WALLPAPER" -> if (policy != null) applyPolicy(context, policy, forceWallpaper = true)
            "REFRESH_POLICY" -> if (policy != null) applyPolicy(context, policy, forceWallpaper = false)
            "INSTALL_APKS" -> {
                val installed = installApks(context, policy?.optJSONArray("silentInstallApkUrls"))
                if (installed.isNotEmpty()) {
                    PwxConfig.setLastInstalledApks(context, PwxConfig.lastInstalledApks(context) + installed)
                }
            }
            "UPDATE_AGENT" -> {
                val url = policy?.optString("agentUpdateUrl", "")?.trim() ?: ""
                val ver = policy?.optInt("agentUpdateVersionCode", 0) ?: 0
                if (url.startsWith("https://")) {
                    selfUpdateAgentIfNeeded(context, url, ver, force = true)
                }
            }
        }
    }
}
