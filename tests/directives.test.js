/* Tests for M10 - daily directives, handstand ladder, progress data (docs/TECH_SPEC.md).
   Invented data only. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAILY, dailySessionType, wakeTomorrow, coffeeCutoff, dinnerFinish,
  handstandProgress, handstandBlock, mobilityWeek, footballProgress, zone2ThisWeek,
  dailyDirectives, planDay, buildSession, buildDecision, ENGINE_VERSION,
  EXERCISES, nextRung, shiftKey,
} from "../src/engine.js";

const MON = "2026-10-19"; // a Monday
const WED = "2026-10-21";
const SAT = "2026-10-24";
const base = { sleepHours: 7.5, sleepQuality: 7, hrv: 60, hrvBaseline: 60, rhr: 55, rhrBaseline: 55, upper: 2, lower: 2, ankleHip: 2, energy: 4 };
const week = { mon: "full-a", tue: "rest", wed: "football", thu: "full-b", fri: "rest", sat: "football", sun: "rest" };
const profile = { usualWake: "07:00", template: week, equipment: ["bands", "bar", "dip"], sessionMinutes: 30 };
const hist = (n, f = () => ({})) => Array.from({ length: n }, (_, i) => ({
  date: shiftKey(MON, -(n - i)), hrv: 60 + (i % 3) - 1, rhr: 55 + (i % 2), sleepHours: 7.5, score: 70, hrvWindow: "overnight", hrvCount: 3, ...f(i),
}));
const stop = (id, why) => ({ id, level: "stop", title: id, why, action: "" });
const asPlanned = { decision: "as-planned", label: "As planned", detail: "", why: ["No warning signs"] };

/* ---------- The decision matrix ---------- */
test("matrix: restoration archetype and stop directions never give strength or endurance", () => {
  const restore = dailySessionType({ archetypeId: "restore", score: 41, decision: asPlanned, planned: "full-a", checkin: base, today: MON });
  assert.equal(restore.type, "mobility");
  assert.match(restore.reason, /41%/);
  const hrvStop = dailySessionType({ archetypeId: "balanced", decision: { decision: "reduce", label: "Reduce", why: ["HRV -1.8 SD"] },
    directives: [stop("hrv-low", "HRV 42 ms vs your 60 ms normal (-1.8 SD).")], planned: "full-a", checkin: base, today: MON });
  assert.equal(hrvStop.type, "mobility");
  const ankle = dailySessionType({ archetypeId: "high", score: 85, decision: asPlanned,
    directives: [stop("ankle-flare", "Ankle/hip stiffness 5/5.")], planned: "full-a", checkin: { ...base, ankleHip: 5 }, today: MON });
  assert.equal(ankle.type, "mobility", "ankle flare blocks strength even on a High Output template day");
});

test("matrix: illness stops, recover decisions and overrides give rest", () => {
  const rhr = dailySessionType({ archetypeId: "balanced", decision: asPlanned,
    directives: [stop("rhr-high", "60 bpm, 5 above your 55 bpm normal, 2 mornings running.")], planned: "zone2", checkin: base, today: MON });
  assert.equal(rhr.type, "rest");
  const recover = dailySessionType({ archetypeId: "balanced", decision: { decision: "recover", label: "Recover", detail: "", why: ["Resting HR up 2 days running"] }, planned: "full-a", checkin: base, today: MON });
  assert.equal(recover.type, "rest");
  const ill = dailySessionType({ archetypeId: "restore", decision: { decision: "recover", label: "Recover", why: ["Override set"] }, planned: "full-a", checkin: base, today: MON, override: "ill" });
  assert.equal(ill.type, "rest");
});

test("matrix: Full A/B template days give strength on push, as-planned and cap", () => {
  for (const decision of ["push", "as-planned", "cap"]) {
    const d = dailySessionType({ archetypeId: "balanced", decision: { decision, label: decision, why: ["7-day HRV in range"] }, planned: "full-b", checkin: base, today: MON });
    assert.equal(d.type, "strength", decision);
    assert.match(d.label, /Full B/);
  }
  // Sore legs on a strength day stay strength: the session itself eases the legs (M8.1), and the reason says so
  const sore = dailySessionType({ archetypeId: "balanced", decision: asPlanned, planned: "full-a", checkin: { ...base, lower: 5 }, today: MON });
  assert.equal(sore.type, "strength");
  assert.match(sore.reason, /Lower-body soreness 5\/5/);
});

