package com.pwxglobal.mdmagent

import android.content.Context

object PwxConfig {
    private const val PREFS = "pwx_mdm_prefs"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_CHECKIN_TOKEN = "checkin_token"
    private const val KEY_LAST_WALLPAPER = "last_wallpaper_url"
    private const val KEY_LAST_AGENT_LOGO = "last_agent_logo_url"
    private const val KEY_ORG_NAME = "org_name"
    private const val KEY_LAST_SYNC = "last_sync_iso"
    private const val KEY_LAST_BLOCKED = "last_blocked_packages"
    private const val KEY_LAST_SUSPENDED = "last_suspended_packages"
    private const val KEY_LAST_APKS = "last_installed_apks"
    private const val KEY_LAST_PLAY_APPS = "last_play_apps"
    private const val KEY_LAST_UPDATE_ATTEMPT = "last_update_attempt_ver"
    private const val KEY_LAST_UPDATE_ATTEMPT_MS = "last_update_attempt_ms"
    private const val KEY_LAST_UPDATE_STATUS = "last_update_status"
    private const val KEY_LAST_PLAY_STATUS = "last_play_status"
    private const val KEY_LAST_SCRIPTS = "last_script_versions"

    // Injected via QR PROVISIONING_ADMIN_EXTRAS_BUNDLE — never commit secrets to git
    const val DEFAULT_SERVER_URL = ""
    const val DEFAULT_CHECKIN_TOKEN = ""

    fun saveProvisioning(context: Context, serverUrl: String?, token: String?) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        if (!serverUrl.isNullOrBlank()) prefs.putString(KEY_SERVER_URL, serverUrl.trim().trimEnd('/'))
        if (!token.isNullOrBlank()) prefs.putString(KEY_CHECKIN_TOKEN, token.trim())
        prefs.apply()
    }

    fun serverUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL
    }

    fun checkinToken(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return prefs.getString(KEY_CHECKIN_TOKEN, DEFAULT_CHECKIN_TOKEN) ?: DEFAULT_CHECKIN_TOKEN
    }

    fun lastWallpaper(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_WALLPAPER, "") ?: ""

    fun setLastWallpaper(context: Context, url: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LAST_WALLPAPER, url).apply()
    }

    fun lastAgentLogo(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_AGENT_LOGO, "") ?: ""

    fun setLastAgentLogo(context: Context, url: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LAST_AGENT_LOGO, url).apply()
    }

    fun orgName(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ORG_NAME, "") ?: ""

    fun setOrgName(context: Context, name: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_ORG_NAME, name.take(80)).apply()
    }

    fun lastSync(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_SYNC, "Never") ?: "Never"

    fun setLastSync(context: Context, iso: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LAST_SYNC, iso).apply()
    }

    fun lastBlocked(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_LAST_BLOCKED, emptySet())?.toSet() ?: emptySet()

    fun setLastBlocked(context: Context, pkgs: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putStringSet(KEY_LAST_BLOCKED, pkgs.toSet()).apply()
    }

    fun lastSuspended(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_LAST_SUSPENDED, emptySet())?.toSet() ?: emptySet()

    fun setLastSuspended(context: Context, pkgs: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putStringSet(KEY_LAST_SUSPENDED, pkgs.toSet()).apply()
    }

    fun lastInstalledApks(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_LAST_APKS, emptySet())?.toSet() ?: emptySet()

    fun setLastInstalledApks(context: Context, urls: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putStringSet(KEY_LAST_APKS, urls.toSet()).apply()
    }

    fun lastPlayApps(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_LAST_PLAY_APPS, emptySet())?.toSet() ?: emptySet()

    fun setLastPlayApps(context: Context, pkgs: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putStringSet(KEY_LAST_PLAY_APPS, pkgs.toSet()).apply()
    }

    fun lastUpdateAttemptVersion(context: Context): Int =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_LAST_UPDATE_ATTEMPT, 0)

    fun lastUpdateAttemptMs(context: Context): Long =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST_UPDATE_ATTEMPT_MS, 0L)

    fun setLastUpdateAttempt(context: Context, ver: Int, timestampMs: Long) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putInt(KEY_LAST_UPDATE_ATTEMPT, ver)
            .putLong(KEY_LAST_UPDATE_ATTEMPT_MS, timestampMs)
            .commit()
    }

    fun lastUpdateStatus(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_UPDATE_STATUS, "") ?: ""

    fun setLastUpdateStatus(context: Context, status: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_LAST_UPDATE_STATUS, status.take(220))
            .commit()
    }

    fun lastPlayStatus(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_PLAY_STATUS, "") ?: ""

    fun setLastPlayStatus(context: Context, status: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_LAST_PLAY_STATUS, status.take(220))
            .commit()
    }

    fun lastScriptVersions(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_LAST_SCRIPTS, emptySet())?.toSet() ?: emptySet()

    fun setLastScriptVersions(context: Context, keys: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putStringSet(KEY_LAST_SCRIPTS, keys.toSet()).apply()
    }
}
