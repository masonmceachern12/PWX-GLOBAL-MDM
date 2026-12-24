package com.pwxglobal.mdmagent

import android.app.admin.DevicePolicyManager
import android.content.Context
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val isOwner = dpm.isDeviceOwnerApp(packageName)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 80, 48, 48)
        }
        val title = TextView(this).apply {
            text = "PWX Global MDM Agent"
            textSize = 22f
        }
        val lastOta = PwxConfig.lastUpdateStatus(this@MainActivity).ifBlank { "No updates applied yet" }
        val status = TextView(this).apply {
            text = "Device Owner: ${if (isOwner) "Active" else "Not provisioned"}\n" +
                "Agent VersionCode: ${PwxPolicyEnforcer.currentVersionCode(this@MainActivity)}\n" +
                "Last Update Status: $lastOta\n" +
                "Server: ${PwxConfig.serverUrl(this@MainActivity)}\n" +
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
