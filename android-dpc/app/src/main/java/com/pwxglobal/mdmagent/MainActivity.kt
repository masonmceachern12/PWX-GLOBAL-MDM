package com.pwxglobal.mdmagent

import android.app.admin.DevicePolicyManager
import android.content.Context
import android.graphics.BitmapFactory
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.io.File

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val isOwner = dpm.isDeviceOwnerApp(packageName)
        val orgName = PwxConfig.orgName(this).ifBlank { "PWX Global MDM Agent" }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 80, 48, 48)
        }

        val logoFile = File(filesDir, "agent_logo.img")
        if (logoFile.exists() && logoFile.length() > 0L) {
            val bitmap = runCatching { BitmapFactory.decodeFile(logoFile.absolutePath) }.getOrNull()
            if (bitmap != null) {
                val logoView = ImageView(this).apply {
                    setImageBitmap(bitmap)
                    scaleType = ImageView.ScaleType.FIT_CENTER
                    adjustViewBounds = true
                    layoutParams = LinearLayout.LayoutParams(220, 220).apply {
                        gravity = Gravity.START
                        bottomMargin = 24
                    }
                }
                root.addView(logoView)
            }
        }

        val title = TextView(this).apply {
            text = orgName
            textSize = 22f
        }
        val lastOta = PwxConfig.lastUpdateStatus(this@MainActivity).ifBlank { "No updates applied yet" }
        val status = TextView(this).apply {
            text = "Device Owner: ${if (isOwner) "Active" else "Not provisioned"}\n" +
                "Agent VersionCode: ${PwxPolicyEnforcer.currentVersionCode(this@MainActivity)}\n" +
                "Last Update Status: $lastOta\n" +
                "Server: cloud.pwxglobal.co.uk\n" +
                "Last Sync: ${PwxConfig.lastSync(this@MainActivity)}"
            setPadding(0, 24, 0, 32)
        }
        val syncBtn = Button(this).apply {
            text = "Sync Policy Now"
            setOnClickListener {
                PwxSyncWorker.runNow(this@MainActivity)
                status.text = "Sync triggered! Wait a moment and reopen to check status."
            }
        }
        root.addView(title)
        root.addView(status)
        root.addView(syncBtn)
        setContentView(root)
    }
}
