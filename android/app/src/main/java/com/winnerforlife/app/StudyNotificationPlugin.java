package com.winnerforlife.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Android renders the chronometer itself, even when the WebView is suspended. */
@CapacitorPlugin(name = "StudyNotification")
public class StudyNotificationPlugin extends Plugin {
    private static final int ID = 74103;
    private static final String CHANNEL = "study-clock";

    @PluginMethod
    public void show(PluginCall call) {
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) { call.resolve(); return; }
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Study clock", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Your quiet companion while you study");
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
        boolean paused = Boolean.TRUE.equals(call.getBoolean("paused", false));
        boolean countdown = Boolean.TRUE.equals(call.getBoolean("countdown", false));
        Intent open = new Intent(getContext(), MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(getContext(), ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = new Notification.Builder(getContext(), CHANNEL)
            .setSmallIcon(R.drawable.ic_study_star)
            .setContentTitle(paused ? "Your little star is resting" : "You’re studying. Your star is growing.")
            .setContentText(call.getString("body", "One quiet moment at a time."))
            .setStyle(new Notification.BigTextStyle().bigText(call.getString("body", "")))
            .setContentIntent(tap)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setOnlyAlertOnce(true)
            .setOngoing(!paused)
            .setShowWhen(!paused)
            .setWhen(call.getLong("when", System.currentTimeMillis()))
            .setUsesChronometer(!paused)
            .setChronometerCountDown(countdown)
            .setVisibility(Notification.VISIBILITY_PRIVATE);
        long timeout = call.getLong("timeout", 0L);
        if (timeout > 0) builder.setTimeoutAfter(timeout);
        try { manager.notify(ID, builder.build()); call.resolve(); }
        catch (SecurityException exception) { call.reject("Notifications are disabled", exception); }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        getContext().getSystemService(NotificationManager.class).cancel(ID);
        call.resolve();
    }
}
