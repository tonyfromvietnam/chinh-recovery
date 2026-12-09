/* M11 - Analysis: turn the strap's data into findings and actions.
   Pure functions over history. Every conclusion states its number and waits for its gate:
   tags need 8 days with and 8 without (the M5 rule), drivers need 14 pairs, the predictive
   check needs 20 logged sessions. Missing data is unknown, never 0 and never "no". */
import { isNum, mean, stdev, median, round1, shiftKey, toMin, fromMin, eveningMin, isHHMM, welch, spearman, clamp, linregress } from "./util.js";
import { usableForLearning } from "./confidence.js";
import { busyMinutes } from "./calendar.js";
import { hrLoad } from "./strap.js";
import { exerciseById, targetReps } from "./exercises.js";
import { TARGETS } from "./brief.js";
import { baselineMap, outcomeAfter, OUTCOMES, LEARNING } from "./learning.js";
import { calculateRecovery, computeBaselines, measuredScoreParts } from "../engine.js";

export const ANALYSIS = {
  windowDays: 90,
  tagMinEach: LEARNING.tagMinEach,
  busyDayMin: 360,
  irregularBedMin: 45,
  irregularBedRefNights: 7,
  shortSleepH: 7,
  hotDayC: 26,
  travelBlockMin: 480,
  hardLoadMin: 120,
  driverMinPairs: 14,
  driverStrongR: 0.5,
  driverModerateR: 0.3,
  driverWeakR: 0.15,
  sleepLedgerDays: 14,
  sleepDebtFindingH: 3,
  bedtimeBinMin: 30,
  bedtimeBinMinNights: 4,
  consistencyDays: 14,
  consistencyMinNights: 7,
  kineticsMinEvents: 3,
  kineticsLookaheadDays: 7,
  kineticsHrvZ: -0.5,
  kineticsLoadPercentile: 0.75,
  kineticsLoadMinDays: 8,
  predictiveMinSessions: 20,
  auditMinPerType: 10,
  digestMaxFindings: 5,
  forecastMinNights: 7, // nights with sleep + HRV before tomorrow can be forecast
  forecastSolidNights: 21, // below this the forecast is labelled preliminary
  forecastMinRangeHalf: 2, // score range is at least this wide either side
  forecastHrvRange: [15, 220],
  forecastRhrRange: [35, 95],
  forecastSleepRangeH: [3, 12],
};

const byDateMap = (history) => new Map(history.map((h) => [h.date, h]));
const inWindow = (history, today, days = ANALYSIS.windowDays) =>
  history.filter((h) => h.date > shiftKey(today, -days) && h.date < today && usableForLearning(h));

/* ---------- Session quality and effort from the workout log (M8.2) ----------
   Quality 0..1: half from hitting the top of the rep target on every set, half from the
   last-set feel (easy 2, right 1, failed 0). Effort 0..1: the feel reversed (failed = hardest). */
const FEEL = { easy: 2, right: 1, failed: 0 };

export function sessionQuality(day) {
  const exs = (day?.workout?.exercises || []).filter((e) => Array.isArray(e.reps) && e.reps.length);
  if (!exs.length) return null;
  const hits = [], feels = [];
  for (const e of exs) {
    const ex = exerciseById(e.id);
    if (ex) {
      const hi = ex.unit === "reps" ? targetReps(ex)[1] : ex.reps[1];
      if (isNum(hi)) hits.push(e.reps.every((r) => r >= hi) ? 1 : 0);
    }
    if (e.last in FEEL) feels.push(FEEL[e.last] / 2);
  }
  const parts = [];
  if (hits.length) parts.push(mean(hits));
  if (feels.length) parts.push(mean(feels));
  return parts.length ? round1(mean(parts) * 100) / 100 : null;
}

export function sessionEffort(day) {
  const feels = (day?.workout?.exercises || []).map((e) => FEEL[e.last]).filter(isNum);
  return feels.length ? round1((1 - mean(feels) / 2) * 100) / 100 : null;
}

const dayLoad = (day) => (day && Array.isArray(day.hrZones) ? hrLoad(day.hrZones) : null);
const isFootballDay = (day) => !!day && (day.session?.type === "football" || isHHMM(day.footballAt));

