package com.pwxglobal.mdmagent

import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import android.os.Build
import com.aurora.gplayapi.DeviceManager
import com.aurora.gplayapi.data.models.App
import com.aurora.gplayapi.data.models.AuthData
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
 * Installs and updates apps via Aurora OSS gplayapi 3.4.2 using a user-configured HTTPS token dispenser
 * (never stores Google Workspace passwords or credentials inside the APK).
 *
 * Patches the gplayapi device profile with the phone's real CPU ABIs, Android SDK level,
 * and screen density so Google Play delivers compatible APK splits, and atomically installs
 * required shared libraries (such as com.google.android.trichromelibrary for Chrome) via
 * PackageInstaller multi-package sessions on Android 10+.
 */
object PlayStoreInstaller {
    const val PLAY_STORE_PACKAGE = "com.android.vending"
    private const val MAX_HTTPS_REDIRECTS = 6
    private const val BULK_DETAILS_BATCH_SIZE = 40
    private val auroraLock = Any()

    data class InstallResult(
        val packageName: String,
        val ok: Boolean,
        val message: String
    )

    private data class PackageBundle(
        val packageName: String,
        val files: List<File>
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

    private fun authenticate(context: Context, dispenserUrl: String): Pair<AuthData?, String?> {
        val cleanDispenser = dispenserUrl.trim().trimEnd('/')
        if (!cleanDispenser.startsWith("https://")) {
            return null to "No HTTPS Aurora dispenser URL configured in policy."
        }
        PwxConfig.setLastPlayStatus(context, "Fetching Aurora token...")
        val authJson = try {
            fetchDispenserAuth(context, cleanDispenser)
        } catch (t: Throwable) {
            return null to "Dispenser failed: ${t.javaClass.simpleName}: ${t.message ?: "unknown error"}"
        }
        val email = authJson.optString("email", "").trim()
        val aasToken = authJson.optString(
            "aasToken",
            authJson.optString("aas_token", authJson.optString("auth", ""))
        ).trim()
        if (email.isBlank() || aasToken.isBlank()) {
            return null to "Dispenser JSON missing email or aasToken/auth."
        }
        PwxConfig.setLastPlayStatus(context, "Authenticating with Google Play...")
        return try {
            val deviceProps = loadDeviceProperties(context)
            val authData = AuthHelper.build(
                email = email,
                token = aasToken,
                tokenType = AuthHelper.Token.AAS,
                isAnonymous = false,
                properties = deviceProps,
                locale = Locale.getDefault()
            )
            authData to null
        } catch (t: Throwable) {
            val detail = (t.message ?: t.cause?.message ?: "unknown error").trim()
            null to "Play auth failed: ${t.javaClass.simpleName}: $detail"
        }
    }

    private fun installResolvedApp(
        context: Context,
        appDetailsHelper: AppDetailsHelper,
        purchaseHelper: PurchaseHelper,
        app: App,
        versionNote: String = ""
    ): InstallResult {
        val pkg = app.packageName
        val bundles = mutableListOf<PackageBundle>()

        // Resolve required shared static libraries (e.g. TrichromeLibrary for Chrome)
        for (dep in app.dependencies.dependentLibraries) {
            val depBundle = resolveAppBundle(appDetailsHelper, purchaseHelper, dep)
            if (depBundle != null) {
                bundles.add(depBundle)
            }
        }

        val mainFiles = fetchApkFiles(purchaseHelper, app)
        if (mainFiles.isEmpty()) {
            return InstallResult(
                pkg,
                false,
                "No downloadable APK/split files returned for $pkg (v${app.versionCode})."
            )
        }
        bundles.add(PackageBundle(pkg, mainFiles))
        val totalFiles = bundles.sumOf { it.files.size }
        val depLabel = if (bundles.size > 1) " + ${bundles.size - 1} lib(s)" else ""
        PwxConfig.setLastPlayStatus(
            context,
            "Downloading $pkg$versionNote$depLabel ($totalFiles APK part(s))..."
        )
        commitBundles(context, pkg, bundles)
        val verText = if (versionNote.isNotEmpty()) versionNote else " v${app.versionCode}"
        return InstallResult(
            pkg,
            true,
            "Queued $pkg$verText$depLabel ($totalFiles APK file(s), ABI ${Build.SUPPORTED_ABIS.firstOrNull() ?: "?"}) silently."
        )
    }

    fun installPackages(
        context: Context,
        packages: List<String>,
        dispenserUrl: String
    ): List<InstallResult> = synchronized(auroraLock) {
        val cleanPackages = packages
            .map { it.trim() }
            .filter { Regex("^[a-zA-Z0-9][a-zA-Z0-9._-]{1,148}$").matches(it) }
            .distinct()
        if (cleanPackages.isEmpty()) {
            PwxConfig.setLastPlayStatus(context, "No valid package names listed for Aurora.")
            return@synchronized emptyList()
        }

        val (authData, authError) = authenticate(context, dispenserUrl)
        if (authData == null) {
            val msg = authError ?: "Play auth failed."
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
                    installResolvedApp(context, appDetailsHelper, purchaseHelper, app)
                }
            } catch (t: Throwable) {
                val detail = (t.message ?: t.cause?.message ?: "unknown error").trim()
                InstallResult(pkg, false, "$pkg failed: ${t.javaClass.simpleName}: $detail")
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

    /**
     * Checks all installed user apps, updated system apps, and Google apps against Google Play's
     * bulkDetails API via Aurora gplayapi, then silently queues updates for every outdated free app.
     */
    fun updateAllOutdatedApps(
        context: Context,
        dispenserUrl: String
    ): List<InstallResult> = synchronized(auroraLock) {
        val (authData, authError) = authenticate(context, dispenserUrl)
        if (authData == null) {
            val msg = authError ?: "Play auth failed."
            PwxConfig.setLastPlayStatus(context, msg)
            return@synchronized listOf(InstallResult("aurora_update_all", false, msg))
        }

        val pm = context.packageManager
        val installedVersions = mutableMapOf<String, Long>()
        for (pi in pm.getInstalledPackages(0)) {
            val pkg = pi.packageName ?: continue
            if (pkg == context.packageName || pkg == PLAY_STORE_PACKAGE) continue
            val appInfo = pi.applicationInfo
            val flags = appInfo?.flags ?: 0
            val isSystem = (flags and ApplicationInfo.FLAG_SYSTEM) != 0
            val isUpdatedSystem = (flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
            val isGoogleOrChrome = pkg.startsWith("com.google.") || pkg == "com.android.chrome"
            if (isSystem && !isUpdatedSystem && !isGoogleOrChrome) continue
            val installedVer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pi.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pi.versionCode.toLong()
            }
            installedVersions[pkg] = installedVer
        }

        if (installedVersions.isEmpty()) {
            val msg = "No eligible installed apps found to check."
            PwxConfig.setLastPlayStatus(context, msg)
            return@synchronized listOf(InstallResult("aurora_update_all", true, msg))
        }

        val appDetailsHelper = AppDetailsHelper(authData)
        val purchaseHelper = PurchaseHelper(authData)
        val outdated = mutableListOf<Pair<App, Long>>()
        val batches = installedVersions.keys.sorted().chunked(BULK_DETAILS_BATCH_SIZE)

        for ((idx, batch) in batches.withIndex()) {
            PwxConfig.setLastPlayStatus(
                context,
                "Checking Play updates (${idx + 1}/${batches.size}, ${installedVersions.size} apps)..."
            )
            try {
                val apps = appDetailsHelper.getAppByPackageName(batch)
                for (app in apps) {
                    val curVer = installedVersions[app.packageName] ?: continue
                    val isFree = app.isFree || app.offerType == 1
                    if (app.versionCode > 0 && app.versionCode.toLong() > curVer && isFree) {
                        outdated.add(app to curVer)
                    }
                }
            } catch (_: Throwable) {
                // Keep checking remaining batches if Play rejects an unknown/vendor package in one batch
            }
        }

        if (outdated.isEmpty()) {
            val msg = "Checked ${installedVersions.size} app(s) — all up to date!"
            PwxConfig.setLastPlayStatus(context, msg)
            return@synchronized listOf(InstallResult("aurora_update_all", true, msg))
        }

        val results = mutableListOf<InstallResult>()
        for ((app, curVer) in outdated) {
            try {
                results.add(
                    installResolvedApp(
                        context,
                        appDetailsHelper,
                        purchaseHelper,
                        app,
                        versionNote = " (v$curVer -> v${app.versionCode})"
                    )
                )
            } catch (t: Throwable) {
                val detail = (t.message ?: t.cause?.message ?: "unknown error").trim()
                results.add(
                    InstallResult(
                        app.packageName,
                        false,
                        "${app.packageName} (v$curVer -> v${app.versionCode}) failed: ${t.javaClass.simpleName}: $detail"
                    )
                )
            }
        }

        val okCount = results.count { it.ok }
        val summary = "Checked ${installedVersions.size} apps: queued $okCount/${outdated.size} update(s)"
        PwxConfig.setLastPlayStatus(context, summary)
        results
    }

    private fun resolveAppBundle(
        appDetailsHelper: AppDetailsHelper,
        purchaseHelper: PurchaseHelper,
        dep: App
    ): PackageBundle? {
        val depPkg = dep.packageName.trim()
        if (depPkg.isEmpty()) return null
        val target = if (dep.versionCode > 0) dep else appDetailsHelper.getAppByPackageName(depPkg)
        if (target.versionCode <= 0) return null
        val files = fetchApkFiles(purchaseHelper, target)
        return if (files.isNotEmpty()) PackageBundle(target.packageName, files) else null
    }

    private fun fetchApkFiles(purchaseHelper: PurchaseHelper, app: App): List<File> {
        val offerType = if (app.offerType > 0) app.offerType else 1
        val allFiles = purchaseHelper.purchase(
            packageName = app.packageName,
            versionCode = app.versionCode,
            offerType = offerType
        )
        return allFiles.filter {
            (it.type == File.FileType.BASE || it.type == File.FileType.SPLIT) &&
                it.url.startsWith("https://")
        }
    }

    private fun loadDeviceProperties(context: Context): Properties {
        val candidates = listOf("gplayapi_px_7a", "gplayapi_px_5a", "gplayapi_sm_s24u", "gplayapi_px_3a")
        var loaded: Properties? = null
        for (rawName in candidates) {
            val resId = context.resources.getIdentifier(rawName, "raw", context.packageName)
            if (resId != 0) {
                val props = Properties()
                context.resources.openRawResource(resId).use { props.load(it) }
                if (props.isNotEmpty()) {
                    loaded = props
                    break
                }
            }
        }
        val props = loaded
            ?: DeviceManager.loadProperties("px_7a.properties")
            ?: throw IllegalStateException("Could not load gplayapi_px_7a device properties from res/raw.")

        // Override hardware/OS fields with this phone's real ABI, SDK, and display specs so
        // Google Play serves splits compatible with this exact device instead of Pixel 7a defaults.
        if (Build.SUPPORTED_ABIS.isNotEmpty()) {
            props.setProperty("Platforms", Build.SUPPORTED_ABIS.joinToString(","))
        }
        props.setProperty("Build.VERSION.SDK_INT", Build.VERSION.SDK_INT.toString())
        if (!Build.VERSION.RELEASE.isNullOrBlank()) {
            props.setProperty("Build.VERSION.RELEASE", Build.VERSION.RELEASE)
        }
        runCatching {
            val dm = context.resources.displayMetrics
            if (dm.densityDpi > 0) props.setProperty("Screen.Density", dm.densityDpi.toString())
            if (dm.widthPixels > 0) props.setProperty("Screen.Width", dm.widthPixels.toString())
            if (dm.heightPixels > 0) props.setProperty("Screen.Height", dm.heightPixels.toString())
        }
        return props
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

    private fun writeBundleToSession(session: PackageInstaller.Session, files: List<File>) {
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
    }

    private fun commitBundles(
        context: Context,
        primaryPackageName: String,
        bundles: List<PackageBundle>
    ) {
        val installer = context.packageManager.packageInstaller
        if (bundles.size > 1 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val createdIds = mutableListOf<Int>()
            var parentId = -1
            try {
                val parentParams = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                parentParams.setMultiPackage()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    parentParams.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
                parentId = installer.createSession(parentParams)
                createdIds.add(parentId)

                val childIds = mutableListOf<Int>()
                for (bundle in bundles) {
                    val childParams = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                    childParams.setAppPackageName(bundle.packageName)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        childParams.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                    }
                    val childId = installer.createSession(childParams)
                    createdIds.add(childId)
                    installer.openSession(childId).use { childSession ->
                        writeBundleToSession(childSession, bundle.files)
                    }
                    childIds.add(childId)
                }

                installer.openSession(parentId).use { parentSession ->
                    for (childId in childIds) {
                        parentSession.addChildSessionId(childId)
                    }
                    val intent = Intent(context, PwxInstallStatusReceiver::class.java).apply {
                        putExtra("pwx_target_package", primaryPackageName)
                    }
                    val pi = PendingIntent.getBroadcast(
                        context,
                        parentId,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                    )
                    parentSession.commit(pi.intentSender)
                }
                createdIds.clear()
            } catch (t: Throwable) {
                for (id in createdIds.asReversed()) {
                    runCatching { installer.abandonSession(id) }
                }
                throw t
            }
            return
        }

        // Single package (or API 26-28 fallback: install dependent libs sequentially first)
        for (bundle in bundles) {
            var sessionId = -1
            try {
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(bundle.packageName)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
                sessionId = installer.createSession(params)
                installer.openSession(sessionId).use { session ->
                    writeBundleToSession(session, bundle.files)
                    val intent = Intent(context, PwxInstallStatusReceiver::class.java).apply {
                        putExtra("pwx_target_package", bundle.packageName)
                    }
                    val pi = PendingIntent.getBroadcast(
                        context,
                        sessionId,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                    )
                    session.commit(pi.intentSender)
                    sessionId = -1
                }
            } catch (t: Throwable) {
                if (sessionId != -1) {
                    runCatching { installer.abandonSession(sessionId) }
                }
                throw t
            }
        }
    }
}
