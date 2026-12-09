// GET /api/public: the owner's data for visitors, minus bed/wake times and the reason for rest days
import { test } from "node:test";
import assert from "node:assert/strict";
import { handlePublic, publicDay, publicProfile } from "../api/_public.js";
import { planDay, shiftKey } from "../src/engine.js";

const NOW = Date.UTC(2026, 9, 29, 8, 0);
const ENV = { PUBLIC_DASHBOARD: "on", OWNER_USER_ID: "user-1" };
const days = [
  { date: "2026-10-27", hrv: 60, rhr: 52, sleepHours: 7, bedTime: "23:10", wakeTime: "07:02", busy: [{ start: 570, end: 630 }], busyTomorrow: [{ start: 480, end: 540 }], footballAt: "19:00", score: 70, updatedAt: 1 },
  { date: "2026-10-28", hrv: 50, rhr: 58, sleepHours: 5, override: "ill", score: 40, directives: ["override"], updatedAt: 2 },
];
const profile = { usualWake: "07:00", wakeByDay: { sat: "09:00" }, template: { mon: "fullA" }, equipment: ["bar"], sessionMinutes: 30 };
const db = { loadDays: async () => days, loadProfile: async () => profile };

test("public: off unless switched on, GET only", async () => {
  assert.equal((await handlePublic({ method: "GET", env: {}, db, now: NOW })).status, 404);
  assert.equal((await handlePublic({ method: "POST", env: ENV, db, now: NOW })).status, 405);
  assert.equal((await handlePublic({ method: "GET", env: { PUBLIC_DASHBOARD: "on" }, db, now: NOW })).status, 503);
});

test("public: bed and wake times and the rest-day reason never leave the server", async () => {
  const res = await handlePublic({ method: "GET", env: ENV, db, now: NOW });
  assert.equal(res.status, 200);
  const text = JSON.stringify(res.json);
  for (const secret of ["23:10", "07:02", "07:00", "09:00", "ill", "bedTime", "wakeTime", "usualWake", "wakeByDay", "busy", "busyTomorrow", "footballAt", "19:00"]) {
    assert.equal(text.includes(secret), false, `${secret} must not be served`);
  }
  assert.equal(res.json.days[1].override, "rest");
  assert.equal(res.json.days[0].hrv, 60, "everything else is served");
  assert.deepEqual(res.json.profile.template, { mon: "fullA" });
  assert.equal(days[0].bedTime, "23:10", "the stored data itself is untouched");
  assert.deepEqual(Object.keys(res.json.learned).sort(), ["footballN", "footballRecoveryH", "sleepNeedH", "sleepNeedN"]);
  assert.equal("chronotypeMin" in res.json.learned, false, "body-clock timing stays private");
});

test("public: M10 directive times and reasons never leave the server, and visitors get not-enough-data instead", async () => {
  // A day record that somehow carries directive times (CHINH never stores them) is stripped all the same
  const withTimes = { date: "2026-10-29", hrv: 62, rhr: 53, sleepHours: 7.5, score: 72, updatedAt: 3,
    daily: { coffee: { time: "13:52", reason: "Bedtime 22:40 minus 8.8 h" } },
    wakeTomorrow: "06:30", coffeeCutoff: "13:52", dinnerFinish: "19:40", bedtime: "22:40" };
  const db2 = { loadDays: async () => [...days, withTimes], loadProfile: async () => profile };
  const res = await handlePublic({ method: "GET", env: ENV, db: db2, now: NOW });
  const text = JSON.stringify(res.json);
  for (const secret of ["13:52", "06:30", "19:40", "22:40", "daily", "wakeTomorrow", "coffeeCutoff", "dinnerFinish", "bedtime", "minus 8.8"]) {
    assert.equal(text.includes(secret), false, `${secret} must not be served`);
  }
  // Session type and handstand progress are public-safe and still answer from the stripped data
  const richHistory = Array.from({ length: 12 }, (_, i) => ({
    date: shiftKey("2026-10-29", -(12 - i)), hrv: 60 + (i % 3) - 1, rhr: 54, sleepHours: 7.5, score: 70,
    bedTime: "23:10", wakeTime: "07:02", hrvWindow: "overnight", hrvCount: 3,
  })).map(publicDay);
  const plan = planDay({ checkin: { hrv: 62, rhr: 53, sleepHours: 7.5, sleepQuality: 7, upper: 2, lower: 2, ankleHip: 2, energy: 4, hrvBaseline: 60, rhrBaseline: 55 },
    history: richHistory, today: "2026-10-29",
    profile: { ...publicProfile(profile), template: { thu: "full-a" } } });
  assert.equal(plan.daily.train.type, "strength", "the session type may be shown");
  for (const k of ["coffee", "dinner", "bedtime", "wake"]) {
    assert.equal(plan.daily[k].status, "not-enough-data", `${k} must not be fabricated for visitors`);
    assert.equal(plan.daily[k].time, null, k);
  }
  assert.equal(plan.daily.handstand.progress.rung, 1, "handstand progress may be shown");
});