function isHardDay(day) {
  const load = dayLoad(day);
  if (isNum(load)) return load >= ANALYSIS.hardLoadMin;
  const exs = day?.workout?.exercises || [];
  if (exs.length) return exs.some((e) => e.last === "failed") || (isNum(day.workout.minutes) && day.workout.minutes >= 40);
  return null; // no load and no log: unknown, not easy
}

/* ---------- Passive tags ----------
   A tag describes exposure day D; outcomes are read on the mornings after D (M5 convention).
   Each tag returns true, false, or null when the day cannot tell (missing data is not "no"). */
export const ANALYSIS_TAG_LABELS = {
  "football": "Football day",
  "hard-session": "Hard session day",
  "busy-day": "Busy day (6 h+ booked)",
  "irregular-bed": "Bedtime off rhythm (45 min+)",
  "short-sleep": "Short night (under 7 h)",
  "hot-day": "Hot day (26 °C+)",
  "travel-day": "Likely travel day",
};

function bedtimeOfNightEnding(day) {
  return isHHMM(day?.bedTime) ? eveningMin(day.bedTime) : null;
}

export function analysisTag(tag, day, byDate) {
  if (!day) return null;
  const next = byDate.get(shiftKey(day.date, 1));
  switch (tag) {
    case "football": {
      if (isFootballDay(day)) return true;
      return day.session || day.workout || day.footballAt !== undefined ? false : null;
    }
    case "hard-session": return isHardDay(day);
    case "busy-day": return Array.isArray(day.busy) ? busyMinutes(day.busy) >= ANALYSIS.busyDayMin : null;
    case "irregular-bed": {
      const bed = bedtimeOfNightEnding(next);
      if (bed == null) return null;
      const ref = [];
      for (let k = 0; k < ANALYSIS.irregularBedRefNights; k++) {
        const b = bedtimeOfNightEnding(byDate.get(shiftKey(day.date, -k)));
        if (b != null) ref.push(b);
      }
      if (ref.length < 4) return null;
      return Math.abs(bed - mean(ref)) >= ANALYSIS.irregularBedMin;
    }
    case "short-sleep": return isNum(next?.sleepHours) ? next.sleepHours < ANALYSIS.shortSleepH : null;
    case "hot-day": return isNum(day.weatherMaxC) ? day.weatherMaxC >= ANALYSIS.hotDayC : null;
    case "travel-day": {
      const noStrap = !isNum(day.hrv) && !isNum(day.rhr) && !isNum(day.sleepHours);
      if (!noStrap) return false;
      if (!Array.isArray(day.busy) || !day.busy.length) return null;
      const longest = Math.max(...day.busy.map((b) => b.end - b.start));
      return longest >= ANALYSIS.travelBlockMin;
    }
    default: return null;
  }
}

export function analysisTags(day, byDate) {
  return Object.fromEntries(Object.keys(ANALYSIS_TAG_LABELS).map((t) => [t, analysisTag(t, day, byDate)]));
}

function tagVerdict(stat, nWith, nWithout, higherBetter) {
  if (nWith < ANALYSIS.tagMinEach || nWithout < ANALYSIS.tagMinEach || !stat) return "not enough data";
  const [lo, hi] = stat.ci;
  if (lo <= 0 && hi >= 0) return "no clear effect";
  return (stat.diff > 0) === higherBetter ? "helps" : "hurts";
}

