package com.pwxglobal.mdmagent

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.os.Bundle
import android.os.PersistableBundle

class PolicyComplianceActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val extras = intent.getParcelableExtra<PersistableBundle>(
            DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE
        )
        if (extras != null) {
            PwxConfig.saveProvisioning(
                this,
                extras.getString("server_url"),
                extras.getString("checkin_token")
            )
        }
        val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        if (dpm.isDeviceOwnerApp(packageName)) {
            PwxSyncWorker.schedulePeriodic(this)
            PwxSyncWorker.runNow(this)
        }
        setResult(Activity.RESULT_OK)
        finish()
    }
}
