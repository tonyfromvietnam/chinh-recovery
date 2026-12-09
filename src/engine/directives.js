/* M10 - Daily directives: the five morning answers (train what, last coffee, dinner finished,
   bedtime, wake tomorrow), each with the number that triggered it, plus handstand, mobility and
   football progress. Pure functions; tunable numbers live in DAILY (and TARGETS/TRAINING where the
   rule already existed). Missing inputs return an explicit not-enough-data result, never a
   fabricated time. The exact times are private: the public payload never carries them (api/_public.js)
   and the public view hides them (TodayCard hideTimes). */
import { isNum, isHHMM, toMin, fromMin, eveningMin, round1, shiftKey, weekday, WEEKDAYS, isWeekend, daysBetween } from "./util.js";
import { TARGETS, SESSION_DEFAULTS } from "./brief.js";
import { LOAD } from "./load.js";
import { TRAINING, isStrengthDay, dayTypeOf, logEntries, nextRung, pickRung, exerciseById, daySession, formatDose } from "./exercises.js";
import { CALENDAR, mergeBusy } from "./calendar.js";
import { LEARNING, chronotypeShiftMin } from "./learning.js";

export const DAILY = {
  prepMin: 60, // getting-ready time allowed between waking and tomorrow's first busy block
  jetlagMaxMin: 60, // weekend wake stays within this of the weekday wake (social jetlag under 1 h)
  lowDebtH: 1, // below this sleep debt, an early wake may cut into the sleep need
  caffeineDebtH: 1, // sleep debt at/above this pulls the coffee cut-off earlier…
  caffeineExtraH: 1, // …by this many hours (also when the 7-day HRV trend is below range)
  zone2TargetMin: 1, // weekly Zone 2 target: 1–2 sessions…
  zone2TargetMax: 2,
  zone2Minutes: [20, 40], // …of 20–40 min each
  zone2CountMinMin: 20, // a day counts as a Zone 2 session from this many zone-2 minutes
  lowerSore: 4, // lower-body soreness /5 that swaps the day towards Zone 2
  upperSore: 4, // upper-body soreness /5 that removes the handstand skill block
  footballEveningMin: 17 * 60, // kick-offs at/after this use the pre-match meal exception
  footballAssumedStartMin: 19 * 60, // matches LEARNING.footballDefaultStart: auto-detected matches carry no start time
  mobilityTargetDays: 5, // weekly target: days completing the mandatory drills + balance
  mandatoryDrills: 4, // the four drills that are always on the mobility list
};

const notEnough = (missing, extra = {}) => ({
  status: "not-enough-data", time: null, missing,
  reason: `Not enough data: ${missing.join(", ")} missing.`, ...extra,
});

/* ---------- Week helpers ---------- */
export const weekStartOf = (today) => shiftKey(today, -WEEKDAYS.indexOf(weekday(today)));
const inWeek = (history, today) => history.filter((h) => h.date >= weekStartOf(today) && h.date <= today);

/* Zone 2 sessions logged this week (Mon–today): a logged/auto Zone 2 session, or ≥ 20 min in HR zone 2 */
export function zone2ThisWeek(history = [], today) {
  const days = inWeek(history, today);
  const sessions = days.filter((d) =>
    daySession(d)?.type === "zone2" || (Array.isArray(d.hrZones) && isNum(d.hrZones[1]) && d.hrZones[1] >= DAILY.zone2CountMinMin));
  const minutes = days.reduce((s, d) => s + (Array.isArray(d.hrZones) && isNum(d.hrZones[1]) ? d.hrZones[1] : 0), 0);
  return {
    sessions: sessions.length, minutes,
    target: [DAILY.zone2TargetMin, DAILY.zone2TargetMax],
    met: sessions.length >= DAILY.zone2TargetMin,
    full: sessions.length >= DAILY.zone2TargetMax,
  };
}

/* The most recent football day before today, and how long ago it ended (matches assumed to start
   at DAILY.footballAssumedStartMin, as in the learned football recovery profile) */
