package com.pwxglobal.mdmagent

import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Installs apps via Aurora OSS gplayapi using a user-configured HTTPS token dispenser
 * (never stores Google Workspace passwords or credentials inside the APK).
 *
 * Also supports hiding ONLY the Play Store launcher/UI (`com.android.vending`) via
 * DevicePolicyManager.setApplicationHidden while keeping Google Play Services
 * (`com.google.android.gms`) and Workspace apps (Gmail, Drive, Docs, Chrome, Meet) active.
 */
object PlayStoreInstaller {
    const val PLAY_STORE_PACKAGE = "com.android.vending"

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
        } catch (_: Exception) {
            false
        }
    }

    fun installPackages(
        context: Context,
        packages: List<String>,
        dispenserUrl: String
    ): List<InstallResult> {
        val cleanDispenser = dispenserUrl.trim().trimEnd('/')
        if (!cleanDispenser.startsWith("https://")) {
            return packages.map {
                InstallResult(it, false, "No HTTPS Aurora dispenser URL configured in policy.")
            }
        }
        val cleanPackages = packages
            .map { it.trim() }
            .filter { Regex("^[a-zA-Z0-9][a-zA-Z0-9._-]{1,148}$").matches(it) }
            .distinct()
        if (cleanPackages.isEmpty()) return emptyList()

        val authJson = try {
            fetchDispenserAuth(context, cleanDispenser)
        } catch (e: Exception) {
            return cleanPackages.map {
                InstallResult(it, false, "Dispenser request failed: ${e.message ?: "unknown error"}")
            }
        }

        val email = authJson.optString("email", "").trim()
        val aasToken = authJson.optString(
            "aasToken",
            authJson.optString("aas_token", authJson.optString("auth", ""))
        ).trim()
        if (email.isBlank() || aasToken.isBlank()) {
            return cleanPackages.map {
                InstallResult(it, false, "Dispenser JSON did not include email and aasToken/auth.")
            }
        }

        return cleanPackages.map { pkg ->
            try {
                val downloadUrls = resolveViaGPlayApi(email, aasToken, pkg)
                if (downloadUrls.isEmpty()) {
                    InstallResult(pkg, false, "No downloadable APK/split files returned by gplayapi.")
                } else {
                    commitSplitInstall(context, pkg, downloadUrls)
                    InstallResult(pkg, true, "Queued ${downloadUrls.size} APK file(s) via PackageInstaller.")
                }
            } catch (e: Exception) {
                InstallResult(pkg, false, e.message ?: "gplayapi install failed.")
            }
        }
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

    private fun fetchDispenserAuth(context: Context, dispenserUrl: String): JSONObject {
        val serverUrl = PwxConfig.serverUrl(context)
        val token = PwxConfig.checkinToken(context)
        val conn = (URL(dispenserUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 12000
            readTimeout = 20000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "PWX-Global-MDM-Agent/2.0")
            if (token.isNotBlank() && serverUrl.startsWith("https://") && isSameOrigin(dispenserUrl, serverUrl)) {
                setRequestProperty("Authorization", "Bearer $token")
            }
        }
        val code = conn.responseCode
        if (code !in 200..299) {
            throw IllegalStateException("HTTP $code from dispenser")
        }
        val body = conn.inputStream.bufferedReader().use { it.readText() }
        return JSONObject(body)
    }

    /**
     * Bridges cleanly to com.auroraoss:gplayapi at runtime (handles helper constructor/factory
     * differences across 3.x/4.x releases without breaking APK compilation).
     */
    private fun resolveViaGPlayApi(email: String, aasToken: String, packageName: String): List<Pair<String, String>> {
        val authHelperCls = Class.forName("com.aurora.gplayapi.helpers.AuthHelper")
        val authHelperObj = runCatching { authHelperCls.getField("INSTANCE").get(null) }.getOrNull()
        val buildMethod = authHelperCls.methods
            .filter { it.name == "build" && it.parameterCount >= 2 }
            .minByOrNull { it.parameterCount }
            ?: throw IllegalStateException("AuthHelper.build not found in gplayapi")

        val buildArgs = Array<Any?>(buildMethod.parameterCount) { null }
        buildArgs[0] = email
        buildArgs[1] = aasToken
        if (buildMethod.parameterCount >= 3) {
            val thirdType = buildMethod.parameterTypes[2]
            if (thirdType.isEnum) {
                buildArgs[2] = thirdType.enumConstants?.firstOrNull {
                    it.toString().equals("AAS", ignoreCase = true)
                } ?: thirdType.enumConstants?.firstOrNull()
            }
        }
        val authData = buildMethod.invoke(authHelperObj, *buildArgs)
            ?: throw IllegalStateException("AuthHelper.build returned null AuthData")

        val appDetailsHelper = instantiateHelper("com.aurora.gplayapi.helpers.AppDetailsHelper", authData)
        val getAppMethod = appDetailsHelper.javaClass.methods.firstOrNull {
            it.name == "getAppByPackageName" && it.parameterCount == 1
        } ?: throw IllegalStateException("AppDetailsHelper.getAppByPackageName not found")
        val app = getAppMethod.invoke(appDetailsHelper, packageName)
            ?: throw IllegalStateException("App not found in Play catalog: $packageName")

        val pkg = readProperty(app, "packageName")?.toString() ?: packageName
        val versionCode = (readProperty(app, "versionCode") as? Number)?.toLong() ?: 0L
        val offerType = (readProperty(app, "offerType") as? Number)?.toInt() ?: 1

        val purchaseHelper = instantiateHelper("com.aurora.gplayapi.helpers.PurchaseHelper", authData)
        val purchaseMethod = purchaseHelper.javaClass.methods
            .filter { it.name == "purchase" && it.parameterCount >= 3 }
            .minByOrNull { it.parameterCount }
            ?: throw IllegalStateException("PurchaseHelper.purchase not found")

        val purchaseArgs = arrayOfNulls<Any?>(purchaseMethod.parameterCount)
        purchaseArgs[0] = pkg
        purchaseArgs[1] = if (purchaseMethod.parameterTypes[1] == Int::class.javaPrimitiveType) {
            versionCode.toInt()
        } else {
            versionCode
        }
        purchaseArgs[2] = offerType

        val filesObj = purchaseMethod.invoke(purchaseHelper, *purchaseArgs) as? List<*>
            ?: return emptyList()

        val result = mutableListOf<Pair<String, String>>()
        for ((idx, item) in filesObj.withIndex()) {
            if (item == null) continue
            val url = readProperty(item, "url")?.toString()?.trim().orEmpty()
            val name = readProperty(item, "name")?.toString()?.trim().orEmpty()
                .ifBlank { "split_$idx.apk" }
            if (url.startsWith("https://")) {
                result.add(name to url)
            }
        }
        return result
    }

    private fun instantiateHelper(className: String, authData: Any): Any {
        val cls = Class.forName(className)
        cls.constructors.firstOrNull { it.parameterCount == 1 }?.let { ctor ->
            return ctor.newInstance(authData)
        }
        val companion = runCatching { cls.getField("Companion").get(null) }.getOrNull()
        if (companion != null) {
            companion.javaClass.methods.firstOrNull {
                (it.name == "with" || it.name == "getInstance") && it.parameterCount == 1
            }?.let { m ->
                return m.invoke(companion, authData)!!
            }
        }
        cls.methods.firstOrNull {
            (it.name == "with" || it.name == "getInstance") && it.parameterCount == 1
        }?.let { m ->
            return m.invoke(null, authData)!!
        }
        throw IllegalStateException("Could not instantiate $className")
    }

    private fun readProperty(target: Any, name: String): Any? {
        val getterName = "get" + name.replaceFirstChar { it.uppercaseChar() }
        return runCatching {
            target.javaClass.methods.firstOrNull { it.name == getterName && it.parameterCount == 0 }
                ?.invoke(target)
        }.getOrNull() ?: runCatching {
            target.javaClass.getDeclaredField(name).apply { isAccessible = true }.get(target)
        }.getOrNull()
    }

    private fun commitSplitInstall(
        context: Context,
        packageName: String,
        files: List<Pair<String, String>>
    ) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(packageName)
        val sessionId = installer.createSession(params)
        installer.openSession(sessionId).use { session ->
            for ((index, pair) in files.withIndex()) {
                val (fileName, url) = pair
                val safeName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "part_$index.apk" }
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 90000
                    instanceFollowRedirects = true
                    setRequestProperty("User-Agent", "PWX-Global-MDM-Agent/2.0")
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    throw IllegalStateException("HTTP $code downloading $safeName")
                }
                conn.inputStream.use { input ->
                    session.openWrite(safeName, 0, -1).use { out ->
                        input.copyTo(out)
                        session.fsync(out)
                    }
                }
            }
            val intent = Intent(context, PwxInstallStatusReceiver::class.java).apply {
                putExtra("pwx_target_package", packageName)
            }
            val pi = PendingIntent.getBroadcast(
                context,
                sessionId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
            )
            session.commit(pi.intentSender)
        }
    }
}
