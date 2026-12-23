package com.pwxglobal.mdmagent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class PwxBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        PwxSyncWorker.schedulePeriodic(context)
        PwxSyncWorker.runNow(context)
    }
}