export function lastFootball(history = [], today) {
  const matches = history.filter((h) => h.date < today && daySession(h)?.type === "football");
  if (!matches.length) return null;
  const last = matches[matches.length - 1];
  const hoursAgo = Math.round(daysBetween(last.date, today) * 24 + (7 * 60 - DAILY.footballAssumedStartMin) / 60);
  return { date: last.date, hoursAgo, daysAgo: daysBetween(last.date, today) };
}

export function footballWithinRecovery(history = [], today, footballRecoveryH = null) {
  const windowH = isNum(footballRecoveryH) ? footballRecoveryH : LOAD.defaultFootballRecoveryH;
  const last = lastFootball(history, today);
  return { within: !!last && last.hoursAgo < windowH, windowH, learned: isNum(footballRecoveryH), last };
}

/* ---------- 1. What to train today ----------
   Extends trainingDecision (which still sets how hard) with what kind of day it is. Precedence:
   override / recover / illness stops → rest; restoration archetype or other stops → mobility;
   a fixture that is on → football; a Full A/B template day → strength (the session eases sore legs
   itself); Zone 2 target unmet with sore legs or football still in its recovery window → endurance;
   a rest template day → rest. Without a template, only the restoration rules can answer. */
export function dailySessionType({ archetypeId = null, score = null, decision = null, directives = [], planned = null,
  checkin = {}, history = [], today = null, footballToday = false, footballBlocked = false,
  footballRecoveryH = null, ankleCleared = false, override = null } = {}) {
  const z2 = today ? zone2ThisWeek(history, today) : { sessions: 0, minutes: 0, target: [DAILY.zone2TargetMin, DAILY.zone2TargetMax], met: false, full: false };
  const fb = today ? footballWithinRecovery(history, today, footballRecoveryH) : { within: false, windowH: LOAD.defaultFootballRecoveryH, learned: false, last: null };
  const stops = directives.filter((d) => d.level === "stop");
  const base = { zone2: z2, footballRecovery: fb, planned, decision: decision?.decision ?? null };
  const label = (type) => ({ strength: "Strength", endurance: "Endurance (Zone 2)", mobility: "Mobility", rest: "Rest", football: "Football" }[type]);

  if (override) return { ...base, type: "rest", label: label("rest"), status: "ready",
    reason: `You marked today as ${override === "ill" ? "ill" : override === "stress" ? "high stress" : "a rest day"}: no training.` };
  if (decision?.decision === "recover") return { ...base, type: "rest", label: label("rest"), status: "ready",
    reason: `Training decision is recover (${(decision.why || []).join("; ") || decision.detail}).` };
  const rhrStop = stops.find((d) => d.id === "rhr-high");
  if (rhrStop) return { ...base, type: "rest", label: label("rest"), status: "ready",
    reason: `Stop direction: ${rhrStop.why} Rest, hydrate, re-check tomorrow.` };

  if (archetypeId === "restore" || stops.length) {
    const why = archetypeId === "restore"
      ? `Active Restoration day${isNum(score) ? ` (score ${score}%)` : ""}: mobility and balance are today's training.`
      : `Stop direction: ${stops.map((d) => d.why).join(" ")} Mobility only, no strength or Zone 2.`;
    return { ...base, type: "mobility", label: label("mobility"), status: "ready", reason: why };
  }

  if ((planned === "football" || footballToday) && !footballBlocked) {
    return { ...base, type: "football", label: label("football"), status: "ready",
      reason: `Football ${footballToday ? "is in today's calendar" : "is today's planned session"} and no stop direction rules it out. FIFA 11+ warm-up first.` };
  }

  if (isStrengthDay(planned)) {
    const spacing = directives.some((d) => d.id === "spacing");
    return { ...base, type: "strength", label: `${label("strength")} (${SESSION_DEFAULTS[dayTypeOf(planned)]?.label ?? planned})`, status: "ready",
      reason: `${SESSION_DEFAULTS[dayTypeOf(planned)]?.label ?? planned} is today's template session and the decision is ${decision?.label ?? "as planned"}` +
        `${decision?.why?.length ? ` (${decision.why.join("; ")})` : ""}.` +
        `${spacing ? " Football tomorrow: the session already drops the Nordic and one leg round." : ""}` +
        `${isNum(checkin.lower) && checkin.lower >= DAILY.lowerSore ? ` Lower-body soreness ${checkin.lower}/5: legs go one rung easier in the session.` : ""}` };
  }

  const soreLegs = isNum(checkin.lower) && checkin.lower >= DAILY.lowerSore;
  if (planned === "zone2" || (!z2.full && (soreLegs || fb.within))) {
    const modality = ankleCleared
      ? "Easy run or bike, conversational pace."
      : "Low ankle impact only (bike or gentle incline walk): the return-to-football criteria are not recorded in CHINH yet.";
    const why = planned === "zone2"
      ? `Zone 2 is today's planned session. This week: ${z2.sessions} of ${z2.target[0]}–${z2.target[1]} sessions logged.`
      : `Zone 2 target not met (${z2.sessions} of ${z2.target[0]}–${z2.target[1]} sessions this week) and ` +
        (soreLegs ? `lower-body soreness is ${checkin.lower}/5.` : `football was ${fb.last.hoursAgo} h ago, inside your ${fb.windowH} h recovery window${fb.learned ? " (learned)" : ""}.`);
    return { ...base, type: "endurance", label: label("endurance"), status: "ready",
      minutes: DAILY.zone2Minutes, modality, ankleCleared: !!ankleCleared,
      reason: `${why} ${DAILY.zone2Minutes[0]}–${DAILY.zone2Minutes[1]} min. ${modality}` };
  }

  if (planned === "rest") return { ...base, type: "rest", label: label("rest"), status: "ready",
    reason: `Rest is today's template session. Zone 2 this week: ${z2.sessions} of ${z2.target[0]}–${z2.target[1]} sessions; the mobility panel still runs.` };
  if (!planned) return { ...base, type: null, label: null, ...notEnough(["weekly template (Settings)"]) };
  return { ...base, type: "mobility", label: label("mobility"), status: "ready",
    reason: `No strength, football or Zone 2 trigger today (Zone 2: ${z2.sessions} of ${z2.target[0]}–${z2.target[1]} sessions this week). Mobility and balance.` };
}