test("matrix: Zone 2 target unmet with sore legs or recent football gives low-impact endurance", () => {
  const sore = dailySessionType({ archetypeId: "balanced", decision: asPlanned, planned: "rest", checkin: { ...base, lower: 4 }, today: MON });
  assert.equal(sore.type, "endurance");
  assert.match(sore.reason, /0 of 1–2 sessions/);
  assert.match(sore.reason, /lower-body soreness is 4\/5/);
  assert.match(sore.modality, /Low ankle impact/);
  assert.deepEqual(sore.minutes, [20, 40]);

  const fbHistory = [{ date: shiftKey(MON, -1), session: { type: "football", auto: true, minutes: 80, load: 300 } }];
  const afterFootball = dailySessionType({ archetypeId: "balanced", decision: asPlanned, planned: "rest", checkin: base, history: fbHistory, today: MON });
  assert.equal(afterFootball.type, "endurance");
  assert.match(afterFootball.reason, /inside your 48 h recovery window/);

  // Two Zone 2 sessions already logged this week: the target is met, so a rest day stays rest
  const z2History = [
    { date: MON, hrZones: [10, 30, 5, 0, 0] },
    { date: shiftKey(MON, 1), hrZones: [5, 25, 0, 0, 0] },
  ];
  assert.equal(zone2ThisWeek(z2History, shiftKey(MON, 1)).sessions, 2);
  const met = dailySessionType({ archetypeId: "balanced", decision: asPlanned, planned: "rest", checkin: { ...base, lower: 5 }, history: z2History, today: shiftKey(MON, 1) });
  assert.equal(met.type, "rest");
});

test("matrix: football days, blocked football, and missing templates", () => {
  const fb = dailySessionType({ archetypeId: "balanced", decision: asPlanned, planned: "football", checkin: base, today: WED });
  assert.equal(fb.type, "football");
  const blocked = dailySessionType({ archetypeId: "balanced", decision: { decision: "reduce", label: "No football", why: ["Ankle/hip stiffness 5/5"] },
    directives: [stop("ankle-flare", "Ankle/hip stiffness 5/5.")], planned: "football", checkin: { ...base, ankleHip: 5 }, today: WED, footballBlocked: true });
  assert.equal(blocked.type, "mobility");
  const noTemplate = dailySessionType({ archetypeId: "balanced", decision: null, planned: null, checkin: base, today: MON });
  assert.equal(noTemplate.type, null);
  assert.equal(noTemplate.status, "not-enough-data");
  assert.match(noTemplate.reason, /weekly template/);
});

/* ---------- Wake tomorrow ---------- */
test("wake: usual wake by default, early busy block pulls it earlier without breaking sleep need", () => {
  const plain = wakeTomorrow({ busyTomorrow: [], sleepNeedH: 8, usualWake: "07:00", bedtime: "22:45", tomorrow: "2026-10-20" });
  assert.equal(plain.time, "07:00");
  // First block 07:30, prep 60 min → 06:30. Bed 22:00 + 8 h need + 15 min latency = 06:15, so 06:30 keeps the need.
  const early = wakeTomorrow({ busyTomorrow: [{ start: 450, end: 540 }], sleepNeedH: 8, usualWake: "07:00", bedtime: "22:00", tomorrow: "2026-10-20" });
  assert.equal(early.time, "06:30");
  assert.equal(early.conflict, false);
  assert.match(early.reason, /first busy block starts 07:30/);
  assert.match(early.reason, /8 h sleep need/);
});