/* Effect of each passive tag on next-morning HRV %, resting HR and score (Welch CI, 8/8 gate) */
export function passiveTagEffects(history, today, { bmap = null } = {}) {
  const byDate = byDateMap(history);
  const bm = bmap || baselineMap(history);
  const days = inWindow(history, today);
  const outcomes = ["nextHrvPct", "nextRhr", "nextScore"];
  return Object.keys(ANALYSIS_TAG_LABELS).map((tag) => {
    const tagged = days.map((d) => ({ d, v: analysisTag(tag, d, byDate) })).filter((x) => x.v != null);
    const per = {};
    for (const oc of outcomes) {
      const withV = [], without = [];
      for (const { d, v } of tagged) {
        const out = outcomeAfter(oc, d.date, byDate, bm, 1);
        if (!isNum(out)) continue;
        (v ? withV : without).push(out);
      }
      const stat = welch(withV, without);
      per[oc] = {
        nWith: withV.length, nWithout: without.length,
        diff: stat ? round1(stat.diff) : null,
        ci95: stat ? stat.ci.map(round1) : null,
        verdict: tagVerdict(stat, withV.length, without.length, OUTCOMES[oc].higherBetter),
      };
    }
    const main = per.nextHrvPct;
    return {
      tag, label: ANALYSIS_TAG_LABELS[tag], outcomes: per,
      nWith: main.nWith, nWithout: main.nWithout, needed: ANALYSIS.tagMinEach,
      verdict: main.verdict,
      progress: `${Math.min(main.nWith, ANALYSIS.tagMinEach)}/${ANALYSIS.tagMinEach} with · ${Math.min(main.nWithout, ANALYSIS.tagMinEach)}/${ANALYSIS.tagMinEach} without`,
    };
  }).sort((a, b) => {
    const order = { hurts: 0, helps: 1, "no clear effect": 2, "not enough data": 3 };
    return order[a.verdict] - order[b.verdict] || Math.abs(b.outcomes.nextHrvPct.diff ?? 0) - Math.abs(a.outcomes.nextHrvPct.diff ?? 0);
  });
}

/* ---------- Driver ranking (Spearman) ---------- */
function sleepMidpointOfNightEnding(day) {
  const bed = bedtimeOfNightEnding(day);
  const wake = isHHMM(day?.wakeTime) ? toMin(day.wakeTime) + 1440 : null;
  if (bed == null || wake == null || wake - bed < 180 || wake - bed > 840) return null;
  return Math.round((bed + wake) / 2 - 1440);
}

const DRIVERS = {
  sleepHours: { label: "Sleep hours", unit: "h", next: (d, byDate) => byDate.get(shiftKey(d.date, 1))?.sleepHours ?? null, same: (d) => d.sleepHours ?? null },
  bedtime: { label: "Bedtime", unit: "min", next: (d, byDate) => bedtimeOfNightEnding(byDate.get(shiftKey(d.date, 1))), same: (d) => bedtimeOfNightEnding(d) },
  sleepMidpoint: { label: "Sleep midpoint", unit: "min", next: (d, byDate) => sleepMidpointOfNightEnding(byDate.get(shiftKey(d.date, 1))), same: (d) => sleepMidpointOfNightEnding(d) },
  hrLoad: { label: "HR load the day before", unit: "TRIMP", next: (d) => dayLoad(d), same: (d, byDate) => dayLoad(byDate.get(shiftKey(d.date, -1))) },
  steps: { label: "Steps the day before", unit: "steps", next: (d) => d.steps ?? null, same: (d, byDate) => byDate.get(shiftKey(d.date, -1))?.steps ?? null },
  busyMinutes: { label: "Busy minutes", unit: "min", next: (d) => (Array.isArray(d.busy) ? busyMinutes(d.busy) : null), same: (d) => (Array.isArray(d.busy) ? busyMinutes(d.busy) : null) },
  sessionEffort: { label: "Session effort", unit: "/1", next: (d) => sessionEffort(d), same: null },
};

function strengthOf(r) {
  const a = Math.abs(r);
  return a >= ANALYSIS.driverStrongR ? "strong" : a >= ANALYSIS.driverModerateR ? "moderate" : a >= ANALYSIS.driverWeakR ? "weak" : "negligible";
}

export function driverRanking(history, today, { bmap = null } = {}) {
  const byDate = byDateMap(history);
  const bm = bmap || baselineMap(history);
  const days = inWindow(history, today);
  const ranked = [], pending = [];
  const jobs = [
    { outcome: "nextHrvPct", label: "Next-morning HRV", align: "next", get: (d) => outcomeAfter("nextHrvPct", d.date, byDate, bm, 1) },
    { outcome: "nextScore", label: "Next-morning score", align: "next", get: (d) => outcomeAfter("nextScore", d.date, byDate, bm, 1) },
    { outcome: "sessionQuality", label: "Session quality", align: "same", get: (d) => sessionQuality(d) },
  ];
  for (const job of jobs) {
    for (const [key, drv] of Object.entries(DRIVERS)) {
      const pick = drv[job.align];
      if (!pick) continue;
      const xs = [], ys = [];
      for (const d of days) {
        const x = pick(d, byDate), y = job.get(d);
        if (isNum(x) && isNum(y)) { xs.push(x); ys.push(y); }
      }
      const row = { driver: key, driverLabel: drv.label, outcome: job.outcome, outcomeLabel: job.label, n: xs.length, needed: ANALYSIS.driverMinPairs };
      if (xs.length < ANALYSIS.driverMinPairs) { pending.push(row); continue; }
      const r = spearman(xs, ys);
      ranked.push({ ...row, r: r == null ? null : round1(r * 100) / 100, strength: strengthOf(r ?? 0) });
    }
  }
  ranked.sort((a, b) => Math.abs(b.r ?? 0) - Math.abs(a.r ?? 0));
  pending.sort((a, b) => b.n - a.n);
  return { ranked, pending };
}

