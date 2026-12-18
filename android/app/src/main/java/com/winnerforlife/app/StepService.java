package com.winnerforlife.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.time.LocalDate;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Counts steps all day: a listener on the step counter lives in this foreground service, so readings are booked as they
 * happen and new totals reach the server within seconds instead of waiting for the 15-minute job.
 * Android shows the notification for as long as it runs. shortcut: the step counter is not a wake-up sensor, so with the
 * screen off readings arrive in batches whenever the phone wakes; the totals stay exact, only the delivery is delayed.
 */
public class StepService extends Service implements StepWatcher.Callback {
    private static final int ID = 74104;
    private static final String CHANNEL = "step-counter";
    private static final long UPLOAD_DELAY_MS = 15_000;
    private static final long NOTIFY_EVERY_MS = 15_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private StepWatcher watcher;
    private boolean uploadPending;
    private long lastNotify;

    /** Safe to call often. Needs the app in the foreground or a boot/update broadcast. */
    static void start(Context context) {
        ContextCompat.startForegroundService(context, new Intent(context, StepService.class));
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, StepService.class));
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            ServiceCompat.startForeground(this, ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH);
        } catch (RuntimeException notAllowed) { // started from the background, or the permission was taken away
            stopSelf();
            return START_NOT_STICKY;
        }
        if (watcher == null) watcher = new StepWatcher(this, this);
        if (!watcher.start()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override public void onSteps() {
        main.post(() -> {
            long now = System.currentTimeMillis();
            if (now - lastNotify >= NOTIFY_EVERY_MS) {
                lastNotify = now;
                getSystemService(NotificationManager.class).notify(ID, notification());
            }
            if (uploadPending) return;
            uploadPending = true; // one upload per window, so a long walk is not one request per step
            main.postDelayed(() -> {
                uploadPending = false;
                network.execute(() -> StepUploader.upload(this));
            }, UPLOAD_DELAY_MS);
        });
    }

    @Override public void onDestroy() {
        if (watcher != null) watcher.stop();
        main.removeCallbacksAndMessages(null);
        network.shutdown();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    private Notification notification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Step counter", NotificationManager.IMPORTANCE_LOW));
        Long counted = StepSensor.days(this).get(LocalDate.now(StepSensor.zone(this)).toString());
        long today = counted == null ? 0 : counted;
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_study_star)
            .setContentTitle("Counting your steps")
            .setContentText(today > 0 ? String.format(java.util.Locale.getDefault(), "%,d steps counted by this phone", today) : "Walk a little and they show up here")
            .setContentIntent(PendingIntent.getActivity(this, ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .setCategory(Notification.CATEGORY_SERVICE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();
    }
}