test("wake: high sleep debt protects the need; low debt may cut into it, with the numbers stated", () => {
  const args = { busyTomorrow: [{ start: 450, end: 540 }], sleepNeedH: 8, usualWake: "07:00", bedtime: "22:45", tomorrow: "2026-10-20" };
  const lowDebt = wakeTomorrow({ ...args, debtH: 0.5 });
  assert.equal(lowDebt.time, "06:30");
  assert.equal(lowDebt.cutIntoNeedMin, 30);
  assert.match(lowDebt.reason, /debt is low \(0\.5 h\)/);
  const highDebt = wakeTomorrow({ ...args, debtH: 2 });
  assert.equal(highDebt.time, "07:00", "wake stays at the earliest time that keeps 8 h from a 22:45 bedtime");
  assert.equal(highDebt.conflict, true);
  assert.match(highDebt.reason, /bedtime moves earlier/);
});

test("wake: weekend social jetlag is clamped under 1 h", () => {
  const sat = wakeTomorrow({ busyTomorrow: [], sleepNeedH: 8, usualWake: "09:00", weekdayWake: "07:00", bedtime: "23:45", tomorrow: SAT });
  assert.equal(sat.time, "08:00");
  assert.equal(sat.jetlagClamped, true);
  assert.match(sat.reason, /social jetlag under 1 h/);
  const modest = wakeTomorrow({ busyTomorrow: [], sleepNeedH: 8, usualWake: "07:30", weekdayWake: "07:00", bedtime: "23:00", tomorrow: SAT });
  assert.equal(modest.time, "07:30");
  assert.equal(modest.jetlagClamped, false);
});

test("wake: missing inputs give not-enough-data, never a fabricated time", () => {
  const noWake = wakeTomorrow({ sleepNeedH: 8 });
  assert.equal(noWake.status, "not-enough-data");
  assert.equal(noWake.time, null);
  assert.match(noWake.reason, /usual wake time/);
  const noNeed = wakeTomorrow({ usualWake: "07:00" });
  assert.equal(noNeed.status, "not-enough-data");
  assert.match(noNeed.reason, /sleep need/);
});

/* ---------- Coffee and dinner ---------- */
test("coffee: bedtime minus 8.8 h, an hour earlier with high debt or a below-range trend, numbers in the reason", () => {
  const plain = coffeeCutoff({ bedtime: "22:40", debtH: 0.4 });
  assert.equal(plain.time, "13:52");
  assert.match(plain.reason, /22:40 minus 8\.8 h/);
  assert.match(plain.reason, /not personalised/);
  const debt = coffeeCutoff({ bedtime: "22:40", debtH: 1.2 });
  assert.equal(debt.time, "12:52");
  assert.match(debt.reason, /sleep debt 1\.2 h/);
  const trend = coffeeCutoff({ bedtime: "22:40", debtH: 0, trend: { band: "below", avg7: 48, low: 55, high: 65 } });
  assert.equal(trend.time, "12:52");
  assert.match(trend.reason, /48 ms is below your 55–65 ms range/);
  assert.equal(coffeeCutoff({}).status, "not-enough-data");
  assert.equal(coffeeCutoff({}).time, null);
});

test("dinner: bedtime minus 3 h, with the football-evening exception", () => {
  const plain = dinnerFinish({ bedtime: "22:40" });
  assert.equal(plain.time, "19:40");
  assert.equal(plain.footballEvening, false);
  const fb = dinnerFinish({ bedtime: "22:40", footballAt: "19:00" });
  assert.equal(fb.footballEvening, true);
  assert.equal(fb.preMatchMeal, "16:30");
  assert.equal(fb.time, "17:00");
  assert.match(fb.reason, /Football at 19:00/);
  assert.match(fb.reason, /past the usual 19:40 finish/); // a 19:00 kick-off ends after the standard cut-off: light snack only
  const earlyFb = dinnerFinish({ bedtime: "23:40", footballAt: "17:30" });
  assert.match(earlyFb.reason, /finished by 20:40/);
});

