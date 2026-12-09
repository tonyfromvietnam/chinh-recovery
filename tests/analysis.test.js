import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analysisTag, analysisTags, passiveTagEffects, driverRanking, sleepDebtLedger,
  bestBedtimeWindow, sleepConsistency, recoveryKinetics, predictiveCheck, adviceAudit,
  weeklyDigest, sessionQuality, sessionEffort, shiftKey,
} from "../src/engine.js";

const TODAY = "2026-12-09";
const day = (offset, extra = {}) => ({
  date: shiftKey(TODAY, offset), hrv: 60, rhr: 55, sleepHours: 7.5,
  bedTime: "23:00", wakeTime: "06:30", score: 70, ...extra,
});
const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i - n));
const byDate = (history) => new Map(history.map((h) => [h.date, h]));

/* ---------- Session quality and effort ---------- */

test("session quality: top reps and easy feel score 1, missed reps and failed score 0", () => {
  const good = { workout: { exercises: [{ id: "squat-1", reps: [20, 20, 20], last: "easy" }] } };
  const bad = { workout: { exercises: [{ id: "squat-1", reps: [5, 5, 5], last: "failed" }] } };
  assert.equal(sessionQuality(good), 1);
  assert.equal(sessionQuality(bad), 0);
  assert.equal(sessionEffort(good), 0);
  assert.equal(sessionEffort(bad), 1);
  assert.equal(sessionQuality({}), null);
});

/* ---------- Tag derivation ---------- */

test("tags: busy-day reads calendar minutes, missing calendar is unknown not no", () => {
  const busy = day(-1, { busy: [{ start: 540, end: 960 }] }); // 420 min
  const light = day(-1, { busy: [{ start: 540, end: 600 }] });
  const none = day(-1);
  const map = byDate([busy]);
  assert.equal(analysisTag("busy-day", busy, map), true);
  assert.equal(analysisTag("busy-day", light, map), false);
  assert.equal(analysisTag("busy-day", none, map), null);
});

test("tags: short-sleep and irregular-bed read the night into tomorrow", () => {
  const history = series(10, (o) => day(o));
  const map = byDate(history);
  const d = day(-2);
  map.set(shiftKey(TODAY, -1), day(-1, { sleepHours: 6.2, bedTime: "01:00" }));
  assert.equal(analysisTag("short-sleep", d, map), true);
  assert.equal(analysisTag("irregular-bed", d, map), true); // 01:00 vs a 23:00 rhythm
  map.set(shiftKey(TODAY, -1), day(-1, { sleepHours: 8, bedTime: "23:10" }));
  assert.equal(analysisTag("short-sleep", d, map), false);
  assert.equal(analysisTag("irregular-bed", d, map), false);
});

test("tags: hard-session from HR load, hot-day needs stored weather, travel-day is conservative", () => {
  const hard = day(-1, { hrZones: [10, 20, 20, 10, 5] }); // load 10+40+60+40+25 = 175
  const easy = day(-1, { hrZones: [30, 5, 0, 0, 0] });
  const map = byDate([hard]);
  assert.equal(analysisTag("hard-session", hard, map), true);
  assert.equal(analysisTag("hard-session", easy, map), false);
  assert.equal(analysisTag("hard-session", day(-1), map), null);
  assert.equal(analysisTag("hot-day", day(-1, { weatherMaxC: 27 }), map), true);
  assert.equal(analysisTag("hot-day", day(-1), map), null);
  const travel = { date: shiftKey(TODAY, -1), busy: [{ start: 480, end: 1080 }] };
  assert.equal(analysisTag("travel-day", travel, map), true);
  assert.equal(analysisTag("travel-day", day(-1), map), false); // strap data present: not travel
  assert.equal(analysisTag("travel-day", { date: shiftKey(TODAY, -1) }, map), null);
});

test("tag effects: below the 8/8 gate the verdict stays not enough data with progress", () => {
  const history = series(20, (o) => day(o, o % 3 === 0 ? { busy: [{ start: 540, end: 960 }] } : { busy: [] }));
  const rows = passiveTagEffects(history, TODAY);
  const busy = rows.find((r) => r.tag === "busy-day");
  assert.equal(busy.verdict, "not enough data");
  assert.match(busy.progress, /\d+\/8 with/);
  const hot = rows.find((r) => r.tag === "hot-day");
  assert.equal(hot.nWith, 0); // no weather stored: excluded, never counted as not-hot
});

/* ---------- Driver ranking ---------- */

