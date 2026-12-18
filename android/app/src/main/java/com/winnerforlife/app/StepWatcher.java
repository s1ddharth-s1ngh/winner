package com.winnerforlife.app;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.HandlerThread;

/** Keeps a listener on the step counter and books every reading in the ledger as it arrives (no waiting, no polling). */
final class StepWatcher implements SensorEventListener {
    interface Callback { void onSteps(); }

    private final Context context;
    private final Callback callback;
    private SensorManager sensors;
    private HandlerThread thread;

    StepWatcher(Context context, Callback callback) {
        this.context = context.getApplicationContext();
        this.callback = callback;
    }

    /** False when the phone has no step counter or the permission is missing. */
    synchronized boolean start() {
        if (thread != null) return true;
        if (!StepSensor.available(context) || !StepSensor.permitted(context)) return false;
        sensors = context.getSystemService(SensorManager.class);
        HandlerThread t = new HandlerThread("wfl-steps-live");
        t.start();
        // Latency 0: hand over each reading as soon as the sensor has it.
        boolean ok = sensors.registerListener(this, sensors.getDefaultSensor(Sensor.TYPE_STEP_COUNTER), SensorManager.SENSOR_DELAY_NORMAL, 0, new Handler(t.getLooper()));
        if (!ok) { t.quitSafely(); return false; }
        thread = t;
        return true;
    }

    synchronized void stop() {
        if (thread == null) return;
        sensors.unregisterListener(this);
        thread.quitSafely();
        thread = null;
    }

    @Override public void onSensorChanged(SensorEvent event) {
        StepSensor.record(context, (long) event.values[0], event.timestamp);
        callback.onSteps();
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
}
