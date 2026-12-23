package com.pwxglobal.mdmagent

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.PersistableBundle

class PwxDeviceAdminReceiver : DeviceAdminReceiver() {
    override fun onProfileProvisioningComplete(context: Context, intent: Intent) {
        super.onProfileProvisioningComplete(context, intent)
        val extras = intent.getParcelableExtra<PersistableBundle>(
            DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE
        )
        if (extras != null) {
            PwxConfig.saveProvisioning(
                context,
                extras.getString("server_url"),
                extras.getString("checkin_token")
            )
        }
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = componentName(context)
        try {
            dpm.setProfileName(admin, "PWX Global Managed Device")
            dpm.setProfileEnabled(admin)
        } catch (_: Exception) {}
        PwxSyncWorker.schedulePeriodic(context)
        PwxSyncWorker.runNow(context)
    }

    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
        PwxSyncWorker.schedulePeriodic(context)
        PwxSyncWorker.runNow(context)
    }

    companion object {
        fun componentName(context: Context): ComponentName =
            ComponentName(context, PwxDeviceAdminReceiver::class.java)
    }
}
