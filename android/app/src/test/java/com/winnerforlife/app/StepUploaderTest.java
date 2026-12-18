package com.winnerforlife.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import java.io.IOException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** StepUploader against a real HTTP server running in the test. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class StepUploaderTest {
    private Application app;
    private MockWebServer server;
    private String endpoint;
    private final List<String> posts = new CopyOnWriteArrayList<>();
    private volatile int getVersion = 2;
    private volatile int postStatus = 200;
    private volatile String lastAuth = "";

    @Before public void setUp() throws IOException {
        app = RuntimeEnvironment.getApplication();
        app.getApplicationInfo().flags |= ApplicationInfo.FLAG_DEBUGGABLE; // plain http to the local server
        StepSensor.setZone(app, "Europe/Rome");
        server = new MockWebServer();
        server.setDispatcher(new Dispatcher() {
            @Override public MockResponse dispatch(RecordedRequest request) {
                lastAuth = request.getHeader("Authorization");
                if (request.getMethod().equals("GET")) return new MockResponse().setBody(getVersion >= 2 ? "{\"ok\":true,\"version\":2}" : "{\"ok\":true}");
                posts.add(request.getBody().readUtf8());
                return new MockResponse().setResponseCode(postStatus).setBody("{}");
            }
        });
        server.start();
        endpoint = server.url("/functions/v1/ingest-health").toString();
        app.getSharedPreferences("wfl_upload", Context.MODE_PRIVATE).edit().clear().commit();
    }

    @After public void tearDown() throws IOException { server.shutdown(); }

    private String day(int daysAgo) { return LocalDate.now(ZoneId.of("Europe/Rome")).minusDays(daysAgo).toString(); }

    private void ledger(String... entries) {
        StepLedger ledger = new StepLedger();
        ledger.lastTotal = 1;
        ledger.lastBoot = 1;
        for (int i = 0; i < entries.length; i += 2) ledger.days.put(entries[i], Long.parseLong(entries[i + 1]));
        app.getSharedPreferences("wfl_steps", Context.MODE_PRIVATE).edit().putString("ledger", ledger.serialize()).commit();
    }

    private String post(String date, long steps) { return "{\"source\":\"health_connect\",\"date\":\"" + date + "\",\"steps\":" + steps + "}"; }

    @Test public void anOldServerIsNotUsed() {
        getVersion = 1;
        assertFalse(StepUploader.configure(app, endpoint, "wfl_a"));
        assertFalse(StepUploader.configured(app));
    }

    @Test public void aServerWithVersion2IsStoredAndGetsTheToken() {
        assertTrue(StepUploader.configure(app, endpoint, "wfl_a"));
        assertTrue(StepUploader.configured(app));
        assertEquals("Bearer wfl_a", lastAuth);
    }

    @Test public void plainHttpIsRefusedOutsideDebugBuilds() {
        app.getApplicationInfo().flags &= ~ApplicationInfo.FLAG_DEBUGGABLE;
        assertFalse(StepUploader.configure(app, endpoint, "wfl_a"));
    }

    @Test public void onlyNewOrChangedDaysAreSentAndOnlyTheLastThree() {
        ledger(day(5), "999", day(1), "8000", day(0), "1500");
        StepUploader.configure(app, endpoint, "wfl_a");
        StepUploader.upload(app);
        assertEquals(List.of(post(day(1), 8000), post(day(0), 1500)), new ArrayList<>(posts));
        StepUploader.upload(app);
        assertEquals(2, posts.size());
        ledger(day(5), "999", day(1), "8000", day(0), "2100");
        StepUploader.upload(app);
        assertEquals(post(day(0), 2100), posts.get(2));
        assertEquals(3, posts.size());
    }

    @Test public void aRevokedTokenStopsTheUploads() {
        ledger(day(0), "1500");
        StepUploader.configure(app, endpoint, "wfl_a");
        postStatus = 401;
        StepUploader.upload(app);
        assertFalse(StepUploader.configured(app));
        postStatus = 200;
        StepUploader.upload(app);
        assertEquals(1, posts.size());
    }

    @Test public void aServerErrorIsRetriedNextTime() {
        ledger(day(0), "1500");
        StepUploader.configure(app, endpoint, "wfl_a");
        postStatus = 503;
        StepUploader.upload(app);
        assertTrue(StepUploader.configured(app));
        postStatus = 200;
        StepUploader.upload(app);
        assertEquals(2, posts.size());
        StepUploader.upload(app);
        assertEquals(2, posts.size());
    }

    @Test public void aRefusalIsNotRetriedForTheSameValue() {
        ledger(day(0), "1500");
        StepUploader.configure(app, endpoint, "wfl_a");
        postStatus = 422;
        StepUploader.upload(app);
        StepUploader.upload(app);
        assertEquals(1, posts.size());
    }

    @Test public void offlineDoesNotCrashAndKeepsTheToken() throws IOException {
        ledger(day(0), "1500");
        StepUploader.configure(app, endpoint, "wfl_a");
        server.shutdown();
        StepUploader.upload(app);
        assertTrue(StepUploader.configured(app));
    }
}