/* ---------- 2. Wake tomorrow ----------
   Default: the usual wake for tomorrow's weekday. An early first busy block pulls it earlier
   (first block minus prep time), but not into the learned sleep need unless sleep debt is low.
   Weekend wakes are clamped within DAILY.jetlagMaxMin of the weekday wake. `bedtime` is tonight's
   provisional bedtime, used only for the sleep-need protection; planDay then recomputes the
   bedtime from the wake time returned here, so the two always agree. */
export function wakeTomorrow({ busyTomorrow = null, sleepNeedH = null, chronotype = null, debtH = 0,
  usualWake = null, weekdayWake = null, bedtime = null, tomorrow = null, sleepNeedLearned = false } = {}) {
  const missing = [];
  if (!isHHMM(usualWake)) missing.push("usual wake time (Settings)");
  if (!isNum(sleepNeedH)) missing.push("sleep need");
  if (missing.length) return notEnough(missing, { calendarKnown: busyTomorrow != null });

  const usual = toMin(usualWake);
  const weekdayMin = isHHMM(weekdayWake) ? toMin(weekdayWake) : usual;
  let candidate = usual;
  const notes = [`usual wake ${usualWake}`];
  let jetlagClamped = false;
  if (tomorrow && isWeekend(tomorrow)) {
    const cap = weekdayMin + DAILY.jetlagMaxMin;
    if (candidate > cap) {
      jetlagClamped = true;
      notes.push(`weekend wake kept within ${DAILY.jetlagMaxMin} min of your ${fromMin(weekdayMin)} weekday wake (social jetlag under 1 h)`);
      candidate = cap;
    }
    const shift = chronotypeShiftMin(isNum(chronotype) ? chronotype : chronotype?.msfscMin);
    if (shift > 0) notes.push(`your body clock runs ${shift} min later on free days`);
  }

  const blocks = mergeBusy(busyTomorrow || []);
  const first = blocks[0] || null;
  let required = null;
  if (first) {
    required = first.start - DAILY.prepMin;
    if (required < candidate) {
      notes.push(`tomorrow's first busy block starts ${fromMin(first.start)}, so wake ${DAILY.prepMin} min before it`);
      candidate = required;
    } else {
      notes.push(`tomorrow's first busy block starts ${fromMin(first.start)}, after your usual wake plus ${DAILY.prepMin} min to get ready`);
    }
  } else if (busyTomorrow == null) {
    notes.push("tomorrow's calendar was not sent, so no early start is assumed");
  } else {
    notes.push("no busy blocks tomorrow");
  }

  let conflict = false, cutIntoNeedMin = 0;
  if (isHHMM(bedtime)) {
    const earliest = eveningMin(bedtime) + Math.round(sleepNeedH * 60) + TARGETS.sleepLatencyMin - 1440;
    if (candidate < earliest) {
      cutIntoNeedMin = earliest - candidate;
      if (isNum(debtH) && debtH < DAILY.lowDebtH) {
        notes.push(`this cuts sleep to ${round1((candidate + 1440 - eveningMin(bedtime) - TARGETS.sleepLatencyMin) / 60)} h against a ${round1(sleepNeedH)} h need, allowed because sleep debt is low (${round1(debtH)} h)`);
      } else {
        conflict = true;
        notes.push(`waking earlier would cut sleep below your ${round1(sleepNeedH)} h need (debt ${round1(debtH ?? 0)} h), so bedtime moves earlier instead`);
        candidate = earliest;
      }
    } else {
      notes.push(`${round1(sleepNeedH)} h sleep need${sleepNeedLearned ? " (learned)" : " (default, not learned yet)"} protected`);
    }
  }

  return {
    status: "ready", time: fromMin(candidate), reason: notes.join(" · "),
    usualWake, weekdayWake: fromMin(weekdayMin), pulledEarlierMin: Math.max(0, usual - candidate),
    requiredWake: required != null ? fromMin(required) : null,
    firstBusyStart: first ? fromMin(first.start) : null,
    calendarKnown: busyTomorrow != null, jetlagClamped, conflict, cutIntoNeedMin,
    sleepNeedH, sleepNeedLearned,
  };
}

