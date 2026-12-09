// M12 live day: body battery, time windows, now-chips, streaks, sticky note, live HR
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bodyBatteryNow, dayWindow, nowActions, liveHr, streaks, stickyNoteLine, LIVEDAY, shiftKey,
} from "../src/engine.js";

const WAKE = 405; // 06:45
const COFFEE = 852; // 14:12
const DINNER = 1170; // 19:30
const BED = 1350; // 22:30

test("battery: full at wake, end value at bedtime, drains through the day", () => {
  const at = (nowMin) => bodyBatteryNow({ score: 89, wakeMin: WAKE, bedMin: BED, nowMin });
  assert.equal(at(WAKE).pct, 89);
  assert.equal(at(BED).pct, LIVEDAY.batteryEnd);
  const morning = at(9 * 60).pct, midday = at(13 * 60).pct, evening = at(20 * 60).pct;
  assert.ok(morning > midday && midday > evening, `drains: ${morning} > ${midday} > ${evening}`);
  assert.ok(midday < 89 * 0.85, "post-lunch dip is real");
});

test("battery: charging well past bedtime and before wake, end value just past bedtime", () => {
  const at = (nowMin) => bodyBatteryNow({ score: 89, wakeMin: WAKE, bedMin: BED, nowMin });
  assert.equal(at(3 * 60).charging, true);
  assert.equal(at(5 * 60).charging, true);
  assert.equal(at(23 * 60).pct, LIVEDAY.batteryEnd);
  assert.equal(at(23 * 60).charging, false);
  assert.equal(bodyBatteryNow({ score: null, wakeMin: WAKE, bedMin: BED, nowMin: 600 }), null);
  // A bedtime after midnight still drains to the end value at that bedtime
  assert.equal(bodyBatteryNow({ score: 80, wakeMin: WAKE, bedMin: 30, nowMin: 30 }).pct, LIVEDAY.batteryEnd);
});

test("window: boundaries follow the directive times, countdown to the next milestone", () => {
  const at = (nowMin) => dayWindow({ nowMin, wakeMin: WAKE, coffeeMin: COFFEE, dinnerMin: DINNER, bedMin: BED });
  assert.equal(at(10 * 60).id, "coffee");
  assert.equal(at(10 * 60).next.id, "coffee");
  assert.equal(at(10 * 60).next.inMin, COFFEE - 600);
  assert.equal(at(COFFEE).id, "train");
  assert.equal(at(16 * 60).next.id, "dinner");
  assert.equal(at(DINNER).id, "relax");
  assert.equal(at(21 * 60).next.id, "bed");
  assert.equal(at(21 * 60).next.inMin, 90);
  assert.equal(at(BED).id, "night");
  assert.equal(at(4 * 60).id, "sleeping");
  assert.equal(at(4 * 60).next.id, "wake");
  // Bedtime after midnight: 23:50 is relax, 00:10 is still relax, 00:30 is night
  const late = (nowMin) => dayWindow({ nowMin, wakeMin: WAKE, coffeeMin: COFFEE, dinnerMin: DINNER, bedMin: 30 });
  assert.equal(late(23 * 60 + 50).id, "relax");
  assert.equal(late(10).id, "relax");
  assert.equal(late(30).id, "night");
  assert.equal(dayWindow({ nowMin: 600 }).status, "not-enough-data");
});

test("now actions: coffee chip closes at the cut-off, wind-down opens an hour before bed", () => {
  const base = { coffeeMin: COFFEE, bedMin: BED, trainType: "strength", trainLabel: "Tập Full A", handstandBlockMin: 5, drillsRemaining: 3 };
  const ids = (nowMin, extra = {}) => nowActions({ ...base, nowMin, ...extra }).map((c) => c.id);
  assert.deepEqual(ids(10 * 60), ["coffee", "session", "handstand", "ankle"]);
  assert.deepEqual(ids(15 * 60), ["session", "handstand", "ankle"]);
  assert.ok(ids(22 * 60).includes("winddown"));
  assert.deepEqual(ids(15 * 60, { sessionDone: true }), ["ankle"]);
  assert.deepEqual(ids(15 * 60, { trainType: "rest", handstandBlockMin: 0, drillsRemaining: 0 }), []);
  assert.deepEqual(nowActions({}), []);
});

test("live HR: stays within the swing of resting HR and moves over time", () => {
  const values = new Set();
  for (let t = 0; t < 120000; t += 2000) {
    const v = liveHr(49, t);
    assert.ok(Math.abs(v - 49) <= LIVEDAY.liveHrSwing, `${v} within swing`);
    values.add(v);
  }
  assert.ok(values.size > 2, "it drifts rather than sitting still");
  assert.equal(liveHr(null, 0), null);
});

test("streaks: sleep streak breaks on a short or missing night, sessions count the week", () => {
  const TODAY = "2026-12-09"; // a Wednesday
  const day = (offset, extra = {}) => ({ date: shiftKey(TODAY, offset), sleepHours: 8.2, ...extra });
  const history = [
    day(-5, { sleepHours: 6.5 }),
    day(-4), day(-3), day(-2, { workout: { exercises: [{ id: "push-1", reps: [8] }] } }),
    day(-1), day(0, { workout: { exercises: [{ id: "handstand-2", reps: [30] }] } }),
  ];
  const s = streaks(history, TODAY, { sleepNeedH: 8 });
  assert.equal(s.sleepStreak, 5);
  assert.equal(s.sessionsThisWeek, 2);
  assert.equal(s.handstandSessions, 1);
  const broken = streaks(history.filter((h) => h.date !== shiftKey(TODAY, -2)), TODAY, { sleepNeedH: 8 });
  assert.equal(broken.sleepStreak, 2, "a missing night breaks the streak");
});

test("sticky note: ankle first, then legs, shoulders, debt, then the day tone", () => {
  assert.equal(stickyNoteLine({ checkin: { ankleHip: 5, lower: 5 }, score: 90 }).code, "ankle");
  assert.match(stickyNoteLine({ checkin: { ankleHip: 5 } }).text, /5\/5/);
  assert.equal(stickyNoteLine({ checkin: { lower: 4 } }).code, "legs");
  assert.equal(stickyNoteLine({ checkin: { upper: 4 } }).code, "shoulders");
  assert.equal(stickyNoteLine({ checkin: {}, debtH: 2.5 }).code, "debt");
  assert.equal(stickyNoteLine({ checkin: {}, score: 89 }).code, "strong");
  assert.equal(stickyNoteLine({ checkin: {}, score: 42 }).code, "recover");
  assert.equal(stickyNoteLine({}).code, "steady");
});
