package com.pwxglobal.mdmagent

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.view.accessibility.AccessibilityEvent

/**
 * Optional, explicitly user-enabled AccessibilityService that lets authorized IT admins
 * send tap, swipe, and Back/Home/Recents actions ONLY while a user-initiated Remote Support
 * session (PwxRemoteService) is actively running.
 */
class PwxRemoteAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // We do not inspect or exfiltrate screen content/events.
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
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

    companion object {
        @Volatile
        private var instance: PwxRemoteAccessibilityService? = null

        fun isEnabled(): Boolean = instance != null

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
