package com.pwxglobal.mdmagent

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.provider.Settings
import android.util.Base64
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Visible, consent-based Remote Support foreground service.
 * Only starts after the device user grants Android's MediaProjection consent prompt,
 * shows a persistent notification with a Stop action, and streams downscaled JPEG frames
 * (~1 fps) to the authenticated PWX Global MDM Worker relay.
 */
class PwxRemoteService : Service() {
    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private var uploadThread: Thread? = null
    private val running = AtomicBoolean(false)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSession()
            return START_NOT_STICKY
        }

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
            ?: Activity.RESULT_CANCELED
        @Suppress("DEPRECATION")
        val data: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA)
        }
        if (resultCode != Activity.RESULT_OK || data == null) {
            stopSelf()
            return START_NOT_STICKY
        }

        ensureChannel()
        val notification = buildActiveNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val proj = mgr.getMediaProjection(resultCode, data)
        if (proj == null) {
            stopSelf()
            return START_NOT_STICKY
        }

        stopCaptureResources()
        projection = proj
        proj.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                stopSession()
            }
        }, null)

        val dm = resources.displayMetrics
        val targetWidth = 540
        val scale = if (dm.widthPixels > 0) targetWidth.toFloat() / dm.widthPixels else 0.5f
        val targetHeight = (dm.heightPixels * scale).toInt().coerceIn(320, 1280)

        captureThread = HandlerThread("pwx_remote_capture").also { it.start() }
        captureHandler = Handler(captureThread!!.looper)
        imageReader = ImageReader.newInstance(targetWidth, targetHeight, PixelFormat.RGBA_8888, 2)
        virtualDisplay = proj.createVirtualDisplay(
            "PWXRemoteSupport",
            targetWidth,
            targetHeight,
            dm.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader!!.surface,
            null,
            captureHandler
        )

        running.set(true)
        isSessionActive = true
        notifyStateChanged(this)

        uploadThread = Thread { streamLoop(targetWidth, targetHeight) }.also { it.start() }
        return START_NOT_STICKY
    }

    @SuppressLint("HardwareIds")
    private fun streamLoop(width: Int, height: Int) {
        val serverUrl = PwxConfig.serverUrl(this)
        val token = PwxConfig.checkinToken(this)
        val deviceId = Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID) ?: "android-device"
        if (!serverUrl.startsWith("https://") || token.isBlank()) {
            stopSession()
            return
        }

        while (running.get()) {
            try {
                val frameBytes = grabJpegFrame(width, height)
                if (frameBytes != null && frameBytes.isNotEmpty() && frameBytes.size <= 280_000) {
                    val payload = JSONObject().apply {
                        put("deviceId", deviceId)
                        put("width", width)
                        put("height", height)
                        put("accessibilityEnabled", PwxRemoteAccessibilityService.isEnabled())
                        put("imageBase64", Base64.encodeToString(frameBytes, Base64.NO_WRAP))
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
                                        stopSession()
                                        return
                                    }
                                    if (running.get()) {
                                        PwxRemoteAccessibilityService.executeAction(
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
                // Transient network error; continue while session stays active
            }
            try {
                Thread.sleep(1100L)
            } catch (_: InterruptedException) {
                break
            }
        }
    }

    private fun grabJpegFrame(targetWidth: Int, targetHeight: Int): ByteArray? {
        val reader = imageReader ?: return null
        val image = reader.acquireLatestImage() ?: return null
        try {
            val plane = image.planes[0]
            val buffer = plane.buffer
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val rowPadding = rowStride - pixelStride * image.width
            val paddedWidth = image.width + rowPadding / pixelStride
            val rawBmp = Bitmap.createBitmap(paddedWidth, image.height, Bitmap.Config.ARGB_8888)
            rawBmp.copyPixelsFromBuffer(buffer)
            val cropped = Bitmap.createBitmap(rawBmp, 0, 0, targetWidth.coerceAtMost(rawBmp.width), targetHeight.coerceAtMost(rawBmp.height))
            if (cropped !== rawBmp) rawBmp.recycle()
            val out = ByteArrayOutputStream()
            cropped.compress(Bitmap.CompressFormat.JPEG, 55, out)
            cropped.recycle()
            return out.toByteArray()
        } catch (_: Throwable) {
            return null
        } finally {
            runCatching { image.close() }
        }
    }

    private fun stopSession() {
        running.set(false)
        isSessionActive = false
        stopCaptureResources()
        notifyStateChanged(this)
        runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
        stopSelf()
    }

    private fun stopCaptureResources() {
        runCatching { virtualDisplay?.release() }
        virtualDisplay = null
        runCatching { imageReader?.close() }
        imageReader = null
        runCatching { projection?.stop() }
        projection = null
        runCatching { captureThread?.quitSafely() }
        captureThread = null
        captureHandler = null
    }

    override fun onDestroy() {
        running.set(false)
        isSessionActive = false
        stopCaptureResources()
        uploadThread?.interrupt()
        uploadThread = null
        notifyStateChanged(this)
        super.onDestroy()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "PWX Remote Support",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Shows when a user-approved Remote Support screen sharing session is active."
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildActiveNotification(): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            10,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this,
            11,
            Intent(this, PwxRemoteService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("PWX Remote Support Active")
            .setContentText("Your screen is shared with PWX Global IT. Tap Stop to end.")
            .setContentIntent(openIntent)
            .setOngoing(true)
            .addAction(0, "Stop", stopIntent)
            .build()
    }

    companion object {
        const val CHANNEL_ID = "pwx_remote_support"
        const val NOTIFICATION_ID = 4201
        const val REQUEST_NOTIFICATION_ID = 4202
        const val ACTION_START = "com.pwxglobal.mdmagent.REMOTE_START"
        const val ACTION_STOP = "com.pwxglobal.mdmagent.REMOTE_STOP"
        const val ACTION_STATE_CHANGED = "com.pwxglobal.mdmagent.REMOTE_STATE_CHANGED"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"

        @Volatile
        var isSessionActive: Boolean = false
            private set

        fun start(context: Context, resultCode: Int, data: Intent) {
            val intent = Intent(context, PwxRemoteService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_RESULT_CODE, resultCode)
                putExtra(EXTRA_RESULT_DATA, data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            context.startService(Intent(context, PwxRemoteService::class.java).apply { action = ACTION_STOP })
        }

        fun showInviteNotification(context: Context) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "PWX Remote Support",
                    NotificationManager.IMPORTANCE_HIGH
                )
                nm.createNotificationChannel(ch)
            }
            val openIntent = PendingIntent.getActivity(
                context,
                12,
                Intent(context, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val note = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("IT Remote Support Requested")
                .setContentText("Tap to open PWX Global MDM and start screen sharing.")
                .setContentIntent(openIntent)
                .setAutoCancel(true)
                .build()
            nm.notify(REQUEST_NOTIFICATION_ID, note)
        }

        private fun notifyStateChanged(context: Context) {
            context.sendBroadcast(Intent(ACTION_STATE_CHANGED).setPackage(context.packageName))
        }
    }
}
