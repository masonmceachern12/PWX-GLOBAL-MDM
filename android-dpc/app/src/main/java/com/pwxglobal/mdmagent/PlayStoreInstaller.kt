package com.pwxglobal.mdmagent

import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import com.aurora.gplayapi.DeviceManager
import com.aurora.gplayapi.data.models.File
import com.aurora.gplayapi.helpers.AppDetailsHelper
import com.aurora.gplayapi.helpers.AuthHelper
import com.aurora.gplayapi.helpers.PurchaseHelper
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.Properties

/**
 * Installs apps via Aurora OSS gplayapi 3.4.2 using a user-configured HTTPS token dispenser
 * (never stores Google Workspace passwords or credentials inside the APK).
 *
 * Also supports hiding ONLY the Play Store launcher/UI (`com.android.vending`) via
 * DevicePolicyManager.setApplicationHidden while keeping Google Play Services
 * (`com.google.android.gms`) and Workspace apps (Gmail, Drive, Docs, Chrome, Meet) active.
 */
object PlayStoreInstaller {
    const val PLAY_STORE_PACKAGE = "com.android.vending"
    private const val MAX_HTTPS_REDIRECTS = 6
    private val auroraLock = Any()

    data class InstallResult(
        val packageName: String,
        val ok: Boolean,
        val message: String
    )

    fun setPlayStoreHidden(context: Context, hidden: Boolean): Boolean {
        return try {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
            val admin = PwxDeviceAdminReceiver.componentName(context)
            if (!dpm.isDeviceOwnerApp(context.packageName)) return false
            // Hides ONLY com.android.vending; com.google.android.gms and Workspace apps keep running
            dpm.setApplicationHidden(admin, PLAY_STORE_PACKAGE, hidden)
        } catch (_: Throwable) {
            false
        }
    }

    fun installPackages(
        context: Context,
        packages: List<String>,
        dispenserUrl: String
    ): List<InstallResult> = synchronized(auroraLock) {
        val cleanDispenser = dispenserUrl.trim().trimEnd('/')
        if (!cleanDispenser.startsWith("https://")) {
            val msg = "No HTTPS Aurora dispenser URL configured in policy."
            PwxConfig.setLastPlayStatus(context, msg)
            return@synchronized packages.map { InstallResult(it, false, msg) }
        }
        val cleanPackages = packages
            .map { it.trim() }
            .filter { Regex("^[a-zA-Z0-9][a-zA-Z0-9._-]{1,148}$").matches(it) }
            .distinct()
        if (cleanPackages.isEmpty()) {
            PwxConfig.setLastPlayStatus(context, "No valid package names listed for Aurora.")
            return@synchronized emptyList()
        }

        PwxConfig.setLastPlayStatus(context, "Fetching Aurora token...")
        val authJson = try {
            fetchDispenserAuth(context, cleanDispenser)
        } catch (t: Throwable) {
            val msg = "Dispenser failed: ${t.javaClass.simpleName}: ${t.message ?: "unknown error"}"
            PwxConfig.setLastPlayStatus(context, msg)
            return@synchronized cleanPackages.map { InstallResult(it, false, msg) }
        }

        val email = authJson.optString("email", "").trim()
        val aasToken = authJson.optString(
            "aasToken",
            authJson.optString("aas_token", authJson.optString("auth", ""))
        ).trim()
        if (email.isBlank() || aasToken.isBlank()) {
            val msg = "Dispenser JSON missing email or aasToken/auth."
            PwxConfig.setLastPlayStatus(context, msg)
            return@synchronized cleanPackages.map { InstallResult(it, false, msg) }
        }

        PwxConfig.setLastPlayStatus(context, "Authenticating with Google Play...")
        val authData = try {
            val deviceProps = loadDeviceProperties(context)
            AuthHelper.build(
                email = email,
                token = aasToken,
                tokenType = AuthHelper.Token.AAS,
                isAnonymous = false,
                properties = deviceProps,
                locale = Locale.getDefault()
            )
        } catch (t: Throwable) {
            val detail = (t.message ?: t.cause?.message ?: "unknown error").trim()
            val msg = "Play auth failed: ${t.javaClass.simpleName}: $detail"
            PwxConfig.setLastPlayStatus(context, msg)
            return@synchronized cleanPackages.map { InstallResult(it, false, msg) }
        }

        val appDetailsHelper = AppDetailsHelper(authData)
        val purchaseHelper = PurchaseHelper(authData)

        val results = cleanPackages.map { pkg ->
            try {
                PwxConfig.setLastPlayStatus(context, "Resolving $pkg...")
                val app = appDetailsHelper.getAppByPackageName(pkg)
                if (app.versionCode <= 0) {
                    InstallResult(pkg, false, "App not found or unavailable in Play catalog: $pkg")
                } else {
                    val offerType = if (app.offerType > 0) app.offerType else 1
                    val allFiles = purchaseHelper.purchase(
                        packageName = app.packageName,
                        versionCode = app.versionCode,
                        offerType = offerType
                    )
                    val apkFiles = allFiles.filter {
                        (it.type == File.FileType.BASE || it.type == File.FileType.SPLIT) &&
                            it.url.startsWith("https://")
                    }
                    if (apkFiles.isEmpty()) {
                        InstallResult(pkg, false, "No downloadable APK/split files returned for $pkg (v${app.versionCode}).")
                    } else {
                        PwxConfig.setLastPlayStatus(context, "Downloading $pkg (${apkFiles.size} APK part(s))...")
                        commitSplitInstall(context, pkg, apkFiles)
                        InstallResult(pkg, true, "Queued $pkg v${app.versionCode} (${apkFiles.size} APK file(s)) silently.")
                    }
                }
            } catch (t: Throwable) {
                InstallResult(pkg, false, "$pkg failed: ${t.javaClass.simpleName}: ${t.message ?: "unknown error"}")
            }
        }

        val okCount = results.count { it.ok }
        val summary = if (okCount == results.size) {
            "Queued $okCount/${results.size} app(s) via Aurora (installing...)"
        } else {
            val firstErr = results.firstOrNull { !it.ok }?.message ?: "unknown error"
            "$okCount/${results.size} OK — $firstErr"
        }
        PwxConfig.setLastPlayStatus(context, summary)
        results
    }

