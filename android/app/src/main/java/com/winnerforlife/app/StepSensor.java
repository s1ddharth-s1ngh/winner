package com.winnerforlife.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.provider.Settings;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Reads the phone's own step counter and keeps steps per day. Used by the plugin and by the background worker. */
final class StepSensor {
    private static final String PREFS = "wfl_steps";
    private static final String LEDGER = "ledger";
    private static final String ZONE = "timezone";
    private static final String LIVE = "live";
    private static final String COUNTER = "counter";
    private static final String READ_AT = "readAt";
    private static final Object LOCK = new Object();

    private StepSensor() {}

    static boolean available(Context context) {
        SensorManager sensors = context.getSystemService(SensorManager.class);
        return sensors != null && sensors.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null;
    }

    /** ACTIVITY_RECOGNITION is only a runtime permission from Android 10. */
    static boolean permitted(Context context) {
        return Build.VERSION.SDK_INT < 29
            || context.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Whether the always-on counting service is wanted (on unless the user turned it off). */
    static boolean isLive(Context context) {
        return prefs(context).getBoolean(LIVE, true);
    }

    static void setLive(Context context, boolean on) {
        prefs(context).edit().putBoolean(LIVE, on).apply();
    }

    static void setZone(Context context, String zone) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(ZONE, zone).apply();
    }

    static Map<String, Long> days(Context context) {
        synchronized (LOCK) {
            return StepLedger.parse(prefs(context).getString(LEDGER, null)).days;
        }
    }

    /** Last raw counter value (steps since boot) and when it was read, or {-1, 0} before the first reading. */
    static long[] lastReading(Context context) {
        SharedPreferences prefs = prefs(context);
        return new long[] { prefs.getLong(COUNTER, -1), prefs.getLong(READ_AT, 0) };
    }

    /** Takes one reading of the step counter and adds the new steps to the right day. Returns false when it could not read. */
    static boolean snapshot(Context context) {
        if (!available(context) || !permitted(context)) return false;
        SensorManager sensors = context.getSystemService(SensorManager.class);
        Sensor counter = sensors.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        CountDownLatch got = new CountDownLatch(1);
        HandlerThread thread = new HandlerThread("wfl-steps");
        thread.start();
        SensorEventListener listener = new SensorEventListener() {
            @Override public void onSensorChanged(SensorEvent event) {
                record(context, (long) event.values[0], event.timestamp);
                got.countDown();
            }
            @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
        };
        try {
            // An on-change sensor hands over its latest value right after registering.
            if (!sensors.registerListener(listener, counter, SensorManager.SENSOR_DELAY_NORMAL, new Handler(thread.getLooper()))) return false;
            return got.await(5, TimeUnit.SECONDS);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        } finally {
            sensors.unregisterListener(listener);
            thread.quitSafely();
        }
    }

    static void record(Context context, long total, long eventNanos) {
        long now = System.currentTimeMillis();
        // The event carries the time of the last step; a clock we cannot trust falls back to now.
        long ageMs = (SystemClock.elapsedRealtimeNanos() - eventNanos) / 1_000_000L;
        long stepMs = ageMs < 0 || ageMs > SystemClock.elapsedRealtime() ? now : now - ageMs;
        String day = Instant.ofEpochMilli(stepMs).atZone(zone(context)).toLocalDate().toString();
        long boot = Settings.Global.getInt(context.getContentResolver(), Settings.Global.BOOT_COUNT, -1);
        synchronized (LOCK) {
            SharedPreferences prefs = prefs(context);
            StepLedger ledger = StepLedger.parse(prefs.getString(LEDGER, null));
            ledger.record(total, boot, day);
            // The raw counter and the time of the reading let the app show that the sensor really answers.
            prefs.edit().putString(LEDGER, ledger.serialize()).putLong(COUNTER, total).putLong(READ_AT, now).apply();
        }
    }

    static ZoneId zone(Context context) {
        try {
            String id = prefs(context).getString(ZONE, null);
            if (id != null) return ZoneId.of(id);
        } catch (RuntimeException unknownZone) { /* fall through to the phone's zone */ }
        return ZoneId.systemDefault();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
