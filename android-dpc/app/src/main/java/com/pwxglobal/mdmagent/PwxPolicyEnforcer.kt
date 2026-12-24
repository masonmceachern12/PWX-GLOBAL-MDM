package com.pwxglobal.mdmagent

import android.app.PendingIntent
import android.app.WallpaperManager
import android.app.admin.DevicePolicyManager
import android.app.admin.SystemUpdatePolicy
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.graphics.BitmapFactory
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.UserManager
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object PwxPolicyEnforcer {
    private val installLock = Any()

    fun applyPolicy(
        context: Context,
        policy: JSONObject,
        forceWallpaper: Boolean = false,
        skipAutoOta: Boolean = false,
        skipAutoPlayInstall: Boolean = false
    ) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = PwxDeviceAdminReceiver.componentName(context)
        if (!dpm.isDeviceOwnerApp(context.packageName)) return

        fun toggleRestriction(key: String, disabled: Boolean) {
            try {
                if (disabled) dpm.addUserRestriction(admin, key)
                else dpm.clearUserRestriction(admin, key)
            } catch (_: Exception) {}
        }

        // 1. Passcode, Expiration, History, Lock Timeout & Wipe Attempts
        try {
            dpm.setCameraDisabled(admin, policy.optBoolean("cameraDisabled", false))
            dpm.setScreenCaptureDisabled(admin, policy.optBoolean("screenCaptureDisabled", false))
            dpm.setMasterVolumeMuted(admin, policy.optBoolean("masterVolumeMuted", false))
            dpm.setKeyguardDisabled(admin, policy.optBoolean("keyguardDisabled", false))
            dpm.setStatusBarDisabled(admin, policy.optBoolean("statusBarDisabled", false))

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

            val expDays = policy.optInt("passwordExpirationTimeoutDays", 0)
            @Suppress("DEPRECATION")
            dpm.setPasswordExpirationTimeout(admin, if (expDays > 0) expDays.toLong() * 86_400_000L else 0L)

            val historyLen = policy.optInt("passwordHistoryLength", 0)
            @Suppress("DEPRECATION")
            dpm.setPasswordHistoryLength(admin, historyLen.coerceIn(0, 100))
        } catch (_: Exception) {}

        // 2. Keyguard Disabled Features
        try {
            var kgFlags = DevicePolicyManager.KEYGUARD_DISABLE_FEATURES_NONE
            if (policy.optBoolean("keyguardDisableSecureCamera", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_SECURE_CAMERA
            if (policy.optBoolean("keyguardDisableSecureNotifications", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_SECURE_NOTIFICATIONS
            if (policy.optBoolean("keyguardDisableUnredactedNotifications", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_UNREDACTED_NOTIFICATIONS
            if (policy.optBoolean("keyguardDisableTrustAgents", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_TRUST_AGENTS
            if (policy.optBoolean("keyguardDisableFingerprint", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_FINGERPRINT
            if (policy.optBoolean("keyguardDisableRemoteInput", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_REMOTE_INPUT
            if (policy.optBoolean("keyguardDisableWidgets", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_WIDGETS_ALL
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                if (policy.optBoolean("keyguardDisableFace", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_FACE
                if (policy.optBoolean("keyguardDisableIris", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_IRIS
                if (policy.optBoolean("keyguardDisableBiometrics", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_BIOMETRICS
            }
            if (Build.VERSION.SDK_INT >= 34) {
                if (policy.optBoolean("keyguardDisableShortcuts", false)) kgFlags = kgFlags or DevicePolicyManager.KEYGUARD_DISABLE_SHORTCUTS_ALL
            }
            dpm.setKeyguardDisabledFeatures(admin, kgFlags)
        } catch (_: Exception) {}

        // 3. Complete UserManager Restrictions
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

        // Extended UserManager Restrictions (string keys avoid compile-time API drift)
        toggleRestriction("no_config_credentials", policy.optBoolean("disallowConfigCredentials", false))
        toggleRestriction("no_config_date_time", policy.optBoolean("disallowConfigDateTime", false))
        toggleRestriction("no_config_locale", policy.optBoolean("disallowConfigLocale", false))
        toggleRestriction("no_config_mobile_networks", policy.optBoolean("disallowConfigMobileNetworks", false))
        toggleRestriction("no_config_vpn", policy.optBoolean("disallowConfigVpn", false))
        toggleRestriction("no_data_roaming", policy.optBoolean("disallowDataRoaming", false))
        toggleRestriction("no_airplane_mode", policy.optBoolean("disallowAirplaneMode", false))
        toggleRestriction("no_cellular_2g", policy.optBoolean("disallowCellular2g", false))
        toggleRestriction("no_ultra_wideband_radio", policy.optBoolean("disallowUltraWidebandRadio", false))
        toggleRestriction("no_share_location", policy.optBoolean("disallowShareLocation", false))
        toggleRestriction("no_camera_toggle", policy.optBoolean("disallowCameraToggle", false))
        toggleRestriction("no_microphone_toggle", policy.optBoolean("disallowMicrophoneToggle", false))
        toggleRestriction("no_printing", policy.optBoolean("disallowPrinting", false))
        toggleRestriction("no_network_reset", policy.optBoolean("disallowNetworkReset", false))
        toggleRestriction("no_cross_profile_copy_paste", policy.optBoolean("disallowCrossProfileCopyPaste", false))
        toggleRestriction("no_fun", policy.optBoolean("disallowFun", false))
        toggleRestriction("no_autofill", policy.optBoolean("disallowAutofill", false))
        toggleRestriction("no_content_capture", policy.optBoolean("disallowContentCapture", false))
        toggleRestriction("no_content_suggestions", policy.optBoolean("disallowContentSuggestions", false))
        toggleRestriction("no_ambient_display", policy.optBoolean("disallowAmbientDisplay", false))
        toggleRestriction("no_unified_password", policy.optBoolean("disallowUnifiedPassword", false))
        toggleRestriction("no_system_error_dialogs", policy.optBoolean("disallowSystemErrorDialogs", false))
        toggleRestriction("no_create_windows", policy.optBoolean("disallowCreateWindows", false))

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            toggleRestriction(UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES_GLOBALLY, policy.optBoolean("blockUnknownSources", true))
        } else {
            toggleRestriction(UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES, policy.optBoolean("blockUnknownSources", true))
        }

        // 4. Advanced DevicePolicyManager Security, Logging, Hardware & Time APIs
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try { dpm.isUsbDataSignalingEnabled = !policy.optBoolean("usbDataSignalingDisabled", false) } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try { dpm.setNetworkLoggingEnabled(admin, policy.optBoolean("networkLoggingEnabled", false)) } catch (_: Exception) {}
            try { dpm.setBackupServiceEnabled(admin, policy.optBoolean("backupServiceEnabled", true)) } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try { dpm.setSecurityLoggingEnabled(admin, policy.optBoolean("securityLoggingEnabled", false)) } catch (_: Exception) {}
            try { dpm.setBluetoothContactSharingDisabled(admin, policy.optBoolean("bluetoothContactSharingDisabled", false)) } catch (_: Exception) {}
            try { dpm.setCrossProfileCallerIdDisabled(admin, policy.optBoolean("crossProfileCallerIdDisabled", false)) } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try { dpm.setCommonCriteriaModeEnabled(admin, policy.optBoolean("commonCriteriaModeEnabled", false)) } catch (_: Exception) {}
            try { dpm.setAutoTimeEnabled(admin, policy.optBoolean("autoTimeEnabled", true)) } catch (_: Exception) {}
            try { dpm.setAutoTimeZoneEnabled(admin, policy.optBoolean("autoTimeZoneEnabled", true)) } catch (_: Exception) {}
        }
        val preferredTz = policy.optString("preferredTimeZone", "").trim()
        if (preferredTz.isNotEmpty() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try { dpm.setTimeZone(admin, preferredTz) } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                val minWifi = policy.optInt("wifiMinimumSecurityLevel", 0).coerceIn(0, 3)
                dpm.setMinimumRequiredWifiSecurityLevel(minWifi)
            } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= 34) {
            try {
                val mte = policy.optInt("mtePolicy", DevicePolicyManager.MTE_NOT_CONTROLLED_BY_POLICY)
                dpm.setMtePolicy(mte)
            } catch (_: Exception) {}
        }

        // Permission Policy
        try {
            val permPolicy = when (policy.optString("permissionPolicy", "PERMISSION_POLICY_PROMPT")) {
                "PERMISSION_POLICY_AUTO_GRANT" -> DevicePolicyManager.PERMISSION_POLICY_AUTO_GRANT
                "PERMISSION_POLICY_AUTO_DENY" -> DevicePolicyManager.PERMISSION_POLICY_AUTO_DENY
                else -> DevicePolicyManager.PERMISSION_POLICY_PROMPT
            }
            dpm.setPermissionPolicy(admin, permPolicy)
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
            val winStart = policy.optInt("systemUpdateWindowStartMin", 120).coerceIn(0, 1439)
            val winEnd = policy.optInt("systemUpdateWindowEndMin", 300).coerceIn(0, 1439)
            when (policy.optString("systemUpdateType", "SYSTEM_UPDATE_TYPE_UNSPECIFIED")) {
                "AUTOMATIC" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createAutomaticInstallPolicy())
                "WINDOWED" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createWindowedInstallPolicy(winStart, winEnd))
                "POSTPONE" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createPostponeInstallPolicy())
            }
        } catch (_: Exception) {}

        try {
            val stayOn = policy.optBoolean("stayOnPluggedIn", false)
            dpm.setGlobalSetting(admin, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, if (stayOn) "7" else "0")
        } catch (_: Exception) {}

        // Branding, Lock Screen & Support Messages
        val orgName = policy.optString("organizationName", "")
        val orgColor = policy.optString("organizationColor", "")
        val lockMsg = policy.optString("lockScreenMessage", "")
        val supportMsg = policy.optString("shortSupportMessage", "")
        val longSupportMsg = policy.optString("longSupportMessage", "")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try { dpm.setOrganizationName(admin, orgName.ifBlank { null }) } catch (_: Exception) {}
            if (orgColor.matches(Regex("^#[0-9a-fA-F]{6}$"))) {
                try { dpm.setOrganizationColor(admin, Color.parseColor(orgColor)) } catch (_: Exception) {}
            }
            try { dpm.setDeviceOwnerLockScreenInfo(admin, lockMsg.ifBlank { null }) } catch (_: Exception) {}
            try { dpm.setShortSupportMessage(admin, supportMsg.ifBlank { null }) } catch (_: Exception) {}
            try { dpm.setLongSupportMessage(admin, longSupportMsg.ifBlank { null }) } catch (_: Exception) {}
        }

        // Kiosk Mode & Full LOCK_TASK_FEATURE_* Control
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
                    if (policy.optBoolean("kioskEnableHome", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_HOME
                    }
                    if (policy.optBoolean("kioskEnableOverview", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_OVERVIEW
                    }
                    if (policy.optBoolean("kioskEnableNotifications", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_NOTIFICATIONS
                    }
                    if (policy.optBoolean("kioskEnableKeyguard", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_KEYGUARD
                    }
                    dpm.setLockTaskFeatures(admin, features)
                }
            } else {
                dpm.setLockTaskPackages(admin, emptyArray())
            }
        } catch (_: Exception) {}

        // Hide ONLY Google Play Store UI (`com.android.vending`) while keeping GMS & Workspace apps active
        val hidePlay = policy.optBoolean("hideGooglePlayStore", false)
        val blockedSet = jsonArrayToSet(policy.optJSONArray("blockedPackages"), exclude = context.packageName).toMutableSet()
        if (hidePlay) {
            blockedSet.add(PlayStoreInstaller.PLAY_STORE_PACKAGE)
        }

        // Blocked Apps (hide new ones AND unhide removed ones)
        val prevBlocked = PwxConfig.lastBlocked(context)
        for (pkg in prevBlocked - blockedSet) {
            try { dpm.setApplicationHidden(admin, pkg, false) } catch (_: Exception) {}
        }
        for (pkg in blockedSet) {
            try { dpm.setApplicationHidden(admin, pkg, true) } catch (_: Exception) {}
        }
        PwxConfig.setLastBlocked(context, blockedSet)

        // Suspended Apps
        val suspendedSet = jsonArrayToSet(policy.optJSONArray("suspendedPackages"), exclude = context.packageName)
        val prevSuspended = PwxConfig.lastSuspended(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val toUnsuspend = (prevSuspended - suspendedSet).toTypedArray()
            if (toUnsuspend.isNotEmpty()) {
                try { dpm.setPackagesSuspended(admin, toUnsuspend, false) } catch (_: Exception) {}
            }
            if (suspendedSet.isNotEmpty()) {
                try { dpm.setPackagesSuspended(admin, suspendedSet.toTypedArray(), true) } catch (_: Exception) {}
            }
        }
        PwxConfig.setLastSuspended(context, suspendedSet)

        // User-Control Disabled & Keep-Uninstalled Packages
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                dpm.setUserControlDisabledPackages(admin, jsonArrayToList(policy.optJSONArray("userControlDisabledPackages")))
            } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                dpm.setKeepUninstalledPackages(admin, jsonArrayToList(policy.optJSONArray("keepUninstalledPackages")))
            } catch (_: Exception) {}
        }

        // Managed App Configurations (`setApplicationRestrictions`)
        val appConfigs = policy.optJSONObject("managedAppConfigs")
        if (appConfigs != null) {
            val keys = appConfigs.keys()
            while (keys.hasNext()) {
                val pkg = keys.next()
                val cfg = appConfigs.optJSONObject(pkg) ?: continue
                try {
                    dpm.setApplicationRestrictions(admin, pkg, jsonObjectToBundle(cfg))
                } catch (_: Exception) {}
            }
        }

        // Custom Wallpaper across ALL Android brands
        val wallpaperUrl = policy.optString("wallpaperUrl", "").trim()
        if (wallpaperUrl.startsWith("https://") && (forceWallpaper || wallpaperUrl != PwxConfig.lastWallpaper(context))) {
            if (applyWallpaperFromUrl(context, wallpaperUrl)) {
                PwxConfig.setLastWallpaper(context, wallpaperUrl)
            }
        }

        // Custom MDM Agent in-app logo & organization name
        PwxConfig.setOrgName(context, policy.optString("organizationName", "").trim())
        val agentLogoUrl = policy.optString("agentLogoUrl", "").trim()
        if (agentLogoUrl.isEmpty()) {
            runCatching { java.io.File(context.filesDir, "agent_logo.img").delete() }
            PwxConfig.setLastAgentLogo(context, "")
        } else if (agentLogoUrl.startsWith("https://") && agentLogoUrl != PwxConfig.lastAgentLogo(context)) {
            if (cacheAgentLogo(context, agentLogoUrl)) {
                PwxConfig.setLastAgentLogo(context, agentLogoUrl)
            }
        }

        // Auto-install newly added silent APK URLs
        val apkUrlsArr = policy.optJSONArray("silentInstallApkUrls")
        if (apkUrlsArr != null) {
            val desiredUrls = mutableSetOf<String>()
            val newUrls = JSONArray()
            val alreadyInstalled = PwxConfig.lastInstalledApks(context)
            for (i in 0 until apkUrlsArr.length()) {
                val u = apkUrlsArr.optString(i, "").trim()
                if (u.startsWith("https://")) {
                    desiredUrls.add(u)
                    if (!alreadyInstalled.contains(u)) newUrls.put(u)
                }
            }
            if (newUrls.length() > 0) {
                val okUrls = installApks(context, newUrls)
                PwxConfig.setLastInstalledApks(context, (alreadyInstalled.intersect(desiredUrls)) + okUrls)
            } else {
                PwxConfig.setLastInstalledApks(context, alreadyInstalled.intersect(desiredUrls))
            }
        }

        // Auto-install Aurora / gplayapi packages when a dispenser URL is configured
        if (!skipAutoPlayInstall) {
            val dispenserUrl = policy.optString("auroraDispenserUrl", "").trim()
            val playPkgs = jsonArrayToList(policy.optJSONArray("playStoreAppPackages"))
            if (dispenserUrl.startsWith("https://") && playPkgs.isNotEmpty()) {
                val prevPlay = PwxConfig.lastPlayApps(context)
                val missing = playPkgs.filter { !prevPlay.contains(it) }
                if (missing.isNotEmpty()) {
                    val results = PlayStoreInstaller.installPackages(context, missing, dispenserUrl)
                    val succeeded = results.filter { it.ok }.map { it.packageName }.toSet()
                    PwxConfig.setLastPlayApps(context, (prevPlay.intersect(playPkgs.toSet())) + succeeded)
                }
            }
        }

        // Remote Control Mode: "request" (user-approved invite) or "enforced" (admin-managed unattended session via Accessibility API 30+)
        val remoteMode = if (policy.optString("remoteControlMode", "request") == "enforced") "enforced" else "request"
        PwxConfig.setRemoteControlMode(context, remoteMode)
        if (remoteMode == "enforced") {
            try {
                dpm.setPermittedAccessibilityServices(admin, listOf(context.packageName))
            } catch (_: Exception) {}
        } else {
            try {
                dpm.setPermittedAccessibilityServices(admin, null)
            } catch (_: Exception) {}
        }

        // Silent OTA Agent Self-Update (skipped when an explicit UPDATE_AGENT command is queued in the same sync)
        if (!skipAutoOta) {
            val updateUrl = policy.optString("agentUpdateUrl", "").trim()
            val updateVer = policy.optInt("agentUpdateVersionCode", 0)
            if (updateUrl.startsWith("https://") && updateVer > 0) {
                selfUpdateAgentIfNeeded(context, updateUrl, updateVer, force = false)
            }
        }
    }

    private fun jsonArrayToList(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        val out = mutableListOf<String>()
        for (i in 0 until arr.length()) {
            val v = arr.optString(i, "").trim()
            if (v.isNotEmpty()) out.add(v)
        }
        return out
    }

    private fun jsonArrayToSet(arr: JSONArray?, exclude: String): Set<String> =
        jsonArrayToList(arr).filter { it != exclude }.toSet()

    private fun jsonObjectToBundle(obj: JSONObject): Bundle {
        val bundle = Bundle()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            when (val value = obj.opt(key)) {
                is Boolean -> bundle.putBoolean(key, value)
                is Int -> bundle.putInt(key, value)
                is Long -> bundle.putLong(key, value)
                is Double -> bundle.putString(key, value.toString())
                is String -> bundle.putString(key, value)
                is JSONArray -> {
                    val arr = Array(value.length()) { idx -> value.optString(idx, "") }
                    bundle.putStringArray(key, arr)
                }
                is JSONObject -> bundle.putBundle(key, jsonObjectToBundle(value))
            }
        }
        return bundle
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

    private fun cacheAgentLogo(context: Context, imageUrl: String): Boolean {
        return try {
            val conn = (URL(imageUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10000
                readTimeout = 15000
                instanceFollowRedirects = true
            }
            if (conn.responseCode !in 200..299) return false
            val maxBytes = 2 * 1024 * 1024
            val out = java.io.ByteArrayOutputStream()
            conn.inputStream.use { input ->
                val buf = ByteArray(8192)
                var total = 0
                while (true) {
                    val read = input.read(buf)
                    if (read <= 0) break
                    total += read
                    if (total > maxBytes) return false
                    out.write(buf, 0, read)
                }
            }
            val bytes = out.toByteArray()
            if (BitmapFactory.decodeByteArray(bytes, 0, bytes.size) == null) return false
            val target = java.io.File(context.filesDir, "agent_logo.img")
            target.writeBytes(bytes)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun currentVersionCode(context: Context): Int {
        return try {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode.toInt()
            else {
                @Suppress("DEPRECATION")
                info.versionCode
            }
        } catch (_: Exception) {
            1
        }
    }

    private const val OTA_RETRY_COOLDOWN_MS = 10L * 60L * 1000L // 10 minutes
    private const val MAX_HTTPS_REDIRECTS = 6

    private fun openHttpsFollowingRedirects(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        var redirects = 0
        while (true) {
            if (!currentUrl.startsWith("https://")) {
                throw IllegalArgumentException("Refusing non-HTTPS redirect")
            }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15000
                readTimeout = 45000
                instanceFollowRedirects = false
                useCaches = false
                setRequestProperty("User-Agent", "PWX-Global-MDM-Agent/2.0")
                setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*")
                setRequestProperty("Accept-Encoding", "identity")
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val loc = conn.getHeaderField("Location")?.trim().orEmpty()
                conn.disconnect()
                if (loc.isEmpty() || redirects >= MAX_HTTPS_REDIRECTS) {
                    throw IllegalStateException("Redirect failed (HTTP $code)")
                }
                currentUrl = URL(URL(currentUrl), loc).toString()
                redirects++
                continue
            }
            return conn
        }
    }

    fun installApks(
        context: Context,
        urls: JSONArray?,
        expectedPackageName: String? = null,
        targetVersionCode: Int = 0
    ): Set<String> = synchronized(installLock) {
        val succeeded = mutableSetOf<String>()
        if (urls == null) return@synchronized succeeded
        val installer = context.packageManager.packageInstaller
        val versionLabel = if (targetVersionCode > 0) "v$targetVersionCode" else "update"

        for (i in 0 until urls.length()) {
            val apkUrl = urls.optString(i, "").trim()
            if (!apkUrl.startsWith("https://")) continue
            val isSelf = expectedPackageName == context.packageName
            val tmpFile = java.io.File(context.cacheDir, "pwx_dl_${System.currentTimeMillis()}_$i.apk")
            var conn: HttpURLConnection? = null
            var createdSessionId = -1
            try {
                // Download with explicit HTTPS redirects & verify real APK header (PK\x03\x04)
                conn = openHttpsFollowingRedirects(apkUrl)
                val code = conn.responseCode
                if (code !in 200..299) {
                    if (isSelf) PwxConfig.setLastUpdateStatus(context, "Download failed ($versionLabel): HTTP $code")
                    continue
                }
                val totalBytes = conn.contentLengthLong
                var downloaded = 0L
                var lastPct = -1
                conn.inputStream.use { input ->
                    tmpFile.outputStream().use { out ->
                        val buf = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buf)
                            if (read <= 0) break
                            out.write(buf, 0, read)
                            downloaded += read
                            if (isSelf && totalBytes > 0) {
                                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct >= lastPct + 20 || pct == 100) {
                                    lastPct = pct
                                    PwxConfig.setLastUpdateStatus(context, "Downloading $versionLabel ($pct%)...")
                                }
                            }
                        }
                    }
                }
                if (tmpFile.length() < 10240) {
                    if (isSelf) PwxConfig.setLastUpdateStatus(context, "Download too small (${tmpFile.length()} bytes)")
                    continue
                }
                val magic = ByteArray(4)
                tmpFile.inputStream().use { it.read(magic) }
                if (magic[0] != 0x50.toByte() || magic[1] != 0x4b.toByte() || magic[2] != 0x03.toByte() || magic[3] != 0x04.toByte()) {
                    if (isSelf) PwxConfig.setLastUpdateStatus(context, "Invalid APK header (URL did not return an .apk)")
                    continue
                }

                if (isSelf) PwxConfig.setLastUpdateStatus(context, "Installing $versionLabel silently...")
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                if (!expectedPackageName.isNullOrBlank()) {
                    params.setAppPackageName(expectedPackageName)
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
                createdSessionId = installer.createSession(params)
                installer.openSession(createdSessionId).use { session ->
                    tmpFile.inputStream().use { input ->
                        session.openWrite("pwx_$i.apk", 0, tmpFile.length()).use { out ->
                            input.copyTo(out)
                            session.fsync(out)
                        }
                    }
                    val statusIntent = Intent(context, PwxInstallStatusReceiver::class.java).apply {
                        putExtra("pwx_target_package", expectedPackageName ?: "")
                    }
                    val pi = PendingIntent.getBroadcast(
                        context,
                        createdSessionId,
                        statusIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                    )
                    session.commit(pi.intentSender)
                    createdSessionId = -1
                }
                succeeded.add(apkUrl)
            } catch (t: Throwable) {
                if (createdSessionId != -1) {
                    runCatching { installer.abandonSession(createdSessionId) }
                }
                if (isSelf) {
                    PwxConfig.setLastUpdateStatus(
                        context,
                        "Update error ($versionLabel): ${t.javaClass.simpleName}: ${t.message ?: "unknown"}"
                    )
                }
            } finally {
                runCatching { conn?.disconnect() }
                runCatching { tmpFile.delete() }
            }
        }
        succeeded
    }

    fun selfUpdateAgentIfNeeded(context: Context, updateUrl: String, targetVersionCode: Int, force: Boolean) {
        if (!updateUrl.startsWith("https://")) return
        val curVer = currentVersionCode(context)
        if (!force && targetVersionCode <= curVer) return
        val now = System.currentTimeMillis()
        val lastVer = PwxConfig.lastUpdateAttemptVersion(context)
        val lastMs = PwxConfig.lastUpdateAttemptMs(context)
        // Allow retry after 10 min cooldown if a previous attempt failed/stalled (never permanently lock out OTA)
        if (!force && lastVer == targetVersionCode && now - lastMs < OTA_RETRY_COOLDOWN_MS) {
            return
        }
        PwxConfig.setLastUpdateAttempt(context, targetVersionCode, now)
        PwxConfig.setLastUpdateStatus(context, "Downloading v$targetVersionCode...")
        val arr = JSONArray().apply { put(updateUrl) }
        installApks(
            context,
            arr,
            expectedPackageName = context.packageName,
            targetVersionCode = targetVersionCode
        )
    }

    fun executeCommand(
        context: Context,
        commandType: String,
        policy: JSONObject?,
        payload: JSONObject? = null,
        scripts: JSONArray? = null
    ): JSONObject? {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = PwxDeviceAdminReceiver.componentName(context)
        if (!dpm.isDeviceOwnerApp(context.packageName)) return null
        when (commandType) {
            "LOCK" -> try { dpm.lockNow() } catch (_: Exception) {}
            "REBOOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try { dpm.reboot(admin) } catch (_: Exception) {}
            }
            "WIPE" -> try { dpm.wipeData(0) } catch (_: Exception) {}
            "BUGREPORT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try { dpm.requestBugreport(admin) } catch (_: Exception) {}
            }
            "SET_WALLPAPER" -> if (policy != null) applyPolicy(context, policy, forceWallpaper = true)
            "REFRESH_POLICY" -> if (policy != null) applyPolicy(context, policy, forceWallpaper = false)
            "HIDE_PLAY_STORE" -> PlayStoreInstaller.setPlayStoreHidden(context, true)
            "SHOW_PLAY_STORE" -> PlayStoreInstaller.setPlayStoreHidden(context, false)
            "INSTALL_APKS" -> {
                val installed = installApks(context, policy?.optJSONArray("silentInstallApkUrls"))
                if (installed.isNotEmpty()) {
                    PwxConfig.setLastInstalledApks(context, PwxConfig.lastInstalledApks(context) + installed)
                }
            }
            "INSTALL_PLAY_APPS" -> {
                val dispenser = policy?.optString("auroraDispenserUrl", "")?.trim().orEmpty()
                val pkgs = jsonArrayToList(policy?.optJSONArray("playStoreAppPackages"))
                val steps = JSONArray()
                if (!dispenser.startsWith("https://") || pkgs.isEmpty()) {
                    val err = if (!dispenser.startsWith("https://")) {
                        "No HTTPS Aurora dispenser URL saved in policy."
                    } else {
                        "No package names listed under Aurora / Play Package Names."
                    }
                    PwxConfig.setLastPlayStatus(context, err)
                    steps.put(JSONObject().apply {
                        put("index", 0)
                        put("action", "INSTALL_PLAY_APPS")
                        put("status", "error")
                        put("message", err)
                    })
                    return JSONObject().apply {
                        put("scriptId", "aurora_install")
                        put("scriptName", "Aurora gplayapi Install")
                        put("ok", false)
                        put("steps", steps)
                    }
                }
                val res = PlayStoreInstaller.installPackages(context, pkgs, dispenser)
                val ok = res.filter { it.ok }.map { it.packageName }.toSet()
                if (ok.isNotEmpty()) PwxConfig.setLastPlayApps(context, PwxConfig.lastPlayApps(context) + ok)
                res.forEachIndexed { idx, r ->
                    steps.put(JSONObject().apply {
                        put("index", idx)
                        put("action", "installPlayApp(${r.packageName})")
                        put("status", if (r.ok) "ok" else "error")
                        put("message", r.message)
                    })
                }
                return JSONObject().apply {
                    put("scriptId", "aurora_install")
                    put("scriptName", "Aurora gplayapi Install")
                    put("ok", res.isNotEmpty() && res.all { it.ok })
                    put("steps", steps)
                }
            }
            "UPDATE_ALL_PLAY_APPS" -> {
                val dispenser = policy?.optString("auroraDispenserUrl", "")?.trim().orEmpty()
                val steps = JSONArray()
                if (!dispenser.startsWith("https://")) {
                    val err = "No HTTPS Aurora dispenser URL saved in policy."
                    PwxConfig.setLastPlayStatus(context, err)
                    steps.put(JSONObject().apply {
                        put("index", 0)
                        put("action", "UPDATE_ALL_PLAY_APPS")
                        put("status", "error")
                        put("message", err)
                    })
                    return JSONObject().apply {
                        put("scriptId", "aurora_update_all")
                        put("scriptName", "Aurora Update All Apps")
                        put("ok", false)
                        put("steps", steps)
                    }
                }
                val res = PlayStoreInstaller.updateAllOutdatedApps(context, dispenser)
                res.forEachIndexed { idx, r ->
                    steps.put(JSONObject().apply {
                        put("index", idx)
                        put("action", "updatePlayApp(${r.packageName})")
                        put("status", if (r.ok) "ok" else "error")
                        put("message", r.message)
                    })
                }
                return JSONObject().apply {
                    put("scriptId", "aurora_update_all")
                    put("scriptName", "Aurora Update All Apps")
                    put("ok", res.isNotEmpty() && res.all { it.ok })
                    put("steps", steps)
                }
            }
            "REQUEST_REMOTE_SUPPORT" -> {
                PwxRemoteService.showInviteNotification(context)
            }
            "START_REMOTE_CONTROL" -> {
                val started = PwxRemoteAccessibilityService.startEnforcedSession()
                val steps = JSONArray().apply {
                    put(JSONObject().apply {
                        put("index", 0)
                        put("action", "startEnforcedRemoteControl")
                        put("status", if (started) "ok" else "error")
                        put(
                            "message",
                            if (started) {
                                "Managed remote session started (Android 11+ Accessibility capture with visible indicator)."
                            } else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
                                "Unattended capture requires Android 11+ (API 30+). Sent user invite notification instead."
                            } else {
                                "Accessibility service not enabled yet. Enable once in Settings or via ADB provisioning. Sent user invite notification as fallback."
                            }
                        )
                    })
                }
                if (!started) {
                    PwxRemoteService.showInviteNotification(context)
                }
                return JSONObject().apply {
                    put("scriptId", "remote_enforced")
                    put("scriptName", "Enforced Remote Control")
                    put("ok", started)
                    put("steps", steps)
                }
            }
            "STOP_REMOTE_SUPPORT" -> {
                PwxRemoteService.stop(context)
                PwxRemoteAccessibilityService.stopEnforcedSession()
            }
            "SCAN_ANTIVIRUS" -> {
                val serverUrl = PwxConfig.serverUrl(context)
                val token = PwxConfig.checkinToken(context)
                val autoSuspend = policy?.optBoolean("avAutoSuspendMalicious", false) ?: false
                return PwxAntivirusScanner.scanAndReport(
                    context = context,
                    serverUrl = serverUrl,
                    token = token,
                    autoSuspendMalicious = autoSuspend,
                    forceFullScan = true
                )
            }
            "ENABLE_SYSTEM_APP" -> {
                val pkg = payload?.optString("packageName", "")?.trim().orEmpty()
                if (pkg.isNotEmpty()) try { dpm.enableSystemApp(admin, pkg) } catch (_: Exception) {}
            }
            "CLEAR_APP_DATA" -> {
                val pkg = payload?.optString("packageName", "")?.trim().orEmpty()
                if (pkg.isNotEmpty() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    try { dpm.clearApplicationUserData(admin, pkg, context.mainExecutor) { _, _ -> } } catch (_: Exception) {}
                }
            }
            "RUN_SCRIPT" -> {
                val scriptId = payload?.optString("scriptId", "")?.trim().orEmpty()
                if (scriptId.isNotEmpty() && scripts != null) {
                    for (i in 0 until scripts.length()) {
                        val s = scripts.optJSONObject(i) ?: continue
                        if (s.optString("id") == scriptId) {
                            return PwxScriptRunner.runScript(
                                context,
                                scriptId,
                                s.optString("name", scriptId),
                                s.optJSONArray("actions") ?: JSONArray(),
                                policy
                            )
                        }
                    }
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
        return null
    }
}