    private fun loadDeviceProperties(context: Context): Properties {
        val candidates = listOf("gplayapi_px_7a", "gplayapi_px_5a", "gplayapi_sm_s24u", "gplayapi_px_3a")
        for (rawName in candidates) {
            val resId = context.resources.getIdentifier(rawName, "raw", context.packageName)
            if (resId != 0) {
                val props = Properties()
                context.resources.openRawResource(resId).use { props.load(it) }
                if (props.isNotEmpty()) return props
            }
        }
        return DeviceManager.loadProperties("px_7a.properties")
            ?: throw IllegalStateException("Could not load gplayapi_px_7a device properties from res/raw.")
    }

    private fun isSameOrigin(targetUrl: String, serverUrl: String): Boolean {
        return runCatching {
            val a = URL(targetUrl)
            val b = URL(serverUrl)
            val aPort = if (a.port == -1) a.defaultPort else a.port
            val bPort = if (b.port == -1) b.defaultPort else b.port
            a.protocol.equals(b.protocol, ignoreCase = true) &&
                a.host.equals(b.host, ignoreCase = true) &&
                aPort == bPort
        }.getOrDefault(false)
    }

    private fun openHttpsFollowingRedirects(
        initialUrl: String,
        headers: Map<String, String> = emptyMap(),
        readTimeoutMs: Int = 90000
    ): HttpURLConnection {
        var currentUrl = initialUrl
        var redirects = 0
        while (true) {
            if (!currentUrl.startsWith("https://")) {
                throw IllegalArgumentException("Refusing non-HTTPS redirect")
            }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = readTimeoutMs
                instanceFollowRedirects = false
                useCaches = false
                setRequestProperty("User-Agent", "PWX-Global-MDM-Agent/2.0")
                setRequestProperty("Accept-Encoding", "identity")
                headers.forEach { (k, v) -> setRequestProperty(k, v) }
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

    private fun fetchDispenserAuth(context: Context, dispenserUrl: String): JSONObject {
        val serverUrl = PwxConfig.serverUrl(context)
        val token = PwxConfig.checkinToken(context)
        val headers = mutableMapOf("Accept" to "application/json")
        if (token.isNotBlank() && serverUrl.startsWith("https://") && isSameOrigin(dispenserUrl, serverUrl)) {
            headers["Authorization"] = "Bearer $token"
        }
        val conn = openHttpsFollowingRedirects(dispenserUrl, headers = headers, readTimeoutMs = 20000)
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IllegalStateException("HTTP $code from dispenser")
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            return JSONObject(body)
        } finally {
            runCatching { conn.disconnect() }
        }
    }

    private fun commitSplitInstall(
        context: Context,
        packageName: String,
        files: List<File>
    ) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(packageName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        var createdSessionId = installer.createSession(params)
        try {
            installer.openSession(createdSessionId).use { session ->
                for ((index, file) in files.withIndex()) {
                    val safeName = file.name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                        .ifBlank { "part_$index.apk" }
                    val conn = openHttpsFollowingRedirects(file.url, readTimeoutMs = 90000)
                    try {
                        val code = conn.responseCode
                        if (code !in 200..299) {
                            throw IllegalStateException("HTTP $code downloading $safeName")
                        }
                        val sizeBytes = if (file.size > 0L) file.size else -1L
                        conn.inputStream.use { input ->
                            session.openWrite(safeName, 0, sizeBytes).use { out ->
                                input.copyTo(out)
                                session.fsync(out)
                            }
                        }
                    } finally {
                        runCatching { conn.disconnect() }
                    }
                }
                val intent = Intent(context, PwxInstallStatusReceiver::class.java).apply {
                    putExtra("pwx_target_package", packageName)
                }
                val pi = PendingIntent.getBroadcast(
                    context,
                    createdSessionId,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                )
                session.commit(pi.intentSender)
                createdSessionId = -1
            }
        } catch (t: Throwable) {
            if (createdSessionId != -1) {
                runCatching { installer.abandonSession(createdSessionId) }
            }
            throw t
        }
    }
}
