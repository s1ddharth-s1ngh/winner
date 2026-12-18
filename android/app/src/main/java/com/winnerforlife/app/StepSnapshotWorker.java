package com.winnerforlife.app;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.util.concurrent.TimeUnit;

/**
 * Reads the step counter every ~15 minutes while the app is closed and sends new totals to the server. The counter itself is cumulative, so a late
 * run only delays when the steps show up. shortcut: a run that spans midnight credits the whole gap to the day of the last step.
 */
public class StepSnapshotWorker extends Worker {
    private static final String NAME = "wfl-step-snapshot";

    public StepSnapshotWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull @Override public Result doWork() {
        StepSensor.snapshot(getApplicationContext());
        StepUploader.upload(getApplicationContext());
        return Result.success();
    }

    static void schedule(Context context) {
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(StepSnapshotWorker.class, 15, TimeUnit.MINUTES).build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request);
    }
}