/* ---------- 3. Coffee and dinner cut-offs ---------- */
export function coffeeCutoff({ bedtime = null, debtH = 0, trend = null } = {}) {
  if (!isHHMM(bedtime)) return notEnough(["bedtime"]);
  const reasons = [];
  if (isNum(debtH) && debtH >= DAILY.caffeineDebtH) reasons.push(`sleep debt ${round1(debtH)} h is at least ${DAILY.caffeineDebtH} h`);
  if (trend?.band === "below") reasons.push(`7-day HRV ${trend.avg7} ms is below your ${trend.low}–${trend.high} ms range`);
  const extraH = reasons.length ? DAILY.caffeineExtraH : 0;
  const hours = TARGETS.caffeineCutoffH + extraH;
  return {
    status: "ready", time: fromMin(eveningMin(bedtime) - Math.round(hours * 60)), extraH,
    reason: `Bedtime ${bedtime} minus ${TARGETS.caffeineCutoffH} h` +
      (extraH ? `, minus a further ${extraH} h because ${reasons.join(" and ")}` : "") +
      `. Population cut-off, not personalised: CHINH has no caffeine intake data.`,
  };
}

export function dinnerFinish({ bedtime = null, footballAt = null } = {}) {
  if (!isHHMM(bedtime)) return notEnough(["bedtime"]);
  const standardTime = fromMin(eveningMin(bedtime) - TARGETS.lastMealBeforeBedH * 60);
  const kickoff = isHHMM(footballAt) ? toMin(footballAt) : null;
  if (kickoff != null && kickoff >= DAILY.footballEveningMin) {
    const F = CALENDAR.football;
    const mealStart = kickoff - F.mealBeforeMin;
    const mealFinish = mealStart + F.mealDurMin;
    const lightAt = kickoff + F.dinnerAfterMin;
    const lateLight = lightAt > eveningMin(standardTime) % 1440;
    return {
      status: "ready", time: fromMin(mealFinish), standardTime, footballEvening: true,
      preMatchMeal: fromMin(mealStart), postMatchLight: fromMin(lightAt),
      reason: `Football at ${footballAt}: main meal ${fromMin(mealStart)}–${fromMin(mealFinish)} (${F.mealBeforeMin / 60} h before kick-off), ` +
        (lateLight
          ? `then only a light snack after the match from ${fromMin(lightAt)}: that is past the usual ${standardTime} finish (bedtime ${bedtime} minus ${TARGETS.lastMealBeforeBedH} h), so keep it small.`
          : `then a light meal after the match from ${fromMin(lightAt)}, finished by ${standardTime} (bedtime ${bedtime} minus ${TARGETS.lastMealBeforeBedH} h).`),
    };
  }
  return {
    status: "ready", time: standardTime, standardTime, footballEvening: false,
    reason: `Bedtime ${bedtime} minus ${TARGETS.lastMealBeforeBedH} h.`,
  };
}