/* ---------- Sleep analytics ---------- */
export function sleepDebtLedger(history, today, needH) {
  const need = isNum(needH) && needH > 0 ? needH : 8;
  const from = shiftKey(today, -(ANALYSIS.sleepLedgerDays - 1));
  const nights = history
    .filter((h) => h.date >= from && h.date <= today && isNum(h.sleepHours) && usableForLearning(h))
    .sort((a, b) => a.date.localeCompare(b.date));
  let debt = 0, shortfall = 0, surplus = 0;
  const ledger = nights.map((n) => {
    const balance = round1(n.sleepHours - need);
    if (balance < 0) shortfall += -balance; else surplus += balance;
    debt = Math.max(0, round1(debt - balance));
    return { date: n.date, sleepHours: n.sleepHours, balance, debtAfter: debt };
  });
  return {
    needH: need, nights: nights.length, needed: ANALYSIS.sleepLedgerDays,
    debtH: round1(debt), shortfallH: round1(shortfall), surplusH: round1(surplus),
    avgH: nights.length ? round1(mean(nights.map((n) => n.sleepHours))) : null,
    ledger,
  };
}

export function bestBedtimeWindow(history, today, { bmap = null } = {}) {
  const bm = bmap || baselineMap(history);
  const bins = new Map();
  for (const d of inWindow(history, today)) {
    const bed = bedtimeOfNightEnding(d);
    const b = bm.get(d.date);
    if (bed == null || !b || !isNum(d.hrv)) continue;
    const start = Math.floor(bed / ANALYSIS.bedtimeBinMin) * ANALYSIS.bedtimeBinMin;
    const pct = round1((d.hrv / b.hrvMean - 1) * 100);
    if (!bins.has(start)) bins.set(start, []);
    bins.get(start).push(pct);
  }
  const rows = [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([start, xs]) => ({
    start, label: `${fromMin(start)}-${fromMin(start + ANALYSIS.bedtimeBinMin)}`,
    n: xs.length, meanHrvPct: round1(mean(xs)), ready: xs.length >= ANALYSIS.bedtimeBinMinNights,
  }));
  const ready = rows.filter((r) => r.ready);
  const best = ready.length ? ready.reduce((a, b) => (b.meanHrvPct > a.meanHrvPct ? b : a)) : null;
  const beds = inWindow(history, today).map(bedtimeOfNightEnding).filter(isNum);
  return {
    bins: rows, best, needed: ANALYSIS.bedtimeBinMinNights,
    currentAvgBed: beds.length ? fromMin(mean(beds)) : null,
    nights: beds.length,
  };
}

export function sleepConsistency(history, today) {
  const from = shiftKey(today, -(ANALYSIS.consistencyDays - 1));
  const days = history.filter((h) => h.date >= from && h.date <= today && usableForLearning(h));
  const beds = days.map(bedtimeOfNightEnding).filter(isNum);
  const wakes = days.map((d) => (isHHMM(d.wakeTime) ? toMin(d.wakeTime) : null)).filter(isNum);
  const ready = beds.length >= ANALYSIS.consistencyMinNights && wakes.length >= ANALYSIS.consistencyMinNights;
  return {
    ready, nBed: beds.length, nWake: wakes.length, needed: ANALYSIS.consistencyMinNights,
    bedSdMin: ready ? Math.round(stdev(beds)) : null,
    wakeSdMin: ready ? Math.round(stdev(wakes)) : null,
    avgBed: beds.length ? fromMin(mean(beds)) : null,
    avgWake: wakes.length ? fromMin(mean(wakes)) : null,
  };
}