/* ---------- Handstand ---------- */
test("handstand: the ladder has six rungs and progression reuses M8.2 (top of range, 2 sessions running)", () => {
  const ladder = EXERCISES.filter((e) => e.pattern === "handstand").sort((a, b) => a.rung - b.rung);
  assert.deepEqual(ladder.map((e) => e.name), [
    "Wrist prep and weight shifts", "Shoulder plank, hollow and protracted", "Chest-to-wall handstand",
    "Kick-up to wall, controlled landing", "Short freestanding hold", "Freestanding hold",
  ]);
  assert.ok(ladder.every((e) => e.unit === "s"));
  const logged = [
    { date: MON, workout: { dayType: "full-a", exercises: [{ id: "handstand-3", rung: 3, reps: [30, 30, 30], last: "right" }] } },
    { date: shiftKey(MON, 1), workout: { dayType: "full-b", exercises: [{ id: "handstand-3", rung: 3, reps: [32, 30, 30], last: "right" }] } },
  ];
  assert.equal(nextRung(logged, "handstand").rung, 4);
  const progress = handstandProgress(logged, WED);
  assert.equal(progress.rung, 4);
  assert.equal(progress.bestHoldSec, 32);
  assert.equal(progress.sessionsThisWeek, 2);
  assert.match(progress.criterion, /Hold 20 s on every set in 2 sessions running/);
  const oneSession = handstandProgress([logged[0]], WED);
  assert.equal(oneSession.rung, 3, "one qualifying session is not enough to move up");
});

test("handstand: no skill block on reduce/recover days, rest days, or with sore shoulders", () => {
  const strength = { type: "strength", checkin: base, today: MON };
  assert.equal(handstandBlock({ ...strength, decision: asPlanned }).included, true);
  assert.equal(handstandBlock({ ...strength, decision: asPlanned }).minutes, 5);
  assert.equal(handstandBlock({ ...strength, decision: { decision: "reduce", why: ["HRV low"] } }).included, false);
  assert.equal(handstandBlock({ ...strength, decision: { decision: "recover", why: ["RHR up"] } }).included, false);
  assert.equal(handstandBlock({ type: "rest", decision: asPlanned, checkin: base, today: MON }).included, false);
  assert.equal(handstandBlock({ type: "endurance", decision: asPlanned, checkin: base, today: MON }).included, false);
  const sore = handstandBlock({ ...strength, decision: asPlanned, checkin: { ...base, upper: 4 } });
  assert.equal(sore.included, false);
  assert.match(sore.reason, /Upper-body soreness 4\/5/);
  const mobility = handstandBlock({ type: "mobility", decision: asPlanned, checkin: base, today: MON });
  assert.equal(mobility.included, true);
  assert.equal(mobility.minutes, 8);
});

test("handstand: sessions carry the skill block inside the time budget; reduce and sore shoulders drop it", () => {
  const s = buildSession({ dayType: "full-a", archetypeId: "high", profile, checkin: base, today: MON });
  assert.equal(s.skill.exercise.id, "handstand-1");
  assert.ok(s.minutes <= 30);
  assert.equal(buildSession({ dayType: "full-a", archetypeId: "high", profile, checkin: base, today: MON, decision: { decision: "reduce" } }).skill, null);
  assert.equal(buildSession({ dayType: "full-a", archetypeId: "high", profile, checkin: { ...base, upper: 5 }, today: MON }).skill, null);
  assert.equal(buildSession({ dayType: "full-a", archetypeId: "restore", profile, checkin: base, today: MON }).skill, null);
});

/* ---------- Progress data and missing data ---------- */
test("progress: mobility week and football progress report not-enough-data until their sources exist", () => {
  assert.equal(mobilityWeek([], MON).status, "not-enough-data");
  const week1 = [
    { date: MON, drillsDone: 5, extrasDone: { balance: { id: "balance-2", rung: 2 } } },
    { date: shiftKey(MON, 1), drillsDone: 4 }, // drills without balance do not count
    { date: shiftKey(MON, 2), drillsDone: 6, extrasDone: { balance: { id: "balance-2", rung: 2 } } },
  ];
  const m = mobilityWeek(week1, WED);
  assert.equal(m.days, 2);
  assert.equal(m.trackedDays, 3);
  assert.match(m.reason, /2 of 5 target days/);

  const fb = footballProgress([{ date: shiftKey(MON, -2), session: { type: "football", auto: true } }], MON, { learned: {} });
  assert.equal(fb.status, "not-enough-data");
  assert.equal(fb.matchesLogged, 1);
  assert.match(fb.progress, /0\/4 matches/);
  assert.equal(fb.returnCriteria.status, "not-enough-data");
  const learned = footballProgress([], MON, { learned: { footballRecoveryH: 60, footballN: 5 } });
  assert.equal(learned.recoveryH, 60);
  assert.match(learned.progress, /about 60 h, from 5 matches/);

  const hs = handstandProgress([], MON);
  assert.equal(hs.status, "not-enough-data");
  assert.equal(hs.bestHoldSec, null);
  assert.match(hs.progress, /0 handstand sessions logged/);
});