/* ---------- 4. Handstand ---------- */
export function handstandProgress(history = [], today = null) {
  const entries = logEntries(history, "handstand");
  const start = pickRung("handstand", TRAINING.handstand.startRung, {});
  if (!entries.length) {
    return { status: "not-enough-data", rung: start?.rung ?? 1, rungName: start?.name ?? null,
      bestHoldSec: null, sessionsThisWeek: 0, sessionsLogged: 0,
      criterion: start ? `Hold ${start.reps[1]} s on every set in 2 sessions running to move up.` : null,
      progress: "0 handstand sessions logged. Log a hold in a session to start rung 1." };
  }
  const next = nextRung(history, "handstand");
  const ex = pickRung("handstand", next?.rung ?? TRAINING.handstand.startRung, {});
  const bestHoldSec = Math.max(...entries.flatMap((e) => (e.reps.length ? e.reps : [0])));
  const weekDates = new Set(entries.filter((e) => today && e.date >= weekStartOf(today) && e.date <= today).map((e) => e.date));
  return {
    status: "ready", rung: ex?.rung ?? next?.rung ?? 1, rungName: ex?.name ?? null,
    bestHoldSec, sessionsThisWeek: weekDates.size, sessionsLogged: new Set(entries.map((e) => e.date)).size,
    change: next?.change ?? "same", changeWhy: next?.why ?? null,
    criterion: ex ? `Hold ${ex.reps[1]} s on every set in 2 sessions running to move up.` : null,
    progress: `${new Set(entries.map((e) => e.date)).size} handstand sessions logged; best hold ${bestHoldSec} s.`,
  };
}

/* The 5–10 min skill block: strength and mobility sessions only, never on reduce/recover days,
   never with sore shoulders/wrists (upper ≥ 4), never under a stop direction. */
export function handstandBlock({ type = null, decision = null, directives = [], checkin = {}, history = [], today = null } = {}) {
  const progress = handstandProgress(history, today);
  const excluded = (reason) => ({ included: false, minutes: 0, exercise: null, reason, progress });
  if (!["strength", "mobility"].includes(type)) return excluded(`No handstand skill block on a ${type ?? "rest"} day.`);
  if (["reduce", "recover"].includes(decision?.decision)) return excluded(`No handstand skill block on a ${decision.decision} day (${(decision.why || []).join("; ") || decision.detail}).`);
  const stop = directives.find((d) => d.level === "stop" && ["hrv-low", "rhr-high", "override"].includes(d.id));
  if (stop) return excluded(`No handstand skill block under a stop direction: ${stop.why}`);
  if (isNum(checkin.upper) && checkin.upper >= DAILY.upperSore) return excluded(`Upper-body soreness ${checkin.upper}/5 is at least ${DAILY.upperSore}: shoulders and wrists rest today.`);
  const ex = pickRung("handstand", progress.rung, {});
  if (!ex) return excluded("No handstand rung fits today's kit.");
  const minutes = type === "strength" ? TRAINING.handstand.skillMinutes : TRAINING.handstand.mobilitySkillMinutes;
  return {
    included: true, minutes, progress,
    exercise: { id: ex.id, pattern: ex.pattern, rung: ex.rung, name: ex.name, sets: ex.sets ?? TRAINING.handstand.sets,
      reps: ex.reps, unit: ex.unit, side: ex.side, dose: formatDose(ex) },
    reason: `${minutes} min at the start of the ${type} session: rung ${ex.rung} (${ex.name}), ${formatDose(ex)}. ` +
      (progress.bestHoldSec != null ? `Best hold so far ${progress.bestHoldSec} s.` : "First logged session starts the ladder."),
  };
}

