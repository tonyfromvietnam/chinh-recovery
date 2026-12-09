// M9 — day context: busy blocks, football fixtures, London weather and data freshness
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseBusy, mergeBusy, busyMinutes, fitScheduleToCalendar, weatherNotes, weatherSummary, dataFreshness,
  parseSyncHash, planDay, ingestSync, carryOverCheckin, buildDecision, shiftKey, toMin, CALENDAR,
} from "../src/engine.js";

const TODAY = "2026-12-09"; // a Wednesday
const NOW = Date.UTC(2026, 11, 9, 7, 0);
const history = Array.from({ length: 20 }, (_, i) => ({
  date: shiftKey(TODAY, -(20 - i)), hrv: 60 + (i % 5), rhr: 52 + (i % 3), sleepHours: 7.6, sleepQuality: 7,
  upper: 2, lower: 2, ankleHip: 2, energy: 4, score: 72, ratedOn: shiftKey(TODAY, -1), updatedAt: 1,
}));
const checkin = { sleepHours: 7.6, sleepQuality: 7, hrv: 62, rhr: 53, upper: 2, lower: 2, ankleHip: 2, energy: 4, ratedOn: TODAY };

const overlapsBusy = (schedule, busy) => schedule.some((i) => {
  const s = toMin(i.time), e = s + i.dur;
  return busy.some((b) => s < b.end && b.start < e);
});

test("busy: parses HHMM and HH:MM, merges overlaps, drops bad entries", () => {
  assert.deepEqual(parseBusy("0930-1030,1400-1500"), [{ start: 570, end: 630 }, { start: 840, end: 900 }]);
  assert.deepEqual(parseBusy("09:30-10:30, 10:00-11:00"), [{ start: 570, end: 660 }]);
  assert.equal(parseBusy(""), null);
  assert.equal(parseBusy("nonsense"), null);
  assert.equal(parseBusy("1500-1400"), null, "end before start is dropped");
  assert.deepEqual(mergeBusy([{ start: 600, end: 660 }, { start: 570, end: 630 }]), [{ start: 570, end: 660 }]);
  assert.equal(busyMinutes(parseBusy("0930-1030,1400-1500")), 120);
});

test("sync link: reads busy, fb and busy1; old links keep working", () => {
  const synced = parseSyncHash("#hrv=62&rhr=53&sleep=7.6&busy=0930-1030,1400-1500&fb=1900&busy1=0800-0900");
  assert.deepEqual(synced.busy, [{ start: 570, end: 630 }, { start: 840, end: 900 }]);
  assert.equal(synced.footballAt, "19:00");
  assert.deepEqual(synced.busyTomorrow, [{ start: 480, end: 540 }]);
  const old = parseSyncHash("#hrv=62&rhr=53&sleep=7.6");
  assert.equal("busy" in old, false);
  assert.equal(parseSyncHash("#hrv=62&busy=").busy.length, 0, "an empty busy list means a clear day");
});

test("calendar: a block overlapping a meeting moves to the nearest free slot", () => {
  const schedule = [
    { id: "a", time: "09:00", dur: 60, type: "mobility", title: "Mobility", detail: "" },
    { id: "b", time: "12:30", dur: 40, type: "fuel", title: "Lunch", detail: "" },
  ];
  const out = fitScheduleToCalendar(schedule, { busy: parseBusy("0900-1000") });
  assert.equal(overlapsBusy(out.schedule, parseBusy("0900-1000")), false);
  assert.equal(out.moved.length, 1);
  assert.equal(out.moved[0].id, "a");
  assert.equal(out.schedule.find((i) => i.id === "b").time, "12:30", "fixed blocks stay put");
  assert.equal(out.busyMinutes, 60);
});

test("calendar: deep work takes the longest free block before 13:00", () => {
  const schedule = [{ id: "f", time: "09:00", dur: 90, type: "focus", title: "Deep work", detail: "" }];
  const busy = parseBusy("0700-0830,0900-1030,1200-2100");
  const out = fitScheduleToCalendar(schedule, { busy });
  assert.equal(out.schedule[0].time, "10:30", "the 10:30–12:00 gap is the longest morning gap");
});

test("calendar: no free slot shortens the block, then drops it", () => {
  const schedule = [{ id: "t", time: "17:00", dur: 60, type: "training", slot: "training", title: "Training", detail: "" }];
  const shortened = fitScheduleToCalendar(schedule, { busy: parseBusy("0700-1700,1730-2100") });
  assert.equal(shortened.shortened.length, 1);
  assert.equal(shortened.schedule[0].dur, 30);
  assert.equal(shortened.schedule[0].time, "17:00");
  const dropped = fitScheduleToCalendar(schedule, { busy: parseBusy("0700-2100") });
  assert.equal(dropped.dropped.length, 1);
  assert.equal(dropped.schedule.length, 0);
});