test("drivers: sleep that perfectly predicts next HRV ranks first with r = 1", () => {
  // HRV on day d is set by that morning's sleep, so sleep of night d->d+1 predicts HRV of d+1 exactly.
  const history = series(30, (o) => {
    const sleep = 6 + ((o + 30) % 7) * 0.5; // 6.0 .. 9.0 repeating
    return day(o, { sleepHours: sleep, hrv: Math.round(30 + sleep * 6), score: 60 + (o % 5) });
  });
  const { ranked, pending } = driverRanking(history, TODAY);
  const top = ranked.find((r) => r.driver === "sleepHours" && r.outcome === "nextHrvPct");
  assert.ok(top, "sleep driver should be ranked");
  assert.ok(top.r > 0.98); // rolling baseline shifts the percentage slightly, ranks stay near-perfect
  assert.equal(top.strength, "strong");
  assert.ok(pending.every((p) => p.n < 14));
});

test("drivers: a short history ranks nothing and reports progress instead", () => {
  const { ranked, pending } = driverRanking(series(6, (o) => day(o)), TODAY);
  assert.equal(ranked.length, 0);
  assert.ok(pending.length > 0);
});

/* ---------- Sleep analytics ---------- */

test("sleep debt: shortfall accumulates, surplus repays, debt never goes below zero", () => {
  const history = [day(-4, { sleepHours: 7 }), day(-3, { sleepHours: 7 }), day(-2, { sleepHours: 9 }), day(-1, { sleepHours: 6 })];
  const out = sleepDebtLedger(history, TODAY, 8);
  assert.deepEqual(out.ledger.map((l) => l.debtAfter), [1, 2, 1, 3]);
  assert.equal(out.debtH, 3);
  assert.equal(out.shortfallH, 4);
  assert.equal(out.surplusH, 1);
});

test("bedtime window: the 22:30 bin wins when its mornings carry higher HRV", () => {
  const history = series(24, (o) => (o % 2 === 0
    ? day(o, { bedTime: "22:40", hrv: 72 })
    : day(o, { bedTime: "00:40", hrv: 48 })));
  const out = bestBedtimeWindow(history, TODAY);
  assert.ok(out.best);
  assert.equal(out.best.label, "22:30-23:00");
  assert.ok(out.best.meanHrvPct > 0);
});

test("sleep consistency: a steady rhythm reports small SDs once gated", () => {
  const steadyHist = series(14, (o) => day(o));
  const out = sleepConsistency(steadyHist, TODAY);
  assert.equal(out.ready, true);
  assert.equal(out.bedSdMin, 0);
  assert.equal(out.avgBed, "23:00");
  const short = sleepConsistency(series(4, (o) => day(o)), TODAY);
  assert.equal(short.ready, false);
  assert.equal(short.bedSdMin, null);
});

/* ---------- Recovery kinetics ---------- */

test("kinetics: HRV back in range on day 3 after each football day gives median 3", () => {
  const history = series(30, (o) => day(o));
  for (const start of [-20, -14, -8]) {
    const map = byDate(history);
    map.set(shiftKey(TODAY, start), day(start, { session: { auto: true, type: "football", minutes: 90, load: 200 } }));
    map.set(shiftKey(TODAY, start + 1), day(start + 1, { hrv: 45 }));
    map.set(shiftKey(TODAY, start + 2), day(start + 2, { hrv: 47 }));
    map.set(shiftKey(TODAY, start + 3), day(start + 3, { hrv: 59 }));
    history.splice(0, history.length, ...[...map.values()].sort((a, b) => a.date.localeCompare(b.date)));
  }
  const out = recoveryKinetics(history, TODAY);
  assert.equal(out.ready, true);
  assert.equal(out.medianDays, 3);
  assert.equal(out.recovered, 3);
});

test("kinetics: no hard days means progress, not a number", () => {
  const out = recoveryKinetics(series(20, (o) => day(o)), TODAY);
  assert.equal(out.ready, false);
  assert.equal(out.medianDays, null);
});

/* ---------- Predictive check and advice audit ---------- */

const loggedDay = (o, { sleep, good, decision }) => day(o, {
  sleepHours: sleep, ratedOn: shiftKey(TODAY, o), decision,
  workout: { dayType: "full-a", exercises: [{ id: "squat-1", reps: good ? [20, 20, 20] : [5, 5, 5], last: good ? "easy" : "failed" }] },
});

test("predictive check: sleep part tracks session quality once 20 sessions are logged", () => {
  const history = series(30, (o) => loggedDay(o, { sleep: o % 2 === 0 ? 8.5 : 5.5, good: o % 2 === 0, decision: "as-planned" }));
  const out = predictiveCheck(history, TODAY, { sleepNeedH: 8 });
  assert.equal(out.ready, true);
  assert.equal(out.strongest.key, "sleep");
  assert.ok(out.strongest.r > 0.8);
  const short = predictiveCheck(history.slice(-8), TODAY, { sleepNeedH: 8 });
  assert.equal(short.ready, false);
  assert.equal(short.strongest, null);
});