/* ---------- 5. Flexibility and football progress ---------- */
export function mobilityWeek(history = [], today = null) {
  if (!today) return { status: "not-enough-data", days: 0, target: DAILY.mobilityTargetDays, trackedDays: 0, progress: "No date given." };
  const days = inWeek(history, today);
  const tracked = days.filter((d) => isNum(d.drillsDone));
  const qualifying = tracked.filter((d) => d.drillsDone >= DAILY.mandatoryDrills && d.extrasDone?.balance);
  if (!tracked.length) {
    return { status: "not-enough-data", days: 0, target: DAILY.mobilityTargetDays, trackedDays: 0,
      progress: "No mobility ticks recorded this week yet. Tick the drills in the mobility panel and this counts itself." };
  }
  return { status: "ready", days: qualifying.length, target: DAILY.mobilityTargetDays, trackedDays: tracked.length,
    reason: `${qualifying.length} of ${DAILY.mobilityTargetDays} target days this week completed the ${DAILY.mandatoryDrills} mandatory drills plus balance (${tracked.length} days tracked).` };
}

export function footballProgress(history = [], today = null, { learned = {} } = {}) {
  const matchesLogged = history.filter((h) => daySession(h)?.type === "football").length;
  const needed = LEARNING.footballMinMatches;
  const recoveryH = isNum(learned.footballRecoveryH) ? learned.footballRecoveryH : null;
  const n = isNum(learned.footballN) ? learned.footballN : 0;
  return {
    status: recoveryH != null ? "ready" : "not-enough-data",
    recoveryH, matchesLogged, matchesLearnedFrom: n, needed,
    progress: recoveryH != null
      ? `Learned post-match recovery: about ${recoveryH} h, from ${n} matches.`
      : `Post-match recovery not learned yet: ${n}/${needed} matches with usable next mornings.`,
    returnCriteria: { status: "not-enough-data",
      note: "The 5 return-to-football criteria are tracked on your rehab page, not in CHINH yet, so Zone 2 stays low impact until they are recorded here." },
  };
}

/* ---------- 6. The five answers, assembled ---------- */
export function dailyDirectives({ archetypeId = null, score = null, decision = null, directives = [], planned = null,
  checkin = {}, history = [], today = null, profile = null, learned = {}, trend = null, debtH = 0,
  sleepNeedH = null, sleepNeedLearned = false, bedtime = null, wake = null, footballAt = null,
  footballBlocked = false, session = null } = {}) {
  const train = dailySessionType({ archetypeId, score, decision, directives, planned, checkin, history, today,
    footballToday: !!footballAt, footballBlocked, footballRecoveryH: learned.footballRecoveryH ?? null,
    ankleCleared: profile?.ankleCleared === true, override: checkin.override ?? null });

  const bed = bedtime?.time
    ? { status: "ready", time: bedtime.time, reason: bedtime.reason }
    : notEnough(profile ? ["bedtime"] : ["profile (wake times and weekly template)"]);
  const wakeOut = wake?.status === "ready" ? wake
    : wake?.status === "not-enough-data" ? wake
    : notEnough(profile ? ["wake time"] : ["profile (wake times and weekly template)"]);
  const coffee = bed.status === "ready" ? coffeeCutoff({ bedtime: bed.time, debtH, trend }) : notEnough(["bedtime"]);
  const dinner = bed.status === "ready" ? dinnerFinish({ bedtime: bed.time, footballAt }) : notEnough(["bedtime"]);

  const block = session?.skill
    ? { included: true, minutes: session.skill.minutes, exercise: session.skill.exercise, reason: session.skill.reason, progress: handstandProgress(history, today) }
    : handstandBlock({ type: train.type, decision, directives, checkin, history, today });

  return {
    train, coffee, dinner, bedtime: bed, wake: wakeOut,
    handstand: { progress: block.progress, block },
    mobilityWeek: mobilityWeek(history, today),
    football: footballProgress(history, today, { learned }),
    sleepNeedH, sleepNeedLearned, debtH,
  };
}