test("calendar: a football fixture replaces training with meal, warm-up, match and dinner", () => {
  const schedule = [
    { id: "t", time: "17:00", dur: 75, type: "training", slot: "training", title: "Lift", detail: "" },
    { id: "d", time: "19:00", dur: 45, type: "fuel", title: "Dinner", detail: "" },
    { id: "w", time: "21:30", dur: 45, type: "wind", title: "Wind-down", detail: "" },
  ];
  const out = fitScheduleToCalendar(schedule, { footballAt: "19:00" });
  const byId = Object.fromEntries(out.schedule.map((i) => [i.id, i]));
  assert.equal(byId["football-meal"].time, "16:30");
  assert.equal(byId["football-warmup"].time, "18:25");
  assert.equal(byId["football-warmup"].dur, CALENDAR.football.warmupDurMin);
  assert.equal(byId["football-match"].time, "19:00");
  assert.equal(byId["football-dinner"].time, "20:40");
  assert.equal("t" in byId, false, "the lift is replaced");
  assert.equal("d" in byId, false, "the colliding dinner is replaced by the recovery dinner");
  assert.equal(out.football.blocked, false);
});

test("calendar: blocked football stays out of the plan and says why", () => {
  const schedule = [{ id: "t", time: "17:00", dur: 75, type: "training", slot: "training", title: "Upper lift", detail: "" }];
  const out = fitScheduleToCalendar(schedule, { footballAt: "19:00", footballBlocked: true, footballBlockReason: "No football, jumping or cutting" });
  assert.equal(out.schedule.some((i) => i.id === "football-match"), false);
  assert.equal(out.football.blocked, true);
  assert.match(out.football.reason, /No football/);
});

test("plan: busy calendar moves the training block and records the context", () => {
  const busy = parseBusy("1630-1830");
  const plan = planDay({ checkin: { ...checkin, busy }, history, today: TODAY });
  const training = plan.schedule.find((i) => i.slot === "training");
  assert.ok(training, "a training block still exists");
  assert.equal(overlapsBusy([training], busy), false);
  assert.ok(plan.calendar.moved.some((m) => m.id === training.id));
  assert.equal(plan.calendar.busyMinutes, 120);
  const d = buildDecision({ plan, checkin: { ...checkin, busy }, today: TODAY, source: "app", now: NOW });
  assert.equal(d.context.busyMinutes, 120);
  assert.ok(d.context.moved.includes(training.id));
});

test("plan: ankle flare blocks the calendar fixture", () => {
  const plan = planDay({ checkin: { ...checkin, ankleHip: 5, footballAt: "19:00" }, history, today: TODAY });
  assert.equal(plan.calendar.football.blocked, true);
  assert.equal(plan.schedule.some((i) => i.id === "football-match"), false);
});

test("plan: without calendar data the schedule is unchanged", () => {
  const plan = planDay({ checkin, history, today: TODAY });
  assert.equal(plan.calendar.busyMinutes, 0);
  assert.deepEqual(plan.calendar.moved, []);
  assert.equal(plan.calendar.football, null);
  assert.equal(plan.weather, null);
});

test("ingest: calendar fields land on today only and never carry over", () => {
  const synced = parseSyncHash("#hrv=62&rhr=53&sleep=7.6&busy=0930-1030&fb=1900");
  const out = ingestSync({ history, checkin: carryOverCheckin(history), synced, today: TODAY, now: NOW });
  const day = out.history.find((d) => d.date === TODAY);
  assert.deepEqual(day.busy, [{ start: 570, end: 630 }]);
  assert.equal(day.footballAt, "19:00");
  assert.equal("busy" in out.checkin, false);
  assert.equal("footballAt" in carryOverCheckin(out.history), false);
  assert.equal(out.plan.calendar.football.at, "19:00");
});

test("weather: notes follow the numbers, missing weather means no notes", () => {
  assert.deepEqual(weatherNotes(null), []);
  assert.equal(weatherSummary(null), null);
  const wet = weatherNotes({ maxTempC: 11, rainMm: 8, windKmh: 30 });
  assert.equal(wet[0].id, "weather-indoor");
  assert.match(wet[0].why, /8 mm of rain/);
  const hot = weatherNotes({ maxTempC: 28, rainMm: 0, windKmh: 10 });
  assert.ok(hot.some((n) => n.id === "weather-hot"));
  const mild = weatherNotes({ maxTempC: 14, rainMm: 0, windKmh: 12, sunset: "15:52" }, { archetypeId: "restore" });
  assert.ok(mild.some((n) => n.id === "weather-daylight" && /sunset 15:52/.test(n.why)));
  assert.equal(weatherSummary({ maxTempC: 11.4, rainMm: 2, windKmh: 21.6 }), "11 °C · rain 2 mm · wind 22 km/h");
});

test("freshness: today, yesterday, stale and none", () => {
  assert.equal(dataFreshness([...history, { date: TODAY, score: 70 }], TODAY).status, "today");
  assert.equal(dataFreshness(history, TODAY).status, "yesterday");
  const old = history.filter((h) => h.date <= shiftKey(TODAY, -10));
  const stale = dataFreshness(old, TODAY);
  assert.equal(stale.status, "stale");
  assert.equal(stale.stale, true);
  assert.equal(stale.daysAgo, 10);
  assert.equal(dataFreshness([], TODAY).status, "none");
  const plan = planDay({ checkin, history: old, today: TODAY });
  assert.equal(plan.freshness.stale, true, "a plan built on old data says so");
  assert.equal(plan.freshness.daysAgo, 10);
});