/* ---------- Recovery kinetics ---------- */
export function recoveryKinetics(history, today, { bmap = null } = {}) {
  const bm = bmap || baselineMap(history);
  const byDate = byDateMap(history);
  const days = inWindow(history, today);
  const loads = days.map(dayLoad).filter(isNum).sort((a, b) => a - b);
  const p75 = loads.length >= ANALYSIS.kineticsLoadMinDays
    ? loads[Math.min(loads.length - 1, Math.floor(ANALYSIS.kineticsLoadPercentile * loads.length))] : null;
  const events = [];
  for (const d of days) {
    const hard = isFootballDay(d) || (p75 != null && isNum(dayLoad(d)) && dayLoad(d) >= p75);
    const b = bm.get(d.date);
    if (!hard || !b) continue;
    let recoveredIn = null;
    for (let k = 1; k <= ANALYSIS.kineticsLookaheadDays; k++) {
      const next = byDate.get(shiftKey(d.date, k));
      if (!next || !usableForLearning(next) || !isNum(next.hrv) || next.hrv <= 0) continue;
      const z = (Math.log(next.hrv) - b.lnMean) / b.lnSd;
      if (z >= ANALYSIS.kineticsHrvZ) { recoveredIn = k; break; }
    }
    events.push({ date: d.date, kind: isFootballDay(d) ? "football" : "hard load", recoveredIn });
  }
  const done = events.filter((e) => e.recoveredIn != null).map((e) => e.recoveredIn);
  const ready = done.length >= ANALYSIS.kineticsMinEvents;
  return {
    ready, events: events.length, recovered: done.length, censored: events.length - done.length,
    needed: ANALYSIS.kineticsMinEvents, loadThreshold: p75,
    medianDays: ready ? median(done) : null,
    minDays: ready ? Math.min(...done) : null,
    maxDays: ready ? Math.max(...done) : null,
    list: events,
  };
}

/* ---------- Predictive check: which score part predicts a good session ---------- */
export function predictiveCheck(history, today, { bmap = null, sleepNeedH = null } = {}) {
  const bm = bmap || baselineMap(history);
  const rows = [];
  for (const d of inWindow(history, today)) {
    const quality = sessionQuality(d);
    const b = bm.get(d.date)?.full;
    if (quality == null || !b || d.ratedOn !== d.date || d.scoreEstimated) continue;
    const res = calculateRecovery(
      { sleepHours: d.sleepHours, sleepQuality: d.sleepQuality, hrv: d.hrv, rhr: d.rhr, upper: d.upper, lower: d.lower, ankleHip: d.ankleHip, energy: d.energy },
      b, { sleepNeedH: sleepNeedH ?? undefined, today: d.date });
    rows.push({ date: d.date, quality, parts: Object.fromEntries(res.parts.map((p) => [p.key, p.value])) });
  }
  const n = rows.length;
  const ready = n >= ANALYSIS.predictiveMinSessions;
  const parts = ["sleep", "autonomic", "soreness", "mental"].map((key) => {
    const xs = rows.map((r) => r.parts[key]).filter(isNum);
    const ys = rows.filter((r) => isNum(r.parts[key])).map((r) => r.quality);
    const r = ready && xs.length >= 3 ? spearman(xs, ys) : null;
    return { key, n: xs.length, r: r == null ? null : round1(r * 100) / 100, strength: r == null ? null : strengthOf(r) };
  });
  const strongest = ready ? parts.filter((p) => p.r != null).sort((a, b) => Math.abs(b.r) - Math.abs(a.r))[0] ?? null : null;
  return { ready, n, needed: ANALYSIS.predictiveMinSessions, parts, strongest };
}

/* ---------- Advice audit: did the morning call match the evening log ---------- */
const AUDIT_RULES = {
  push: { label: "Push", agree: (q) => q != null && q >= 0.6 },
  "as-planned": { label: "As planned", agree: (q) => q != null && q >= 0.5 },
  cap: { label: "Cap", agree: (q) => q != null && q >= 0.4 },
  reduce: { label: "Reduce", agree: (q, day) => q == null ? !isHardDay(day) : q >= 0.4 },
  recover: { label: "Recover", agree: (q, day) => q == null && !isHardDay(day) },
};