test("public: a rest day still plans as recovery, without saying why", () => {
  const plan = planDay({ checkin: { ...publicDay(days[1]), upper: 2, lower: 2, ankleHip: 2, energy: 3, sleepQuality: 5 },
    history: days.map(publicDay), today: "2026-10-28" });
  assert.equal(plan.directives[0].title, "Recover: rest day");
  assert.match(plan.directives[0].why, /a rest day/);
  assert.equal(plan.archetype.id, "restore");
  assert.equal(publicProfile(null), null);
  assert.equal(shiftKey("2026-10-28", 1), "2026-10-29");
});

test("public: M12 surface data carries no exact directive times and no forecast inputs", async () => {
  // A day record carrying M12-era fields: the morning decision type may be served, but no
  // clock time that reveals coffee, dinner, bed or wake may leave the server.
  const m12Day = { date: "2026-10-29", hrv: 70, rhr: 50, sleepHours: 8, score: 82, updatedAt: 4,
    decision: "as-planned", planned: "full-a", weatherMaxC: 12,
    daily: { coffee: { time: "14:12" }, dinner: { time: "19:30" }, bedtime: { time: "22:30" }, wake: { time: "06:45" } },
    coffeeCutoff: "14:12", dinnerFinish: "19:30", bedtime: "22:30", wakeTomorrow: "06:45",
    bedTime: "22:31", wakeTime: "06:44", busy: [{ start: 540, end: 600 }], footballAt: "19:00" };
  const db3 = { loadDays: async () => [m12Day], loadProfile: async () => profile };
  const res = await handlePublic({ method: "GET", env: ENV, db: db3, now: NOW });
  const text = JSON.stringify(res.json);
  for (const secret of ["14:12", "19:30", "22:30", "06:45", "22:31", "06:44", "daily", "coffeeCutoff", "dinnerFinish", "bedtime", "wakeTomorrow", "bedTime", "wakeTime", "busy", "footballAt"]) {
    assert.equal(text.includes(secret), false, `${secret} must not be served`);
  }
  // The visitor's plan from stripped data still answers the session type, and every exact
  // time the M12 hero and forecast would need comes out as not-enough-data.
  const plan = planDay({ checkin: { hrv: 70, rhr: 50, sleepHours: 8, sleepQuality: 8, upper: 2, lower: 2, ankleHip: 2, energy: 4, hrvBaseline: 65, rhrBaseline: 52 },
    history: [m12Day].map(publicDay), today: "2026-10-29",
    profile: { ...publicProfile(profile), template: { thu: "full-a" } } });
  assert.equal(plan.daily.train.type, "strength");
  for (const k of ["coffee", "dinner", "bedtime", "wake"]) {
    assert.equal(plan.daily[k].time, null, `${k} time must stay private`);
  }
  assert.equal(res.json.days[0].score, 82, "score and graphs stay public");
});
