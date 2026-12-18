package com.winnerforlife.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Brings the step counting service back after a restart of the phone or an update of the app. */
public class StepBootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!StepSensor.permitted(context) || !StepSensor.isLive(context) || !StepSensor.available(context)) return;
        try { StepService.start(context); }
        catch (RuntimeException notAllowed) { /* the 15-minute job and the next app opening still count */ }
    }
}
