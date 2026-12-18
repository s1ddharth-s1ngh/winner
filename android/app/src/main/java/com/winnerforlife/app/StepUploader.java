package com.winnerforlife.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Map;
import java.util.TreeMap;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Sends the steps counted while the app is closed to the same `ingest-health` endpoint as the iPhone Shortcut,
 * with a personal token the app created for this phone. The server only raises a day's count for this source.
 */
final class StepUploader {
    private static final String PREFS = "wfl_upload";
    private static final int DAYS = 3;
    private static final Object LOCK = new Object();

    private StepUploader() {}

    static boolean configured(Context context) {
        return prefs(context).getString("token", null) != null;
    }

    /** Stores the endpoint and token only when the server answers and knows the `source` field (version 2). */
    static boolean configure(Context context, String endpoint, String token) {
        try {
            if (!allowed(context, endpoint)) return false;
            HttpURLConnection get = open(endpoint, token, "GET");
            if (get.getResponseCode() != 200) return false;
            if (new JSONObject(read(get.getInputStream())).optInt("version", 1) < 2) return false;
            synchronized (LOCK) {
                prefs(context).edit().putString("endpoint", endpoint).putString("token", token).remove("uploaded").apply();
            }
            return true;
        } catch (IOException | JSONException offline) {
            return false;
        }
    }

    static void clear(Context context) {
        synchronized (LOCK) {
            prefs(context).edit().clear().apply();
        }
    }

    /** Uploads the last few days that changed since the last upload. Safe to call offline: it just tries again next time. */
    static void upload(Context context) {
        SharedPreferences prefs = prefs(context);
        String endpoint = prefs.getString("endpoint", null);
        String token = prefs.getString("token", null);
        if (endpoint == null || token == null) return;
        String oldest = LocalDate.now(StepSensor.zone(context)).minusDays(DAYS - 1).toString();
        Map<String, Long> done = parse(prefs.getString("uploaded", ""));
        for (Map.Entry<String, Long> day : StepSensor.days(context).entrySet()) {
            if (day.getKey().compareTo(oldest) < 0 || day.getValue().equals(done.get(day.getKey()))) continue;
            int code = post(endpoint, token, day.getKey(), day.getValue());
            if (code == 401) { clear(context); return; } // token revoked in the app: stop for good
            if (code == -1 || code >= 500) break; // offline or server trouble: try again next run
            done.put(day.getKey(), day.getValue()); // 200, or a refusal that retrying will not change
        }
        done.keySet().removeIf(d -> d.compareTo(oldest) < 0);
        synchronized (LOCK) {
            if (prefs.getString("token", null) != null) prefs.edit().putString("uploaded", serialize(done)).apply();
        }
    }

    private static int post(String endpoint, String token, String date, long steps) {
        try {
            HttpURLConnection connection = open(endpoint, token, "POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            byte[] body = ("{\"source\":\"health_connect\",\"date\":\"" + date + "\",\"steps\":" + steps + "}").getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = connection.getOutputStream()) { out.write(body); }
            int code = connection.getResponseCode();
            connection.disconnect();
            return code;
        } catch (IOException offline) {
            return -1;
        }
    }

    private static HttpURLConnection open(String endpoint, String token, String method) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint).openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(10_000);
        connection.setReadTimeout(15_000);
        connection.setRequestProperty("Authorization", "Bearer " + token);
        return connection;
    }

    /** https only; plain http is allowed for a debug build so it can be tried against a local test server. */
    private static boolean allowed(Context context, String endpoint) {
        boolean debug = (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        return endpoint != null && (endpoint.startsWith("https://") || (debug && endpoint.startsWith("http://")));
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[2048];
        for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        return out.toString("UTF-8");
    }

    static Map<String, Long> parse(String text) {
        Map<String, Long> out = new TreeMap<>();
        for (String item : text.split(",")) {
            String[] pair = item.split(":");
            try { if (pair.length == 2) out.put(pair[0], Long.parseLong(pair[1])); }
            catch (NumberFormatException broken) { /* drop an unreadable item */ }
        }
        return out;
    }

    static String serialize(Map<String, Long> days) {
        StringBuilder out = new StringBuilder();
        for (Map.Entry<String, Long> e : days.entrySet()) out.append(e.getKey()).append(':').append(e.getValue()).append(',');
        return out.toString();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
