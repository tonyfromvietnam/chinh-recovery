import { test } from "node:test";
import assert from "node:assert/strict";
import {
  scoreBackfilledDay, scoreBackfilledDays, carryOverCheckin, latestRatings, shiftKey,
} from "../src/engine.js";
import { publicStats } from "../api/_stats.js";

const TODAY = "2026-12-09";
/* n steady backfilled days ending the day before `end`: HRV 60, RHR 55, sleep 7.5 h, no score */
const steady = (n, end = TODAY) =>
  Array.from({ length: n }, (_, i) => ({ date: shiftKey(end, -(n - i)), hrv: 60, rhr: 55, sleepHours: 7.5, source: "backfill" }));

test("backfill score: worked example - measured parts rescaled to 100", () => {
  // 10 steady prior days (HRV 60, RHR 55), then a day at baseline with a full 8 h sleep.
  // Sleep part 35/35. HRV z 0 -> 0.6, RHR z 0 -> 0.6, autonomic 0.6 -> 21/35.
  // Measured 56 of 70 rescaled: 56 / 70 * 100 = 80.
  const history = steady(10);
  const day = { date: shiftKey(TODAY, -1), hrv: 60, rhr: 55, sleepHours: 8, source: "backfill" };
  const scored = scoreBackfilledDay(day, [...history, day]);
  assert.equal(scored.score, 80);
  assert.equal(scored.scoreEstimated, true);
});

test("backfill score: baselines use earlier days only, never the future", () => {
  const history = steady(10);
  const day = { date: shiftKey(TODAY, -1), hrv: 60, rhr: 55, sleepHours: 8, source: "backfill" };
  const before = scoreBackfilledDay(day, [...history, day]).score;
  const future = [
    { date: shiftKey(TODAY, 1), hrv: 200, rhr: 40, sleepHours: 9 },
    { date: shiftKey(TODAY, 2), hrv: 20, rhr: 80, sleepHours: 4 },
  ];
  assert.equal(scoreBackfilledDay(day, [...history, day, ...future]).score, before);
});

test("backfill score: fewer than 5 earlier readings stays unscored", () => {
  const history = steady(4);
  const day = { date: shiftKey(TODAY, -1), hrv: 60, rhr: 55, sleepHours: 8, source: "backfill" };
  assert.equal(scoreBackfilledDay(day, [...history, day]), null);
});

test("backfill score: missing readings stay unscored", () => {
  const history = steady(10);
  const noSleep = { date: shiftKey(TODAY, -1), hrv: 60, rhr: 55, source: "backfill" };
  assert.equal(scoreBackfilledDay(noSleep, [...history, noSleep]), null);
});

test("backfill score: a real score is never overwritten, today is never estimated", () => {
  const real = { date: shiftKey(TODAY, -2), hrv: 60, rhr: 55, sleepHours: 8, score: 71, upper: 2 };
  const todayDay = { date: TODAY, hrv: 60, rhr: 55, sleepHours: 8, source: "backfill" };
  const history = steady(10).map((d) => (d.date === real.date ? real : d));
  const out = scoreBackfilledDays([...history, todayDay], TODAY);
  assert.equal(out.find((d) => d.date === real.date).score, 71);
  assert.equal(out.find((d) => d.date === real.date).scoreEstimated, undefined);
  assert.equal(out.find((d) => d.date === TODAY).score, undefined);
});

test("backfill score: nothing to score returns the same array", () => {
  const history = steady(3);
  assert.equal(scoreBackfilledDays(history, TODAY), history);
});

test("backfill score: estimated days never become the ratings source", () => {
  const real = { date: shiftKey(TODAY, -3), hrv: 58, rhr: 54, sleepHours: 7.4, score: 66, upper: 3, lower: 2, ankleHip: 4, energy: 3, ratedOn: shiftKey(TODAY, -3) };
  const estimated = { date: shiftKey(TODAY, -1), hrv: 60, rhr: 55, sleepHours: 8, score: 80, scoreEstimated: true, source: "backfill" };
  const history = [...steady(10), real, estimated];
  assert.equal(carryOverCheckin(history).upper, 3);
  assert.equal(latestRatings(history).upper, 3);
});

test("backfill score: scored history fills the public 30-day pattern", () => {
  const history = scoreBackfilledDays(steady(14), TODAY);
  const stats = publicStats(history, TODAY);
  const past = stats.last30.slice(0, -1).filter((s) => s != null);
  assert.ok(past.length >= 9, `expected at least 9 scored past days, got ${past.length}`);
  assert.ok(stats.trends.hrv.week.some((v) => v != null));
});
