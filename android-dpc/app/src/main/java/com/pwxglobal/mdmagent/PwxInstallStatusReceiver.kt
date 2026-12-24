package com.pwxglobal.mdmagent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller

/**
 * Receives real PackageInstaller commit results for silent OTA self-updates and app installs.
 * Records exact Android error reasons (e.g. signature mismatch, downgrade, low storage) so
 * admins see why an update succeeded or failed without needing ADB.
 */
class PwxInstallStatusReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val pkg = intent.getStringExtra(PackageInstaller.EXTRA_PACKAGE_NAME)
            ?: intent.getStringExtra("pwx_target_package")
            ?: context.packageName
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty().trim()
        val isSelfUpdate = pkg == context.packageName

        val summary = when (status) {
            PackageInstaller.STATUS_SUCCESS -> "Installed OK ($pkg)"
            PackageInstaller.STATUS_PENDING_USER_ACTION -> "Pending user confirmation ($pkg)"
            PackageInstaller.STATUS_FAILURE_ABORTED -> "Aborted ($pkg): ${message.ifBlank { "cancelled" }}"
            PackageInstaller.STATUS_FAILURE_BLOCKED -> "Blocked ($pkg): ${message.ifBlank { "policy/Play Protect" }}"
            PackageInstaller.STATUS_FAILURE_CONFLICT -> "Signature/key conflict ($pkg): ${message.ifBlank { "must use same keystore" }}"
            PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "Incompatible APK ($pkg): ${message.ifBlank { "ABI/SDK mismatch" }}"
            PackageInstaller.STATUS_FAILURE_INVALID -> "Invalid/corrupt APK ($pkg): ${message.ifBlank { "bad package" }}"
            PackageInstaller.STATUS_FAILURE_STORAGE -> "Low storage ($pkg): ${message.ifBlank { "free space required" }}"
            else -> "Failed ($pkg, code=$status): ${message.ifBlank { "unknown error" }}"
        }

        if (isSelfUpdate) {
            PwxConfig.setLastUpdateStatus(context, summary)
            if (status == PackageInstaller.STATUS_SUCCESS) {
                PwxConfig.setLastUpdateAttempt(context, PwxPolicyEnforcer.currentVersionCode(context), 0L)
            }
        } else {
            PwxConfig.setLastPlayStatus(context, summary)
        }
    }
}
