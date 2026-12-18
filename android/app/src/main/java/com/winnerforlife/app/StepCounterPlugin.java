package com.winnerforlife.app;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The phone's own step counter: counts all day, also with the app closed, and hands the daily totals to the web app. */
@CapacitorPlugin(
    name = "StepCounter",
    permissions = { @Permission(alias = "activity", strings = { Manifest.permission.ACTIVITY_RECOGNITION }) }
)
public class StepCounterPlugin extends Plugin {
    private final ExecutorService reader = Executors.newSingleThreadExecutor();
    private StepWatcher watcher;
    private boolean resumed;

    /** Never reads the sensor: what the card shows before anything is allowed. */
    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(state());
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (StepSensor.permitted(getContext())) call.resolve(state());
        else requestPermissionForAlias("activity", call, "permissionResult");
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        startWatching();
        call.resolve(state());
    }

    /** Takes a reading now, makes sure the background job runs, and returns the steps per day. */
    @PluginMethod
    public void sync(PluginCall call) {
        String timezone = call.getString("timezone");
        if (timezone != null) StepSensor.setZone(getContext(), timezone);
        // Capacitor runs every plugin call on one thread; waiting for the sensor there would stall all of them.
        reader.execute(() -> {
            if (StepSensor.permitted(getContext())) { // snapshot() itself skips phones without a step counter
                StepSensor.snapshot(getContext());
                StepSnapshotWorker.schedule(getContext());
                if (StepSensor.isLive(getContext()) && StepSensor.available(getContext())) StepService.start(getContext());
            }
            startWatching();
            call.resolve(state());
        });
    }

    /** Gives the background job its endpoint and token. Resolves { ok: false } when the server is not ready for it. */
    @PluginMethod
    public void configureUpload(PluginCall call) {
        String endpoint = call.getString("endpoint");
        String token = call.getString("token");
        if (endpoint == null || token == null) { call.reject("endpoint and token are required"); return; }
        reader.execute(() -> {
            JSObject out = new JSObject();
            boolean ok = StepUploader.configure(getContext(), endpoint, token);
            if (ok) StepUploader.upload(getContext()); // do not wait 15 minutes for the first upload
            out.put("ok", ok);
            call.resolve(out);
        });
    }

    /** Turns the always-on counting service (and its notification) on or off. */
    @PluginMethod
    public void setLive(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        StepSensor.setLive(getContext(), on);
        if (!on) StepService.stop(getContext());
        else if (StepSensor.permitted(getContext()) && StepSensor.available(getContext())) StepService.start(getContext());
        call.resolve(state());
    }

    /** While the app is on screen every reading is pushed to the page, so the steps move as you walk. */
    @Override
    protected void handleOnResume() {
        resumed = true;
        startWatching();
    }

    @Override
    protected void handleOnPause() {
        resumed = false;
        if (watcher != null) watcher.stop();
    }

    private synchronized void startWatching() {
        if (!resumed) return;
        if (watcher == null) watcher = new StepWatcher(getContext(), () -> notifyListeners("steps", state()));
        watcher.start();
    }

    @PluginMethod
    public void clearUpload(PluginCall call) {
        StepUploader.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    private JSObject state() {
        JSObject days = new JSObject();
        for (Map.Entry<String, Long> day : StepSensor.days(getContext()).entrySet()) days.put(day.getKey(), day.getValue());
        JSObject out = new JSObject();
        out.put("available", StepSensor.available(getContext()));
        out.put("permission", permission());
        out.put("days", days);
        out.put("upload", StepUploader.configured(getContext()));
        out.put("live", StepSensor.isLive(getContext()));
        long[] reading = StepSensor.lastReading(getContext());
        out.put("counter", reading[0]);
        out.put("lastReadAt", reading[1]);
        return out;
    }

    private String permission() {
        if (StepSensor.permitted(getContext())) return "granted";
        return getPermissionState("activity") == PermissionState.DENIED ? "denied" : "prompt";
    }
}