export function adviceAudit(history, today) {
  const days = inWindow(history, today).filter((d) => d.decision && AUDIT_RULES[d.decision]);
  const byType = Object.entries(AUDIT_RULES).map(([key, rule]) => {
    const mine = days.filter((d) => d.decision === key);
    const judged = mine.filter((d) => sessionQuality(d) != null || key === "reduce" || key === "recover");
    const agree = judged.filter((d) => rule.agree(sessionQuality(d), d)).length;
    const ready = judged.length >= ANALYSIS.auditMinPerType;
    return {
      decision: key, label: rule.label, n: judged.length, needed: ANALYSIS.auditMinPerType,
      agree, agreeRate: ready ? Math.round((agree / judged.length) * 100) : null, ready,
    };
  });
  const totalJudged = byType.reduce((s, t) => s + t.n, 0);
  return { byType, totalJudged, recording: days.length > 0 };
}

/* ---------- Weekly digest: findings with numbers, actions tied to the directives ---------- */
export function weeklyDigest(history, today, { bmap = null, sleepNeedH = null } = {}) {
  const bm = bmap || baselineMap(history);
  const tags = passiveTagEffects(history, today, { bmap: bm });
  const drivers = driverRanking(history, today, { bmap: bm });
  const debt = sleepDebtLedger(history, today, sleepNeedH);
  const window_ = bestBedtimeWindow(history, today, { bmap: bm });
  const consistency = sleepConsistency(history, today);
  const kinetics = recoveryKinetics(history, today, { bmap: bm });
  const predictive = predictiveCheck(history, today, { bmap: bm, sleepNeedH });
  const audit = adviceAudit(history, today);

  const findings = [];
  if (debt.nights >= 7 && debt.debtH >= ANALYSIS.sleepDebtFindingH) {
    findings.push({
      title: "Sleep debt is building",
      finding: `${debt.debtH} h of debt over the last ${debt.nights} nights (average ${debt.avgH} h against a ${debt.needH} h need).`,
      action: "Move bedtime 30 min earlier for the next 3 nights and keep the coffee cutoff where it is; debt above 3 h is where next-day HRV usually dips.",
    });
  }
  const topDriver = drivers.ranked.find((r) => Math.abs(r.r ?? 0) >= ANALYSIS.driverModerateR);
  if (topDriver) {
    findings.push({
      title: `${topDriver.driverLabel} drives ${topDriver.outcomeLabel.toLowerCase()}`,
      finding: `Spearman r = ${topDriver.r} over ${topDriver.n} days (${topDriver.strength}).`,
      action: topDriver.driver === "sleepHours" || topDriver.driver === "bedtime" || topDriver.driver === "sleepMidpoint"
        ? "Protect the sleep window first: dinner done by bedtime minus 3 h, lights out inside your best window."
        : topDriver.driver === "busyMinutes"
          ? "On 6 h+ busy days, cap training at Zone 2 and keep the coffee cutoff strict."
          : "Space hard days at least 48 h apart and watch the next-morning HRV before adding load.",
    });
  }
  for (const t of tags.filter((x) => x.verdict === "hurts" || x.verdict === "helps").slice(0, 2)) {
    const o = t.outcomes.nextHrvPct;
    findings.push({
      title: `${t.label} ${t.verdict === "hurts" ? "costs you" : "helps you"}`,
      finding: `Next-morning HRV ${o.diff > 0 ? "+" : ""}${o.diff} % (95 % CI ${o.ci95[0]} to ${o.ci95[1]}), ${o.nWith} days with, ${o.nWithout} without.`,
      action: t.tag === "busy-day" ? "Treat busy days as cap days: Zone 2 or mobility, dinner earlier."
        : t.tag === "football" ? "Keep the day after football easy; heavy legs wait until HRV is back in range."
        : t.tag === "irregular-bed" || t.tag === "short-sleep" ? "Anchor bedtime within 30 min of your usual time, even at weekends."
        : t.tag === "hot-day" ? "On hot days train early or indoors and add electrolytes."
        : "Plan the next day lighter after this pattern.",
    });
  }
  if (window_.best && window_.currentAvgBed) {
    const bestMid = window_.best.start + ANALYSIS.bedtimeBinMin / 2;
    const avgMin = eveningMin(window_.currentAvgBed);
    if (Math.abs(bestMid - avgMin) >= 30) {
      findings.push({
        title: "Your best bedtime window is earlier than your habit",
        finding: `Bed ${window_.best.label} averages HRV ${window_.best.meanHrvPct > 0 ? "+" : ""}${window_.best.meanHrvPct} % over ${window_.best.n} nights; your average bedtime is ${window_.currentAvgBed}.`,
        action: `Aim for lights out inside ${window_.best.label} this week and let the wake time follow.`,
      });
    }
  }
  if (kinetics.ready && kinetics.medianDays >= 3) {
    findings.push({
      title: "Recovery after hard days takes days, not hours",
      finding: `HRV is back in range after a median of ${kinetics.medianDays} days (${kinetics.minDays}-${kinetics.maxDays}) across ${kinetics.recovered} hard days.`,
      action: "Keep two easy days after football or a top-quartile load day before the next hard session.",
    });
  }
  if (predictive.ready && predictive.strongest) {
    const names = { sleep: "Sleep", autonomic: "HRV and resting HR", soreness: "Soreness", mental: "Mental energy" };
    findings.push({
      title: `${names[predictive.strongest.key]} predicts your good sessions best`,
      finding: `Correlation r = ${predictive.strongest.r} with session quality over ${predictive.n} logged sessions.`,
      action: "Weight that signal most when you decide to push or cap; the score weights stay unchanged until you say so.",
    });
  }
  const weakAudit = audit.byType.find((t) => t.ready && t.agreeRate < 60);
  if (weakAudit) {
    findings.push({
      title: `"${weakAudit.label}" calls often miss`,
      finding: `Only ${weakAudit.agreeRate} % of ${weakAudit.n} ${weakAudit.label.toLowerCase()} mornings matched the evening log.`,
      action: "Treat that call with suspicion for now: check soreness and the 7-day HRV trend before following it.",
    });
  }
  if (consistency.ready && (consistency.bedSdMin >= 45 || consistency.wakeSdMin >= 45)) {
    findings.push({
      title: "Your sleep timing wanders",
      finding: `Bedtime varies by ${consistency.bedSdMin} min and wake time by ${consistency.wakeSdMin} min (SD, last ${ANALYSIS.consistencyDays} days).`,
      action: "Fix the wake time first; bedtime follows within a few days and social jetlag drops under 1 h.",
    });
  }

  const progress = [];
  if (!findings.length) {
    const nearTag = [...tags].sort((a, b) => (b.nWith + b.nWithout) - (a.nWith + a.nWithout))[0];
    if (nearTag) progress.push(`Tag effects: closest is "${nearTag.label}" at ${nearTag.progress}.`);
    const nearDriver = drivers.pending[0];
    if (nearDriver) progress.push(`Drivers: "${nearDriver.driverLabel}" has ${nearDriver.n}/${nearDriver.needed} day pairs.`);
    progress.push(`Sleep debt ledger: ${debt.nights}/${debt.needed} nights recorded.`);
    progress.push(`Recovery kinetics: ${kinetics.recovered}/${kinetics.needed} recovered hard days.`);
    progress.push(`Predictive check: ${predictive.n}/${predictive.needed} logged sessions.`);
    progress.push(audit.recording ? `Advice audit: ${audit.totalJudged} judged mornings so far.` : "Advice audit: morning decisions start being recorded with this version.");
  }
  return { findings: findings.slice(0, ANALYSIS.digestMaxFindings), progress, generatedFor: today };
}

