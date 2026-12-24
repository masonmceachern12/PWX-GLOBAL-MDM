package com.pwxglobal.mdmagent

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.content.res.ResourcesCompat
import androidx.appcompat.app.AppCompatActivity
import java.io.File

class MainActivity : AppCompatActivity() {
    private var isDeviceOwner: Boolean = false
    private var ownerBadge: TextView? = null
    private var versionValue: TextView? = null
    private var otaValue: TextView? = null
    private var auroraValue: TextView? = null
    private var syncValue: TextView? = null
    private var syncNote: TextView? = null
    private var remoteStatusBadge: TextView? = null
    private var remoteShareBtn: Button? = null
    private var accessibilityBtn: Button? = null
    private var sansRegular: Typeface? = null
    private var sansSemiBold: Typeface? = null
    private var sansBold: Typeface? = null
    private var monoMedium: Typeface? = null

    private val remoteStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            refreshStatus()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        isDeviceOwner = dpm.isDeviceOwnerApp(packageName)

        sansRegular = runCatching { ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_400) }.getOrNull()
        sansSemiBold = runCatching { ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_600) }.getOrNull()
        sansBold = runCatching { ResourcesCompat.getFont(this, R.font.plus_jakarta_sans_700) }.getOrNull()
        monoMedium = runCatching { ResourcesCompat.getFont(this, R.font.ibm_plex_mono_500) }.getOrNull()

        window.statusBarColor = COLOR_SLATE_50
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        }

        val orgName = PwxConfig.orgName(this).ifBlank { "PWX Global" }

        val scroll = ScrollView(this).apply {
            setBackgroundColor(COLOR_SLATE_50)
            isFillViewport = true
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(28), dp(20), dp(32))
        }

        // Brand Header Row
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(20) }
        }
        val logoView = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            layoutParams = LinearLayout.LayoutParams(dp(52), dp(52)).apply {
                rightMargin = dp(14)
            }
            background = roundedBg(Color.parseColor("#032603"), dp(12).toFloat(), COLOR_SLATE_200, dp(1))
            clipToOutline = true
        }
        val uploadedLogo = File(filesDir, "agent_logo.img")
        val uploadedBmp = if (uploadedLogo.exists() && uploadedLogo.length() > 0L) {
            runCatching { BitmapFactory.decodeFile(uploadedLogo.absolutePath) }.getOrNull()
        } else null
        if (uploadedBmp != null) {
            logoView.setImageBitmap(uploadedBmp)
        } else {
            logoView.setImageResource(R.drawable.pwx_brand_logo)
        }

        val titleCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        titleCol.addView(TextView(this).apply {
            text = orgName
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setTextColor(COLOR_SLATE_900)
            typeface = sansBold ?: Typeface.DEFAULT_BOLD
        })
        titleCol.addView(TextView(this).apply {
            text = "Device Management Console"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(COLOR_SLATE_500)
            typeface = sansSemiBold ?: Typeface.DEFAULT
        })
        headerRow.addView(logoView)
        headerRow.addView(titleCol)
        root.addView(headerRow)

        // Device Status Card
        val statusCard = createCard()
        val statusHeader = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(12) }
        }
        statusHeader.addView(TextView(this).apply {
            text = "DEVICE STATUS"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            letterSpacing = 0.08f
            setTextColor(COLOR_SLATE_500)
            typeface = sansBold ?: Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        })
        ownerBadge = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = sansSemiBold ?: Typeface.DEFAULT_BOLD
            setPadding(dp(10), dp(4), dp(10), dp(4))
        }
        statusHeader.addView(ownerBadge)
        statusCard.addView(statusHeader)

        versionValue = addMetricRow(statusCard, "Agent Version", mono = true)
        addMetricRow(statusCard, "Server", mono = true).text = "cloud.pwxglobal.co.uk"
        otaValue = addMetricRow(statusCard, "Last Update", mono = false)
        auroraValue = addMetricRow(statusCard, "Last Aurora", mono = false)
        syncValue = addMetricRow(statusCard, "Last Sync", mono = true, showDivider = false)

        val syncBtn = createButton("Sync Policy Now", ButtonKind.PRIMARY).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(14) }
            setOnClickListener {
                PwxSyncWorker.runNow(this@MainActivity)
                syncNote?.visibility = View.VISIBLE
                syncNote?.text = "Sync triggered — wait ~30s for policy and app updates."
            }
        }
        statusCard.addView(syncBtn)

        syncNote = TextView(this).apply {
            visibility = View.GONE
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setTextColor(COLOR_GREEN_800)
            typeface = sansSemiBold ?: Typeface.DEFAULT
            setPadding(0, dp(8), 0, 0)
        }
        statusCard.addView(syncNote)
        root.addView(statusCard)

        // Remote Support Card (Consent-based screen share + optional Accessibility control)
        val remoteCard = createCard()
        val remoteHeader = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(6) }
        }
        remoteHeader.addView(TextView(this).apply {
            text = "REMOTE SUPPORT"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            letterSpacing = 0.08f
            setTextColor(COLOR_SLATE_500)
            typeface = sansBold ?: Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        })
        remoteStatusBadge = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = sansSemiBold ?: Typeface.DEFAULT_BOLD
            setPadding(dp(10), dp(4), dp(10), dp(4))
        }
        remoteHeader.addView(remoteStatusBadge)
        remoteCard.addView(remoteHeader)

        remoteCard.addView(TextView(this).apply {
            text = "Start a live screen-sharing session with PWX Global IT. You can stop sharing anytime from here or the notification bar."
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(COLOR_SLATE_600)
            typeface = sansRegular ?: Typeface.DEFAULT
            setLineSpacing(dp(2).toFloat(), 1.0f)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(12) }
        })

        remoteShareBtn = createButton("Start Screen Sharing", ButtonKind.PRIMARY).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(8) }
            setOnClickListener {
                if (PwxRemoteService.isSessionActive) {
                    PwxRemoteService.stop(this@MainActivity)
                } else {
                    val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                    @Suppress("DEPRECATION")
                    startActivityForResult(mpm.createScreenCaptureIntent(), REQ_MEDIA_PROJECTION)
                }
            }
        }
        remoteCard.addView(remoteShareBtn)

        accessibilityBtn = createButton("Enable Remote Touch Control", ButtonKind.SECONDARY).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }
        remoteCard.addView(accessibilityBtn)
        root.addView(remoteCard)

        // Subtle footer matching web app
        root.addView(TextView(this).apply {
            text = "PWX Global · Managed Endpoint"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setTextColor(COLOR_SLATE_500)
            typeface = monoMedium ?: Typeface.MONOSPACE
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, 0)
        })

        scroll.addView(root)
        setContentView(scroll)
        refreshStatus()
    }

    override fun onStart() {
        super.onStart()
        ContextCompat.registerReceiver(
            this,
            remoteStateReceiver,
            IntentFilter(PwxRemoteService.ACTION_STATE_CHANGED),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun onStop() {
        runCatching { unregisterReceiver(remoteStateReceiver) }
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_MEDIA_PROJECTION && resultCode == Activity.RESULT_OK && data != null) {
            PwxRemoteService.start(this, resultCode, data)
            refreshStatus()
        }
    }

    private fun refreshStatus() {
        ownerBadge?.apply {
            if (isDeviceOwner) {
                text = "Device Owner Active"
                setTextColor(COLOR_GREEN_800)
                background = roundedBg(COLOR_GREEN_100, dp(6).toFloat(), COLOR_GREEN_200, dp(1))
            } else {
                text = "Not Provisioned"
                setTextColor(COLOR_RED_800)
                background = roundedBg(COLOR_RED_50, dp(6).toFloat(), COLOR_RED_200, dp(1))
            }
        }
        versionValue?.text = "v${PwxPolicyEnforcer.currentVersionCode(this)}"
        otaValue?.text = PwxConfig.lastUpdateStatus(this).ifBlank { "Up to date" }
        auroraValue?.text = PwxConfig.lastPlayStatus(this).ifBlank { "No Aurora installs yet" }
        syncValue?.text = PwxConfig.lastSync(this)

        val active = PwxRemoteAccessibilityService.isAnySessionActive()
        val enforcedActive = PwxRemoteAccessibilityService.isEnforcedSessionActive
        val remoteMode = PwxConfig.remoteControlMode(this)
        remoteStatusBadge?.apply {
            if (active) {
                text = if (enforcedActive) "Managed Live" else "Sharing Live"
                setTextColor(COLOR_GREEN_800)
                background = roundedBg(COLOR_GREEN_100, dp(6).toFloat(), COLOR_GREEN_200, dp(1))
            } else if (remoteMode == "enforced") {
                text = "Enforced Mode"
                setTextColor(COLOR_GREEN_800)
                background = roundedBg(COLOR_GREEN_50, dp(6).toFloat(), COLOR_GREEN_200, dp(1))
            } else {
                text = "Idle"
                setTextColor(COLOR_SLATE_600)
                background = roundedBg(COLOR_SLATE_100, dp(6).toFloat(), COLOR_SLATE_200, dp(1))
            }
        }
        remoteShareBtn?.apply {
            if (enforcedActive) {
                text = "Managed Session Active"
                isEnabled = false
                styleButton(this, ButtonKind.SECONDARY_ACTIVE)
            } else if (PwxRemoteService.isSessionActive) {
                text = "Stop Screen Sharing"
                isEnabled = true
                styleButton(this, ButtonKind.DANGER)
            } else {
                text = "Start Screen Sharing"
                isEnabled = true
                styleButton(this, ButtonKind.PRIMARY)
            }
        }
        val accOn = PwxRemoteAccessibilityService.isEnabled()
        accessibilityBtn?.apply {
            text = if (accOn) "Remote Touch Control: Enabled" else "Enable Remote Touch Control"
            styleButton(this, if (accOn) ButtonKind.SECONDARY_ACTIVE else ButtonKind.SECONDARY)
        }
    }

    private fun createCard(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(16), dp(16), dp(16))
            background = roundedBg(Color.WHITE, dp(12).toFloat(), COLOR_SLATE_200, dp(1))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(14) }
        }
    }

    private fun addMetricRow(
        container: LinearLayout,
        label: String,
        mono: Boolean,
        showDivider: Boolean = true
    ): TextView {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(8), 0, dp(8))
        }
        row.addView(TextView(this).apply {
            text = label
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setTextColor(COLOR_SLATE_500)
            typeface = sansSemiBold ?: Typeface.DEFAULT
        })
        val valueView = TextView(this).apply {
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTextColor(COLOR_SLATE_900)
            typeface = if (mono) (monoMedium ?: Typeface.MONOSPACE) else (sansSemiBold ?: Typeface.DEFAULT)
            setPadding(0, dp(2), 0, 0)
        }
        row.addView(valueView)
        container.addView(row)
        if (showDivider) {
            container.addView(View(this).apply {
                setBackgroundColor(COLOR_SLATE_100)
                layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1))
            })
        }
        return valueView
    }

    private enum class ButtonKind { PRIMARY, SECONDARY, SECONDARY_ACTIVE, DANGER }

    private fun createButton(label: String, kind: ButtonKind): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = sansSemiBold ?: Typeface.DEFAULT_BOLD
            stateListAnimator = null
            elevation = 0f
            setPadding(dp(16), dp(12), dp(16), dp(12))
            minimumHeight = dp(44)
            styleButton(this, kind)
        }
    }

    private fun styleButton(btn: Button, kind: ButtonKind) {
        when (kind) {
            ButtonKind.PRIMARY -> {
                btn.setTextColor(Color.WHITE)
                btn.background = roundedBg(COLOR_GREEN_800, dp(8).toFloat(), COLOR_GREEN_900, dp(1))
            }
            ButtonKind.SECONDARY -> {
                btn.setTextColor(COLOR_SLATE_900)
                btn.background = roundedBg(Color.WHITE, dp(8).toFloat(), COLOR_SLATE_300, dp(1))
            }
            ButtonKind.SECONDARY_ACTIVE -> {
                btn.setTextColor(COLOR_GREEN_800)
                btn.background = roundedBg(COLOR_GREEN_50, dp(8).toFloat(), COLOR_GREEN_200, dp(1))
            }
            ButtonKind.DANGER -> {
                btn.setTextColor(COLOR_RED_800)
                btn.background = roundedBg(COLOR_RED_50, dp(8).toFloat(), COLOR_RED_200, dp(1))
            }
        }
    }

    private fun roundedBg(fill: Int, radiusPx: Float, strokeColor: Int, strokePx: Int): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = radiusPx
            setColor(fill)
            setStroke(strokePx, strokeColor)
        }
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    companion object {
        private const val REQ_MEDIA_PROJECTION = 9101
        private val COLOR_SLATE_50 = Color.parseColor("#F8FAFC")
        private val COLOR_SLATE_100 = Color.parseColor("#F1F5F9")
        private val COLOR_SLATE_200 = Color.parseColor("#E2E8F0")
        private val COLOR_SLATE_300 = Color.parseColor("#CBD5E1")
        private val COLOR_SLATE_500 = Color.parseColor("#64748B")
        private val COLOR_SLATE_600 = Color.parseColor("#475569")
        private val COLOR_SLATE_900 = Color.parseColor("#0F172A")
        private val COLOR_GREEN_50 = Color.parseColor("#F0FDF4")
        private val COLOR_GREEN_100 = Color.parseColor("#DCFCE7")
        private val COLOR_GREEN_200 = Color.parseColor("#BBF7D0")
        private val COLOR_GREEN_800 = Color.parseColor("#166534")
        private val COLOR_GREEN_900 = Color.parseColor("#14532D")
        private val COLOR_RED_50 = Color.parseColor("#FEF2F2")
        private val COLOR_RED_200 = Color.parseColor("#FECACA")
        private val COLOR_RED_800 = Color.parseColor("#991B1B")
    }
}
