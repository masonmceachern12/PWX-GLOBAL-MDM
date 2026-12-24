package com.pwxglobal.mdmagent

import android.app.admin.DevicePolicyManager
import android.app.admin.SystemUpdatePolicy
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import org.json.JSONArray
import org.json.JSONObject

/**
 * Executes structured, allowlisted DevicePolicyManager scripts directly on Device Owner devices.
 * No arbitrary shell/eval code execution — every action maps to a verified Android DPM API call.
 */
object PwxScriptRunner {
    fun runScript(
        context: Context,
        scriptId: String,
        scriptName: String,
        actions: JSONArray,
        policy: JSONObject?
    ): JSONObject {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = PwxDeviceAdminReceiver.componentName(context)
        val steps = JSONArray()
        var allOk = true

        if (!dpm.isDeviceOwnerApp(context.packageName)) {
            return JSONObject().apply {
                put("scriptId", scriptId)
                put("scriptName", scriptName)
                put("ok", false)
                put("steps", steps.put(JSONObject().apply {
                    put("index", 0)
                    put("action", "CHECK_DEVICE_OWNER")
                    put("status", "error")
                    put("message", "App is not Device Owner on this device.")
                }))
            }
        }

        for (i in 0 until actions.length()) {
            val step = actions.optJSONObject(i) ?: continue
            val action = step.optString("action", "").trim()
            val params = step.optJSONObject("params") ?: JSONObject()
            val result = JSONObject().apply {
                put("index", i)
                put("action", action)
            }
            try {
                val msg = executeAction(context, dpm, admin, action, params, policy)
                result.put("status", "ok")
                result.put("message", msg)
            } catch (e: Exception) {
                allOk = false
                result.put("status", "error")
                result.put("message", e.message ?: "Action failed.")
            }
            steps.put(result)
        }

        return JSONObject().apply {
            put("scriptId", scriptId)
            put("scriptName", scriptName)
            put("ok", allOk)
            put("steps", steps)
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

    private fun jsonObjectToBundle(obj: JSONObject?): Bundle {
        val bundle = Bundle()
        if (obj == null) return bundle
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
                    val list = Array(value.length()) { idx -> value.optString(idx, "") }
                    bundle.putStringArray(key, list)
                }
                is JSONObject -> bundle.putBundle(key, jsonObjectToBundle(value))
            }
        }
        return bundle
    }

    private fun executeAction(
        context: Context,
        dpm: DevicePolicyManager,
        admin: android.content.ComponentName,
        action: String,
        p: JSONObject,
        policy: JSONObject?
    ): String {
        return when (action) {
            "setUserRestriction" -> {
                val key = p.getString("restriction")
                dpm.addUserRestriction(admin, key)
                "Added restriction $key"
            }
            "clearUserRestriction" -> {
                val key = p.getString("restriction")
                dpm.clearUserRestriction(admin, key)
                "Cleared restriction $key"
            }
            "setApplicationHidden" -> {
                val pkg = p.getString("packageName")
                val hidden = p.optBoolean("hidden", true)
                val ok = dpm.setApplicationHidden(admin, pkg, hidden)
                "setApplicationHidden($pkg, $hidden) -> $ok"
            }
            "hidePlayStore" -> {
                val hidden = p.optBoolean("hidden", true)
                val ok = PlayStoreInstaller.setPlayStoreHidden(context, hidden)
                "Play Store (${PlayStoreInstaller.PLAY_STORE_PACKAGE}) hidden=$hidden -> $ok"
            }
            "setPackagesSuspended" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val pkgs = jsonArrayToList(p.optJSONArray("packages")).toTypedArray()
                val suspended = p.optBoolean("suspended", true)
                val failed = dpm.setPackagesSuspended(admin, pkgs, suspended)
                "Suspended=$suspended (${pkgs.size} pkg, ${failed.size} failed)"
            }
            "setUserControlDisabledPackages" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "Requires API 30+"
                val pkgs = jsonArrayToList(p.optJSONArray("packages"))
                dpm.setUserControlDisabledPackages(admin, pkgs)
                "Updated user-control-disabled packages (${pkgs.size})"
            }
            "setKeepUninstalledPackages" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return "Requires API 28+"
                val pkgs = jsonArrayToList(p.optJSONArray("packages"))
                dpm.setKeepUninstalledPackages(admin, pkgs)
                "Updated keep-uninstalled packages (${pkgs.size})"
            }
            "setUninstallBlocked" -> {
                val pkg = p.getString("packageName")
                val blocked = p.optBoolean("blocked", true)
                dpm.setUninstallBlocked(admin, pkg, blocked)
                "Uninstall blocked=$blocked for $pkg"
            }
            "setApplicationRestrictions" -> {
                val pkg = p.getString("packageName")
                val config = p.optJSONObject("config") ?: JSONObject()
                dpm.setApplicationRestrictions(admin, pkg, jsonObjectToBundle(config))
                "Applied managed config (${config.length()} key(s)) to $pkg"
            }
            "setGlobalSetting" -> {
                val setting = p.getString("setting")
                val value = p.getString("value")
                dpm.setGlobalSetting(admin, setting, value)
                "Global $setting=$value"
            }
            "setSecureSetting" -> {
                val setting = p.getString("setting")
                val value = p.getString("value")
                dpm.setSecureSetting(admin, setting, value)
                "Secure $setting=$value"
            }
            "setSystemSetting" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return "Requires API 28+"
                val setting = p.getString("setting")
                val value = p.getString("value")
                dpm.setSystemSetting(admin, setting, value)
                "System $setting=$value"
            }
            "setPermissionPolicy" -> {
                val mode = when (p.optString("policy", "PROMPT").uppercase()) {
                    "AUTO_GRANT" -> DevicePolicyManager.PERMISSION_POLICY_AUTO_GRANT
                    "AUTO_DENY" -> DevicePolicyManager.PERMISSION_POLICY_AUTO_DENY
                    else -> DevicePolicyManager.PERMISSION_POLICY_PROMPT
                }
                dpm.setPermissionPolicy(admin, mode)
                "Permission policy set to ${p.optString("policy", "PROMPT")}"
            }
            "setPermissionGrantState" -> {
                val pkg = p.getString("packageName")
                val perm = p.getString("permission")
                val state = when (p.optString("grantState", "DEFAULT").uppercase()) {
                    "GRANTED" -> DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED
                    "DENIED" -> DevicePolicyManager.PERMISSION_GRANT_STATE_DENIED
                    else -> DevicePolicyManager.PERMISSION_GRANT_STATE_DEFAULT
                }
                val ok = dpm.setPermissionGrantState(admin, pkg, perm, state)
                "Permission $perm on $pkg -> $state (ok=$ok)"
            }
            "setCameraDisabled" -> {
                val v = p.optBoolean("disabled", true)
                dpm.setCameraDisabled(admin, v)
                "Camera disabled=$v"
            }
            "setScreenCaptureDisabled" -> {
                val v = p.optBoolean("disabled", true)
                dpm.setScreenCaptureDisabled(admin, v)
                "Screen capture disabled=$v"
            }
            "setStatusBarDisabled" -> {
                val v = p.optBoolean("disabled", true)
                dpm.setStatusBarDisabled(admin, v)
                "Status bar disabled=$v"
            }
            "setMasterVolumeMuted" -> {
                val v = p.optBoolean("muted", true)
                dpm.setMasterVolumeMuted(admin, v)
                "Master volume muted=$v"
            }
            "setKeyguardDisabled" -> {
                val v = p.optBoolean("disabled", true)
                dpm.setKeyguardDisabled(admin, v)
                "Keyguard disabled=$v"
            }
            "setKeyguardDisabledFeatures" -> {
                val flags = p.optInt("flags", DevicePolicyManager.KEYGUARD_DISABLE_FEATURES_NONE)
                dpm.setKeyguardDisabledFeatures(admin, flags)
                "Keyguard disabled features mask=$flags"
            }
            "setMaximumTimeToLock" -> {
                val ms = p.optLong("timeMs", 0L).coerceAtLeast(0L)
                dpm.setMaximumTimeToLock(admin, ms)
                "Max time to lock=${ms}ms"
            }
            "setMaximumFailedPasswordsForWipe" -> {
                val count = p.optInt("count", 0).coerceIn(0, 100)
                dpm.setMaximumFailedPasswordsForWipe(admin, count)
                "Max failed passwords for wipe=$count"
            }
            "setPasswordMinimumLength" -> {
                val len = p.optInt("length", 6).coerceIn(4, 16)
                @Suppress("DEPRECATION")
                dpm.setPasswordMinimumLength(admin, len)
                "Password minimum length=$len"
            }
            "setRequiredPasswordComplexity" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return "Requires API 31+"
                val c = when (p.optString("complexity", "MEDIUM").uppercase()) {
                    "HIGH" -> DevicePolicyManager.PASSWORD_COMPLEXITY_HIGH
                    "LOW" -> DevicePolicyManager.PASSWORD_COMPLEXITY_LOW
                    "NONE" -> DevicePolicyManager.PASSWORD_COMPLEXITY_NONE
                    else -> DevicePolicyManager.PASSWORD_COMPLEXITY_MEDIUM
                }
                dpm.setRequiredPasswordComplexity(c)
                "Password complexity=${p.optString("complexity", "MEDIUM")}"
            }
            "setLockTaskPackages" -> {
                val pkgs = (jsonArrayToList(p.optJSONArray("packages")) + context.packageName).distinct()
                dpm.setLockTaskPackages(admin, pkgs.toTypedArray())
                "Lock task packages set (${pkgs.size})"
            }
            "setLockTaskFeatures" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return "Requires API 28+"
                val flags = p.optInt("flags", DevicePolicyManager.LOCK_TASK_FEATURE_NONE)
                dpm.setLockTaskFeatures(admin, flags)
                "Lock task features mask=$flags"
            }
            "setAlwaysOnVpnPackage" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val pkg = p.optString("packageName", "").trim().ifBlank { null }
                val lockdown = p.optBoolean("lockdown", false)
                dpm.setAlwaysOnVpnPackage(admin, pkg, lockdown)
                "Always-on VPN=$pkg (lockdown=$lockdown)"
            }
            "setAccountManagementDisabled" -> {
                val type = p.getString("accountType")
                val disabled = p.optBoolean("disabled", true)
                dpm.setAccountManagementDisabled(admin, type, disabled)
                "Account type $type disabled=$disabled"
            }
            "setAutoTimeEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "Requires API 30+"
                val enabled = p.optBoolean("enabled", true)
                dpm.setAutoTimeEnabled(admin, enabled)
                "Auto time enabled=$enabled"
            }
            "setAutoTimeZoneEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "Requires API 30+"
                val enabled = p.optBoolean("enabled", true)
                dpm.setAutoTimeZoneEnabled(admin, enabled)
                "Auto time zone enabled=$enabled"
            }
            "setTimeZone" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return "Requires API 28+"
                val tz = p.getString("timeZone")
                dpm.setTimeZone(admin, tz)
                "Time zone=$tz"
            }
            "setLocationEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "Requires API 30+"
                val enabled = p.optBoolean("enabled", true)
                dpm.setLocationEnabled(admin, enabled)
                "Location enabled=$enabled"
            }
            "setUsbDataSignalingEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return "Requires API 31+"
                val enabled = p.optBoolean("enabled", true)
                dpm.isUsbDataSignalingEnabled = enabled
                "USB data signaling enabled=$enabled"
            }
            "setNetworkLoggingEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return "Requires API 26+"
                val enabled = p.optBoolean("enabled", false)
                dpm.setNetworkLoggingEnabled(admin, enabled)
                "Network logging enabled=$enabled"
            }
            "setSecurityLoggingEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val enabled = p.optBoolean("enabled", false)
                dpm.setSecurityLoggingEnabled(admin, enabled)
                "Security logging enabled=$enabled"
            }
            "setBackupServiceEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return "Requires API 26+"
                val enabled = p.optBoolean("enabled", true)
                dpm.setBackupServiceEnabled(admin, enabled)
                "Backup service enabled=$enabled"
            }
            "setCommonCriteriaModeEnabled" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "Requires API 30+"
                val enabled = p.optBoolean("enabled", false)
                dpm.setCommonCriteriaModeEnabled(admin, enabled)
                "Common Criteria mode enabled=$enabled"
            }
            "setOrganizationName" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val name = p.optString("name", "").trim().ifBlank { null }
                dpm.setOrganizationName(admin, name)
                "Organization name=$name"
            }
            "setOrganizationColor" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val hex = p.optString("color", "#14532d").trim()
                dpm.setOrganizationColor(admin, Color.parseColor(hex))
                "Organization color=$hex"
            }
            "setDeviceOwnerLockScreenInfo" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val info = p.optString("message", "").trim().ifBlank { null }
                dpm.setDeviceOwnerLockScreenInfo(admin, info)
                "Lock screen info updated"
            }
            "setShortSupportMessage" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val info = p.optString("message", "").trim().ifBlank { null }
                dpm.setShortSupportMessage(admin, info)
                "Short support message updated"
            }
            "setLongSupportMessage" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val info = p.optString("message", "").trim().ifBlank { null }
                dpm.setLongSupportMessage(admin, info)
                "Long support message updated"
            }
            "setSystemUpdatePolicy" -> {
                when (p.optString("type", "AUTOMATIC").uppercase()) {
                    "WINDOWED" -> {
                        val start = p.optInt("windowStartMin", 120).coerceIn(0, 1439)
                        val end = p.optInt("windowEndMin", 300).coerceIn(0, 1439)
                        dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createWindowedInstallPolicy(start, end))
                    }
                    "POSTPONE" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createPostponeInstallPolicy())
                    else -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createAutomaticInstallPolicy())
                }
                "System update policy updated"
            }
            "setWifiMinimumSecurityLevel" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return "Requires API 33+"
                val level = p.optInt("level", 0).coerceIn(0, 3)
                dpm.setMinimumRequiredWifiSecurityLevel(level)
                "Wi-Fi min security level=$level"
            }
            "setMtePolicy" -> {
                if (Build.VERSION.SDK_INT < 34) return "Requires API 34+"
                val mte = p.optInt("mtePolicy", DevicePolicyManager.MTE_NOT_CONTROLLED_BY_POLICY)
                dpm.setMtePolicy(mte)
                "MTE policy=$mte"
            }
            "setWallpaper" -> {
                val url = p.optString("url", "").trim()
                if (!url.startsWith("https://")) throw IllegalArgumentException("HTTPS wallpaper URL required")
                val ok = PwxPolicyEnforcer.applyWallpaperFromUrl(context, url)
                "Wallpaper applied=$ok"
            }
            "installApk" -> {
                val url = p.optString("url", "").trim()
                if (!url.startsWith("https://")) throw IllegalArgumentException("HTTPS APK URL required")
                val arr = JSONArray().apply { put(url) }
                val ok = PwxPolicyEnforcer.installApks(context, arr)
                "APK install queued=${ok.isNotEmpty()}"
            }
            "installPlayApp" -> {
                val pkg = p.getString("packageName")
                val dispenser = p.optString("dispenserUrl", policy?.optString("auroraDispenserUrl", "") ?: "").trim()
                val res = PlayStoreInstaller.installPackages(context, listOf(pkg), dispenser).firstOrNull()
                if (res != null && !res.ok) throw IllegalStateException(res.message)
                res?.message ?: "Queued $pkg via Aurora gplayapi"
            }
            "enableSystemApp" -> {
                val pkg = p.getString("packageName")
                dpm.enableSystemApp(admin, pkg)
                "Enabled system app $pkg"
            }
            "clearApplicationUserData" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return "Requires API 28+"
                val pkg = p.getString("packageName")
                dpm.clearApplicationUserData(admin, pkg, context.mainExecutor) { _, _ -> }
                "Cleared data for $pkg"
            }
            "lockNow" -> {
                dpm.lockNow()
                "Device locked"
            }
            "reboot" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                dpm.reboot(admin)
                "Device rebooting"
            }
            "requestBugreport" -> {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "Requires API 24+"
                val ok = dpm.requestBugreport(admin)
                "Bugreport requested=$ok"
            }
            "wipeData" -> {
                if (!p.optBoolean("confirmWipe", false)) {
                    throw IllegalArgumentException("Set confirmWipe=true to allow remote wipe inside a script.")
                }
                dpm.wipeData(0)
                "Wipe triggered"
            }
            else -> throw IllegalArgumentException("Unsupported DPM action: $action")
        }
    }
}
