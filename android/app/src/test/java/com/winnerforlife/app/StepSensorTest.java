package com.winnerforlife.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.Manifest;
import android.app.Application;
import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorManager;
import android.os.SystemClock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowSensor;
import org.robolectric.shadows.ShadowSensorManager;

/** Runs StepSensor against Android's SensorManager with a simulated step counter (no real sensor in the emulator). */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class StepSensorTest {
    private Application app;
    private ShadowSensorManager sensors;

    @Before public void setUp() {
        app = RuntimeEnvironment.getApplication();
        sensors = Shadows.shadowOf((SensorManager) app.getSystemService(Context.SENSOR_SERVICE));
        StepSensor.setZone(app, "Europe/Rome");
        app.getSharedPreferences("wfl_steps", Context.MODE_PRIVATE).edit().clear().commit();
    }

    private void addCounter() {
        sensors.addSensor(ShadowSensor.newInstance(Sensor.TYPE_STEP_COUNTER));
    }

    /** Answers the next registration with a counter reading, like the sensor does right after registerListener. */
    private boolean snapshotReading(long total) throws InterruptedException {
        Thread sender = new Thread(() -> {
            try { Thread.sleep(300); } catch (InterruptedException ignored) { return; }
            SensorEvent event = sensors.createSensorEvent(1);
            event.sensor = app.getSystemService(SensorManager.class).getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
            event.values[0] = total;
            event.timestamp = SystemClock.elapsedRealtimeNanos();
            sensors.sendSensorEventToListeners(event);
        });
        sender.start();
        boolean got = StepSensor.snapshot(app);
        sender.join();
        return got;
    }

    @Test public void aPhoneWithoutAStepCounterIsReportedAndSkipped() {
        assertFalse(StepSensor.available(app));
        assertFalse(StepSensor.snapshot(app));
    }

    @Test public void nothingIsReadWithoutThePermission() {
        addCounter();
        assertTrue(StepSensor.available(app));
        Shadows.shadowOf(app).denyPermissions(Manifest.permission.ACTIVITY_RECOGNITION);
        assertFalse(StepSensor.permitted(app));
        assertFalse(StepSensor.snapshot(app));
    }

    @Test public void readingsBecomeStepsForToday() throws InterruptedException {
        addCounter();
        Shadows.shadowOf(app).grantPermissions(Manifest.permission.ACTIVITY_RECOGNITION);
        assertTrue(snapshotReading(10_000)); // first reading: baseline only
        assertTrue(snapshotReading(10_450));
        assertTrue(snapshotReading(10_450 + 1_200));
        String today = LocalDate.now(ZoneId.of("Europe/Rome")).toString();
        Map<String, Long> days = StepSensor.days(app);
        assertEquals(Long.valueOf(1_650), days.get(today));
        assertEquals(1, days.size());
        long[] reading = StepSensor.lastReading(app);
        assertEquals(11_650, reading[0]);
        assertTrue(reading[1] > 0);
    }

    private void send(long total) {
        SensorEvent event = sensors.createSensorEvent(1);
        event.sensor = app.getSystemService(SensorManager.class).getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        event.values[0] = total;
        event.timestamp = SystemClock.elapsedRealtimeNanos();
        sensors.sendSensorEventToListeners(event);
    }

    @Test public void theLiveWatcherBooksEveryReadingAsItArrives() throws InterruptedException {
        addCounter();
        Shadows.shadowOf(app).grantPermissions(Manifest.permission.ACTIVITY_RECOGNITION);
        AtomicInteger readings = new AtomicInteger();
        StepWatcher watcher = new StepWatcher(app, readings::incrementAndGet);
        assertTrue(watcher.start());
        send(500);
        send(530);
        send(545);
        for (int i = 0; i < 40 && readings.get() < 3; i++) Thread.sleep(50);
        watcher.stop();
        assertEquals(3, readings.get());
        assertEquals(Long.valueOf(45), StepSensor.days(app).get(LocalDate.now(ZoneId.of("Europe/Rome")).toString()));
        send(600); // after stop() nobody is listening any more
        Thread.sleep(200);
        assertEquals(3, readings.get());
    }

    @Test public void theLiveWatcherDoesNotStartWithoutPermissionOrSensor() {
        StepWatcher watcher = new StepWatcher(app, () -> {});
        assertFalse(watcher.start()); // no sensor
        addCounter();
        Shadows.shadowOf(app).denyPermissions(Manifest.permission.ACTIVITY_RECOGNITION);
        assertFalse(watcher.start()); // no permission
    }

    @Test public void liveCountingIsOnUntilSwitchedOff() {
        assertTrue(StepSensor.isLive(app));
        StepSensor.setLive(app, false);
        assertFalse(StepSensor.isLive(app));
    }

    @Test public void aSilentSensorTimesOutInsteadOfHanging() {
        addCounter();
        Shadows.shadowOf(app).grantPermissions(Manifest.permission.ACTIVITY_RECOGNITION);
        long start = System.currentTimeMillis();
        assertFalse(StepSensor.snapshot(app)); // no event is ever sent
        assertTrue(System.currentTimeMillis() - start < 8_000);
        assertEquals(0, StepSensor.lastReading(app)[1]);
    }
}
