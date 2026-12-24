package com.pwxglobal.mdmagent

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.os.Build
import android.provider.Settings
import android.util.Base64
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * AccessibilityService that lets authorized IT admins send tap, swipe, and
 * Back/Home/Recents actions during a user-initiated Remote Support session
 * (`PwxRemoteService`) OR run an admin-enforced managed remote session on
 * Android 11+ (API 30+) using `takeScreenshot()` without repeated MediaProjection
 * prompts. Always displays a visible ongoing notification while capturing.
 */
class PwxRemoteAccessibilityService : AccessibilityService() {
    private val screenshotExecutor = Executors.newSingleThreadExecutor()
    private val enforcedRunning = AtomicBoolean(false)
    private var streamThread: Thread? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // We do not inspect or exfiltrate screen content/events.
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        stopEnforcedSession()
        screenshotExecutor.shutdownNow()
        if (instance === this) instance = null
        super.onDestroy()
    }

    fun performRemoteTap(normX: Float, normY: Float): Boolean {
        val dm = resources.displayMetrics
        val x = (normX.coerceIn(0f, 1f) * dm.widthPixels)
        val y = (normY.coerceIn(0f, 1f) * dm.heightPixels)
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0L, 60L)
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }

    fun performRemoteSwipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long = 260L): Boolean {
        val dm = resources.displayMetrics
        val path = Path().apply {
            moveTo(x1.coerceIn(0f, 1f) * dm.widthPixels, y1.coerceIn(0f, 1f) * dm.heightPixels)
            lineTo(x2.coerceIn(0f, 1f) * dm.widthPixels, y2.coerceIn(0f, 1f) * dm.heightPixels)
        }
        val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs.coerceIn(80L, 1200L))
        return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
    }

    fun performRemoteNav(action: String): Boolean {
        return when (action) {
            "back" -> performGlobalAction(GLOBAL_ACTION_BACK)
            "home" -> performGlobalAction(GLOBAL_ACTION_HOME)
            "recents" -> performGlobalAction(GLOBAL_ACTION_RECENTS)
            else -> false
        }
    }

    private fun startEnforcedSessionInternal(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return false
        }
        if (enforcedRunning.getAndSet(true)) {
            return true
        }
        isEnforcedSessionActive = true
        showEnforcedNotification()
        sendBroadcast(Intent(PwxRemoteService.ACTION_STATE_CHANGED).setPackage(packageName))
        streamThread = Thread { enforcedStreamLoop() }.also { it.start() }
        return true
    }

    private fun stopEnforcedSessionInternal() {
        enforcedRunning.set(false)
        isEnforcedSessionActive = false
        streamThread?.interrupt()
        streamThread = null
        cancelEnforcedNotification()
        sendBroadcast(Intent(PwxRemoteService.ACTION_STATE_CHANGED).setPackage(packageName))
    }

    @SuppressLint("HardwareIds")
    private fun enforcedStreamLoop() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            stopEnforcedSessionInternal()
            return
        }
        val serverUrl = PwxConfig.serverUrl(this)
        val token = PwxConfig.checkinToken(this)
        val deviceId = Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID) ?: "android-device"
        if (!serverUrl.startsWith("https://") || token.isBlank()) {
            stopEnforcedSessionInternal()
            return
        }

        while (enforcedRunning.get()) {
            try {
                val frame = captureScreenshotJpeg()
                if (frame != null && frame.first.isNotEmpty() && frame.first.size <= 280_000) {
                    val payload = JSONObject().apply {
                        put("deviceId", deviceId)
                        put("width", frame.second)
                        put("height", frame.third)
                        put("accessibilityEnabled", true)
                        put("captureSource", "enforced_accessibility")
                        put("imageBase64", Base64.encodeToString(frame.first, Base64.NO_WRAP))
                    }
                    val conn = (URL("$serverUrl/api/mdm/dpc/remote/frame").openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 8000
                        readTimeout = 10000
                        doOutput = true
                        setRequestProperty("Authorization", "Bearer $token")
                        setRequestProperty("Content-Type", "application/json")
                    }
                    try {
                        OutputStreamWriter(conn.outputStream).use { it.write(payload.toString()) }
                        if (conn.responseCode in 200..299) {
                            val respText = conn.inputStream.bufferedReader().use { it.readText() }
                            val resp = JSONObject(respText)
                            val actions = resp.optJSONArray("actions")
                            if (actions != null) {
                                for (i in 0 until actions.length()) {
                                    val act = actions.optJSONObject(i) ?: continue
                                    val type = act.optString("type", "")
                                    if (type == "stop") {
                                        stopEnforcedSessionInternal()
                                        return
                                    }
                                    if (enforcedRunning.get()) {
                                        executeAction(
                                            type = type,
                                            x = act.optDouble("x", 0.0).toFloat(),
                                            y = act.optDouble("y", 0.0).toFloat(),
                                            x2 = act.optDouble("x2", 0.0).toFloat(),
                                            y2 = act.optDouble("y2", 0.0).toFloat()
                                        )
                                    }
                                }
                            }
                        }
                    } finally {
                        runCatching { conn.disconnect() }
                    }
                }
            } catch (_: Throwable) {
                // Transient error; retry next tick while session remains active
            }
            try {
                // Android 11+ rate-limits takeScreenshot() to roughly 1 per second
                Thread.sleep(1150L)
            } catch (_: InterruptedException) {
                break
            }
        }
    }

    private fun captureScreenshotJpeg(): Triple<ByteArray, Int, Int>? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
        val lock = Object()
        var result: Triple<ByteArray, Int, Int>? = null
        var done = false

        try {
            takeScreenshot(
                Display.DEFAULT_DISPLAY,
                screenshotExecutor,
                object : TakeScreenshotCallback {
                    override fun onSuccess(screenshot: ScreenshotResult) {
                        var hwBmp: Bitmap? = null
                        var swBmp: Bitmap? = null
                        var scaled: Bitmap? = null
                        try {
                            hwBmp = Bitmap.wrapHardwareBuffer(screenshot.hardwareBuffer, screenshot.colorSpace)
                            if (hwBmp != null) {
                                swBmp = hwBmp.copy(Bitmap.Config.ARGB_8888, false)
                                val targetW = 540
                                val scale = if (swBmp.width > 0) targetW.toFloat() / swBmp.width else 0.5f
                                val targetH = (swBmp.height * scale).toInt().coerceIn(320, 1280)
                                scaled = Bitmap.createScaledBitmap(swBmp, targetW, targetH, true)
                                val out = ByteArrayOutputStream()
                                scaled.compress(Bitmap.CompressFormat.JPEG, 52, out)
                                result = Triple(out.toByteArray(), targetW, targetH)
                            }
                        } catch (_: Throwable) {
                            result = null
                        } finally {
                            runCatching { screenshot.hardwareBuffer.close() }
                            runCatching { scaled?.recycle() }
                            runCatching { swBmp?.recycle() }
                            runCatching { hwBmp?.recycle() }
                            synchronized(lock) {
                                done = true
                                lock.notifyAll()
                            }
                        }
                    }

                    override fun onFailure(errorCode: Int) {
                        synchronized(lock) {
                            done = true
                            lock.notifyAll()
                        }
                    }
                }
            )
            synchronized(lock) {
                if (!done) {
                    lock.wait(3000L)
                }
            }
        } catch (_: Throwable) {
            return null
        }
        return result
    }

    private fun showEnforcedNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                PwxRemoteService.CHANNEL_ID,
                "PWX Remote Support",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Shows when a managed remote support session is active."
            }
            nm.createNotificationChannel(ch)
        }
        val openIntent = PendingIntent.getActivity(
            this,
            21,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val note = NotificationCompat.Builder(this, PwxRemoteService.CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("PWX Managed Remote Session Active")
            .setContentText("Your screen is being viewed by PWX Global IT.")
            .setContentIntent(openIntent)
            .setOngoing(true)
            .build()
        runCatching { nm.notify(ENFORCED_NOTIFICATION_ID, note) }
    }

    private fun cancelEnforcedNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        runCatching { nm.cancel(ENFORCED_NOTIFICATION_ID) }
    }

    companion object {
        private const val ENFORCED_NOTIFICATION_ID = 4203

        @Volatile
        private var instance: PwxRemoteAccessibilityService? = null

        @Volatile
        var isEnforcedSessionActive: Boolean = false
            private set

        fun isEnabled(): Boolean = instance != null

        fun isAnySessionActive(): Boolean = PwxRemoteService.isSessionActive || isEnforcedSessionActive

        fun startEnforcedSession(): Boolean {
            val svc = instance ?: return false
            return svc.startEnforcedSessionInternal()
        }

        fun stopEnforcedSession() {
            instance?.stopEnforcedSessionInternal()
        }

        fun executeAction(
            type: String,
            x: Float = 0f,
            y: Float = 0f,
            x2: Float = 0f,
            y2: Float = 0f
        ): Boolean {
            val svc = instance ?: return false
            return when (type) {
                "tap" -> svc.performRemoteTap(x, y)
                "swipe" -> svc.performRemoteSwipe(x, y, x2, y2)
                "back", "home", "recents" -> svc.performRemoteNav(type)
                else -> false
            }
        }
    }
}