test("missing data: without a profile every time is not-enough-data, and the train answer still uses the safety rules", () => {
  const d = dailyDirectives({ archetypeId: "restore", score: 38, decision: asPlanned, checkin: base, history: [], today: MON });
  assert.equal(d.train.type, "mobility");
  for (const k of ["coffee", "dinner", "bedtime", "wake"]) {
    assert.equal(d[k].status, "not-enough-data", k);
    assert.equal(d[k].time, null, k);
  }
  assert.equal(DAILY.prepMin, 60);
});

/* ---------- planDay integration ---------- */
test("planDay: the five answers agree with each other and with the session", () => {
  const d = planDay({ checkin: base, history: hist(12), today: MON, profile });
  assert.equal(d.daily.train.type, "strength");
  assert.equal(d.daily.wake.time, "07:00");
  assert.equal(d.daily.bedtime.time, d.brief.bedtime.time);
  assert.equal(d.brief.cutoffs.coffee, d.daily.coffee.time);
  assert.equal(d.brief.cutoffs.lastMeal, d.daily.dinner.standardTime);
  assert.ok(d.session.skill, "strength session opens with the handstand block");
  assert.equal(d.daily.handstand.block.included, true);
  assert.equal(d.daily.handstand.progress.status, "not-enough-data");
  const block = d.schedule.find((i) => i.slot === "training");
  assert.match(block.detail, /Handstand skill 5 min first/);
});

test("planDay: an early first block tomorrow pulls wake and bedtime earlier together", () => {
  const early = planDay({ checkin: { ...base, busyTomorrow: [{ start: 450, end: 540 }] }, history: hist(12), today: MON, profile });
  const plain = planDay({ checkin: base, history: hist(12), today: MON, profile });
  assert.equal(early.daily.wake.time, "06:30");
  assert.ok(early.daily.bedtime.time < plain.daily.bedtime.time, `${early.daily.bedtime.time} should precede ${plain.daily.bedtime.time}`);
  assert.match(early.daily.bedtime.reason, /wake 06:30/);
});

test("planDay: a low-HRV morning gives mobility with no handstand block, and the record carries the directives", () => {
  const d = planDay({ checkin: { ...base, hrv: 38 }, history: hist(12), today: MON, profile });
  assert.equal(d.daily.train.type, "mobility");
  assert.equal(d.daily.handstand.block.included, false);
  const record = buildDecision({ plan: d, checkin: { ...base, hrv: 38 }, today: MON, source: "test", now: Date.UTC(2026, 9, 19, 7, 0) });
  assert.equal(record.engine, ENGINE_VERSION);
  assert.match(ENGINE_VERSION, /nhip/);
  assert.equal(record.daily.train.type, "mobility");
  assert.ok(record.daily.coffee.time);
  assert.match(record.daily.wakeTomorrow.reason, /usual wake 07:00/);
  assert.equal(record.daily.handstand.rung, 1);
});

test("planDay: day before football keeps the M8.1 leg rule (no Nordic, one leg round fewer)", () => {
  const tueFootball = { ...profile, template: { ...week, tue: "football" } };
  const d = planDay({ checkin: base, history: hist(12), today: MON, profile: tueFootball });
  assert.equal(d.daily.train.type, "strength");
  assert.match(d.daily.train.reason, /Football tomorrow/);
  assert.ok(d.session.blocks.every((b) => b.pair.every((p) => p.pattern !== "nordic")));
  const legBlock = d.session.blocks.find((b) => b.pair.some((p) => p.pattern === "squat"));
  assert.ok(legBlock.rounds < 3, "leg work loses a round the day before football");
});