/* ---------- Forecast (M12): tomorrow morning from tonight's bedtime ----------
   Least-squares lines of HRV and resting HR on sleep hours, fitted on the owner's own nights.
   Tomorrow's score uses the measured-parts scoring (sleep + HRV/RHR, as in M10.1) against
   tomorrow's baselines, so a forecast is scored exactly like an estimated past day. The score
   range comes from the HRV fit's residual spread. Below the gate it reports progress only. */
export function sleepRegression(history, today) {
  const nights = history.filter((h) => h.date <= today && h.date > shiftKey(today, -ANALYSIS.windowDays) && usableForLearning(h));
  const fit = (key, ok) => {
    const pairs = nights.filter((h) => isNum(h.sleepHours) && ok(h));
    const xs = pairs.map((h) => h.sleepHours), ys = pairs.map((h) => h[key]);
    const reg = linregress(xs, ys);
    return reg ? { ...reg, slope: round1(reg.slope * 100) / 100, r: round1(reg.r * 100) / 100 } : null;
  };
  return {
    hrv: fit("hrv", (h) => h.hrv > 0),
    rhr: fit("rhr", (h) => isNum(h.rhr)),
    nights: nights.filter((h) => isNum(h.sleepHours) && h.hrv > 0).length,
  };
}

export function forecastTomorrow(history, today, { bedtimeMin = null, wakeMin = null, baselines = null, sleepNeedH = null } = {}) {
  const model = sleepRegression(history, today);
  const n = model.hrv?.n ?? model.nights;
  if (!model.hrv || n < ANALYSIS.forecastMinNights) {
    return { status: "not-enough-data", n, needed: ANALYSIS.forecastMinNights,
      progress: `${n}/${ANALYSIS.forecastMinNights} nights with sleep and HRV recorded.` };
  }
  if (!isNum(bedtimeMin) || !isNum(wakeMin)) {
    return { status: "not-enough-data", n, needed: ANALYSIS.forecastMinNights, missing: ["bedtime", "wake"],
      progress: "Tonight's bedtime and tomorrow's wake time are needed." };
  }
  const bedE = bedtimeMin < 720 ? bedtimeMin + 1440 : bedtimeMin;
  const sleepH = clamp((wakeMin + 1440 - bedE - TARGETS.sleepLatencyMin) / 60, ...ANALYSIS.forecastSleepRangeH);
  const b = baselines || computeBaselines(history, shiftKey(today, 1));
  const predict = (hrv) => measuredScoreParts(
    { sleepHours: sleepH, hrv, rhr: rhrPred }, b, sleepNeedH)?.score ?? null;
  const hrvPred = clamp(model.hrv.intercept + model.hrv.slope * sleepH, ...ANALYSIS.forecastHrvRange);
  const rhrPred = model.rhr
    ? clamp(model.rhr.intercept + model.rhr.slope * sleepH, ...ANALYSIS.forecastRhrRange)
    : b.rhr.mean;
  const mid = predict(hrvPred);
  if (mid == null) {
    return { status: "not-enough-data", n, needed: ANALYSIS.forecastMinNights,
      progress: "Baselines are not ready yet, so tomorrow cannot be scored." };
  }
  const spread = Math.max(model.hrv.residSd, 2);
  const lo = Math.min(predict(clamp(hrvPred - spread, ...ANALYSIS.forecastHrvRange)) ?? mid, mid - ANALYSIS.forecastMinRangeHalf);
  const hi = Math.max(predict(clamp(hrvPred + spread, ...ANALYSIS.forecastHrvRange)) ?? mid, mid + ANALYSIS.forecastMinRangeHalf);
  const band = mid >= 80 ? "heavy" : mid >= 65 ? "moderate" : mid >= 50 ? "light" : "recover";
  return {
    status: "ready", n, preliminary: n < ANALYSIS.forecastSolidNights,
    sleepH: round1(sleepH),
    hrv: { pred: Math.round(hrvPred), slope: model.hrv.slope, r: model.hrv.r },
    rhr: { pred: Math.round(rhrPred), slope: model.rhr?.slope ?? null, r: model.rhr?.r ?? null, fromBaseline: !model.rhr },
    score: { mid, lo: clamp(lo, 0, 100), hi: clamp(hi, 0, 100) },
    band,
  };
}

/* ---------- Everything, for the Analysis view ---------- */
export function analyseAll(history, today, { sleepNeedH = null } = {}) {
  const bmap = baselineMap(history);
  return {
    tags: passiveTagEffects(history, today, { bmap }),
    drivers: driverRanking(history, today, { bmap }),
    sleepDebt: sleepDebtLedger(history, today, sleepNeedH),
    bedtimeWindow: bestBedtimeWindow(history, today, { bmap }),
    consistency: sleepConsistency(history, today),
    kinetics: recoveryKinetics(history, today, { bmap }),
    predictive: predictiveCheck(history, today, { bmap, sleepNeedH }),
    audit: adviceAudit(history, today),
    digest: weeklyDigest(history, today, { bmap, sleepNeedH }),
    forecastModel: sleepRegression(history, today),
  };
}
