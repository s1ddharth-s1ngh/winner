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
            }
            call.resolve(state());
        });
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
        return out;
    }

    private String permission() {
        if (StepSensor.permitted(getContext())) return "granted";
        return getPermissionState("activity") == PermissionState.DENIED ? "denied" : "prompt";
    }
}
