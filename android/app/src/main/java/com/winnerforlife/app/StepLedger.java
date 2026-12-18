package com.winnerforlife.app;

import java.time.LocalDate;
import java.util.Map;
import java.util.TreeMap;

/**
 * Turns readings of the phone's cumulative step counter (steps since the last boot) into steps per day.
 * Plain Java so it can be unit tested without a phone.
 */
final class StepLedger {
    private static final int KEEP_DAYS = 60;

    long lastTotal = -1;
    long lastBoot = -1;
    final Map<String, Long> days = new TreeMap<>();

    /**
     * @param total cumulative count from the sensor
     * @param boot  boot counter of the phone, -1 when unknown
     * @param day   local date (yyyy-MM-dd) of the last step in this reading
     */
    void record(long total, long boot, String day) {
        long delta;
        // shortcut: the first reading only sets the baseline, so steps taken before the permission was given are not counted (Health Connect covers them).
        if (lastTotal < 0) delta = 0;
        // After a reboot the counter restarts at 0; the steps between the last reading and the shutdown are lost.
        else if (boot != lastBoot || total < lastTotal) delta = total;
        else delta = total - lastTotal;
        lastTotal = total;
        lastBoot = boot;
        if (delta > 0) days.merge(day, delta, Long::sum);
        String oldest = LocalDate.parse(day).minusDays(KEEP_DAYS).toString();
        days.keySet().removeIf(d -> d.compareTo(oldest) < 0);
    }

    /** "total|boot|2026-12-18:1234,2026-12-17:5000" */
    String serialize() {
        StringBuilder out = new StringBuilder().append(lastTotal).append('|').append(lastBoot).append('|');
        for (Map.Entry<String, Long> e : days.entrySet()) out.append(e.getKey()).append(':').append(e.getValue()).append(',');
        return out.toString();
    }

    static StepLedger parse(String text) {
        StepLedger ledger = new StepLedger();
        if (text == null) return ledger;
        try {
            String[] parts = text.split("\\|", -1);
            ledger.lastTotal = Long.parseLong(parts[0]);
            ledger.lastBoot = Long.parseLong(parts[1]);
            for (String item : parts[2].split(",")) {
                if (item.isEmpty()) continue;
                String[] pair = item.split(":");
                ledger.days.put(pair[0], Long.parseLong(pair[1]));
            }
        } catch (RuntimeException broken) {
            return new StepLedger(); // unreadable state: start over rather than crash the worker
        }
        return ledger;
    }
}
