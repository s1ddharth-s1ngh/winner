package com.winnerforlife.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public class StepLedgerTest {
    @Test public void firstReadingOnlySetsTheBaseline() {
        StepLedger ledger = new StepLedger();
        ledger.record(5000, 3, "2026-12-18");
        assertEquals(0, ledger.days.size());
    }

    @Test public void laterReadingsAddTheDifferenceToTheDayOfTheLastStep() {
        StepLedger ledger = new StepLedger();
        ledger.record(5000, 3, "2026-12-18");
        ledger.record(5400, 3, "2026-12-18");
        ledger.record(5650, 3, "2026-12-18");
        ledger.record(5700, 3, "2026-12-19");
        assertEquals(Long.valueOf(650), ledger.days.get("2026-12-18"));
        assertEquals(Long.valueOf(50), ledger.days.get("2026-12-19"));
    }

    @Test public void aRepeatedReadingAddsNothing() {
        StepLedger ledger = new StepLedger();
        ledger.record(100, 1, "2026-12-18");
        ledger.record(100, 1, "2026-12-18");
        assertNull(ledger.days.get("2026-12-18"));
    }

    @Test public void aRebootRestartsTheCounterEvenWhenItHasPassedTheOldValue() {
        StepLedger ledger = new StepLedger();
        ledger.record(1000, 3, "2026-12-18");
        ledger.record(1200, 4, "2026-12-18"); // boot 4: 1200 steps since the restart, all new
        assertEquals(Long.valueOf(1200), ledger.days.get("2026-12-18"));
    }

    @Test public void aLowerTotalWithoutABootCounterIsARestart() {
        StepLedger ledger = new StepLedger();
        ledger.record(1000, -1, "2026-12-18");
        ledger.record(300, -1, "2026-12-18");
        assertEquals(Long.valueOf(300), ledger.days.get("2026-12-18"));
    }

    @Test public void oldDaysAreDropped() {
        StepLedger ledger = new StepLedger();
        ledger.days.put("2026-01-01", 10L);
        ledger.days.put("2026-12-01", 20L);
        ledger.record(10, 1, "2026-12-18");
        assertFalse(ledger.days.containsKey("2026-01-01"));
        assertEquals(Long.valueOf(20), ledger.days.get("2026-12-01"));
    }

    @Test public void serializeAndParseRoundTrip() {
        StepLedger ledger = new StepLedger();
        ledger.record(100, 2, "2026-12-17");
        ledger.record(900, 2, "2026-12-17");
        ledger.record(950, 2, "2026-12-18");
        StepLedger again = StepLedger.parse(ledger.serialize());
        assertEquals(950, again.lastTotal);
        assertEquals(2, again.lastBoot);
        assertEquals(ledger.days, again.days);
    }

    @Test public void unreadableStateStartsOver() {
        assertEquals(-1, StepLedger.parse("garbage").lastTotal);
        assertEquals(-1, StepLedger.parse(null).lastTotal);
        assertEquals(-1, StepLedger.parse("1|2|2026-12-18:abc").lastTotal);
    }
}