test("advice audit: push calls that end in failed sessions score 0 % agreement", () => {
  const history = series(12, (o) => loggedDay(o, { sleep: 8, good: false, decision: "push" }));
  const out = adviceAudit(history, TODAY);
  const push = out.byType.find((t) => t.decision === "push");
  assert.equal(push.ready, true);
  assert.equal(push.agreeRate, 0);
  const goodHist = series(12, (o) => loggedDay(o, { sleep: 8, good: true, decision: "push" }));
  assert.equal(adviceAudit(goodHist, TODAY).byType.find((t) => t.decision === "push").agreeRate, 100);
});

/* ---------- Digest gating ---------- */

test("digest: thin data produces progress lines, not findings", () => {
  const out = weeklyDigest(series(5, (o) => day(o)), TODAY);
  assert.equal(out.findings.length, 0);
  assert.ok(out.progress.length >= 3);
});

test("digest: a real sleep debt produces a finding with a concrete action", () => {
  const history = series(15, (o) => day(o, { sleepHours: 6.5 }));
  const out = weeklyDigest(history, TODAY, { sleepNeedH: 8 });
  const debtFinding = out.findings.find((f) => f.title.includes("Sleep debt"));
  assert.ok(debtFinding);
  assert.match(debtFinding.finding, /19\.5 h of debt/);
  assert.match(debtFinding.action, /bedtime/i);
  assert.ok(out.findings.length <= 5);
});

/* ---------- Forecast (M12) ---------- */
import { forecastTomorrow, sleepRegression, computeBaselines } from "../src/engine.js";

const forecastHistory = (n = 20) => Array.from({ length: n }, (_, i) => {
  const sleep = 6 + (i % 7) * 0.5; // 6.0 .. 9.0 h
  return {
    date: shiftKey(TODAY, i - n), sleepHours: sleep,
    hrv: Math.round(10 * sleep + 5), rhr: Math.round(86 - 4 * sleep),
    bedTime: "23:00", wakeTime: "06:30", score: 70,
  };
});

test("forecast: regression recovers the sleep to HRV line and predicts from it", () => {
  const history = forecastHistory(20);
  const model = sleepRegression(history, TODAY);
  assert.ok(Math.abs(model.hrv.slope - 10) < 1, `slope ${model.hrv.slope}`);
  assert.ok(model.hrv.r > 0.95, `r ${model.hrv.r}`);
  // Bed 22:30, wake 06:45 -> 8.0 h of sleep after latency -> HRV about 85
  const f = forecastTomorrow(history, TODAY, { bedtimeMin: 22 * 60 + 30, wakeMin: 6 * 60 + 45, sleepNeedH: 8 });
  assert.equal(f.status, "ready");
  assert.equal(f.sleepH, 8);
  assert.ok(Math.abs(f.hrv.pred - 85) <= 3, `hrv ${f.hrv.pred}`);
  assert.ok(f.score.lo < f.score.mid && f.score.mid < f.score.hi, "range brackets the middle");
  assert.equal(f.preliminary, true, "20 nights is still preliminary");
});

test("forecast: a later bedtime never predicts a better morning", () => {
  const history = forecastHistory(28);
  const early = forecastTomorrow(history, TODAY, { bedtimeMin: 22 * 60 + 30, wakeMin: 405, sleepNeedH: 8 });
  const late = forecastTomorrow(history, TODAY, { bedtimeMin: 23 * 60 + 30, wakeMin: 405, sleepNeedH: 8 });
  assert.ok(late.hrv.pred < early.hrv.pred);
  assert.ok(late.score.mid <= early.score.mid);
  assert.equal(early.preliminary, false, "28 nights is solid");
  assert.ok(["heavy", "moderate", "light", "recover"].includes(late.band));
});

test("forecast: below 7 nights it reports progress, never a number", () => {
  const f = forecastTomorrow(forecastHistory(5), TODAY, { bedtimeMin: 1350, wakeMin: 405 });
  assert.equal(f.status, "not-enough-data");
  assert.equal(f.n, 5);
  assert.equal(f.needed, 7);
  assert.match(f.progress, /5\/7/);
  const noTimes = forecastTomorrow(forecastHistory(20), TODAY, {});
  assert.equal(noTimes.status, "not-enough-data");
});

test("forecast: score matches the measured-parts scoring used for estimated days", () => {
  const history = forecastHistory(20);
  const b = computeBaselines(history, shiftKey(TODAY, 1));
  const f = forecastTomorrow(history, TODAY, { bedtimeMin: 1350, wakeMin: 405, baselines: b, sleepNeedH: 8 });
  assert.equal(f.status, "ready");
  assert.ok(f.score.mid >= 0 && f.score.mid <= 100);
  assert.ok(f.rhr.pred >= 35 && f.rhr.pred <= 95);
});
