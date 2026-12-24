package com.pwxglobal.mdmagent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class PwxBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val replaced = intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        if (replaced) {
            PwxConfig.setLastUpdateStatus(
                context,
                "Updated cleanly to v${PwxPolicyEnforcer.currentVersionCode(context)} (Device Owner preserved)"
            )
        }
        PwxSyncWorker.schedulePeriodic(context, replaceExisting = replaced)
        PwxSyncWorker.runNow(context)
    }
}
