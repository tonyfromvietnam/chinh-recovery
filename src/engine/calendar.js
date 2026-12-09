/* M9 — Day context: the real calendar, London weather and data freshness (owner request, 9 Dec 2026).
   The Shortcut sends busy times only, never event titles. Weather comes from Open-Meteo in the UI;
   the engine only turns numbers into notes, so a failed fetch simply means no weather today. */
import { isNum, parseClock, toMin, fromMin, daysBetween } from "./util.js";

export const CALENDAR = {
  dayStartMin: 7 * 60, // movable blocks are placed between these bounds
  dayEndMin: 21 * 60,
  deepWorkBeforeMin: 13 * 60, // deep work prefers the longest free block ending by here
  minBlockMin: 15, // a shortened block never goes below this
  maxBusyBlocks: 20,
  football: {
    warmupBeforeMin: 35, // FIFA 11+ starts this long before kick-off (20 min of work, time to change)
    warmupDurMin: 20,
    matchDurMin: 90,
    mealBeforeMin: 150, // pre-match meal 2.5 h before kick-off
    mealDurMin: 30,
    dinnerAfterMin: 100, // recovery dinner this long after kick-off
    dinnerDurMin: 45,
    dinnerLatestStartMin: 22 * 60 + 30,
  },
};

export const WEATHER = {
  heavyRainMm: 5,
  highWindKmh: 40,
  hotC: 25,
  coldC: 2,
  mildMinC: 8,
  mildMaxC: 24,
  dryRainMm: 1,
  calmWindKmh: 25,
  hotExtraWaterMl: 500,
};

export const FRESHNESS = {
  staleDays: 2, // data this many days old (or older) is flagged stale
};

/* ---------- Busy blocks ---------- */

/* "0930-1030,1400-1500" (or "09:30-10:30") → [{start, end}] in minutes, sorted and merged.
   Bad entries are dropped; returns null when nothing usable was sent. */
export function parseBusy(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const blocks = raw.split(",").map((part) => {
    const m = part.trim().match(/^(\d{1,2}:?\d{2})\s*-\s*(\d{1,2}:?\d{2})$/);
    if (!m) return null;
    const start = parseClock(m[1]), end = parseClock(m[2]);
    return start != null && end != null && end > start ? { start, end } : null;
  }).filter(Boolean).slice(0, CALENDAR.maxBusyBlocks);
  return blocks.length ? mergeBusy(blocks) : null;
}

export function mergeBusy(blocks) {
  const sorted = [...blocks].filter((b) => isNum(b?.start) && isNum(b?.end) && b.end > b.start)
    .sort((a, b) => a.start - b.start);
  const out = [];
  for (const b of sorted) {
    const last = out[out.length - 1];
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else out.push({ start: b.start, end: b.end });
  }
  return out;
}

export const busyMinutes = (busy) => mergeBusy(busy || []).reduce((s, b) => s + (b.end - b.start), 0);

/* ---------- Fitting the plan around the calendar ---------- */

const MOVABLE = new Set(["focus", "study", "mobility", "breath", "errands", "training"]);
const DEEP_WORK = new Set(["focus", "study"]);
const overlaps = (aStart, aEnd, b) => aStart < b.end && b.start < aEnd;

/* Free gaps inside [lo, hi] once every occupied interval is removed */
function freeGaps(occupied, lo, hi) {
  const gaps = [];
  let cursor = lo;
  for (const b of mergeBusy(occupied.filter((o) => o.end > lo && o.start < hi))) {
    if (b.start > cursor) gaps.push({ start: cursor, end: Math.min(b.start, hi) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= hi) break;
  }
  if (cursor < hi) gaps.push({ start: cursor, end: hi });
  return gaps.filter((g) => g.end > g.start);
}

/* Best start for a block of `dur` minutes: deep work takes the longest morning gap when one fits,
   everything else takes the slot nearest its original time. Returns null when nothing fits. */
function findSlot(item, dur, occupied) {
  const gaps = freeGaps(occupied, CALENDAR.dayStartMin, CALENDAR.dayEndMin).filter((g) => g.end - g.start >= dur);
  if (!gaps.length) return null;
  if (DEEP_WORK.has(item.type)) {
    const morning = gaps.filter((g) => g.start < CALENDAR.deepWorkBeforeMin)
      .sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
    if (morning) return morning.start;
  }
  const orig = toMin(item.time) ?? CALENDAR.dayStartMin;
  let best = null;
  for (const g of gaps) {
    for (const start of [g.start, g.end - dur, Math.min(Math.max(orig, g.start), g.end - dur)]) {
      const dist = Math.abs(start - orig);
      if (!best || dist < best.dist || (dist === best.dist && start < best.start)) best = { start, dist };
    }
  }
  return best?.start ?? null;
}

/* Football blocks for a kick-off: pre-match meal, FIFA 11+ warm-up, the match, recovery dinner */
function footballBlocks(kickoffMin) {
  const F = CALENDAR.football;
  const blocks = [
    { id: "football-meal", time: fromMin(kickoffMin - F.mealBeforeMin), dur: F.mealDurMin, type: "fuel",
      title: "Pre-match meal", detail: "Carbs + protein, finished 2.5 h before kick-off. 500 ml water with it." },
    { id: "football-warmup", time: fromMin(kickoffMin - F.warmupBeforeMin), dur: F.warmupDurMin, type: "mobility",
      title: "FIFA 11+ warm-up", detail: "Full routine, ankle primer included. Kit on before you start." },
    { id: "football-match", time: fromMin(kickoffMin), dur: F.matchDurMin, type: "training", slot: "training",
      title: "Football", detail: "Kick-off from your calendar. Full ankle warm-up first." },
  ];
  const dinnerStart = kickoffMin + F.dinnerAfterMin;
  if (dinnerStart <= F.dinnerLatestStartMin) {
    blocks.push({ id: "football-dinner", time: fromMin(dinnerStart), dur: F.dinnerDurMin, type: "fuel",
      title: "Recovery dinner", detail: "Protein + carbs within 2 h of the final whistle." });
  }
  return blocks;
}

/* Move movable blocks out of busy time, and turn the training slot into football when the calendar
   says so. `footballBlocked` (ankle flare, illness signals, override) keeps the fixture out of the
   plan and reports why. Returns the fitted schedule plus what changed, for the UI to explain. */
export function fitScheduleToCalendar(schedule, { busy = [], footballAt = null, footballBlocked = false, footballBlockReason = null } = {}) {
  const busyMerged = mergeBusy(busy || []);
  const kickoff = isNum(toMin(footballAt)) ? toMin(footballAt) : null;
  const football = kickoff != null ? { at: footballAt, blocked: !!footballBlocked, reason: footballBlocked ? footballBlockReason : null } : null;
  if (!busyMerged.length && !football) {
    return { schedule, moved: [], shortened: [], dropped: [], busyMinutes: 0, football: null };
  }

  let items = schedule.map((i) => ({ ...i }));
  const occupied = [...busyMerged];
  if (football && !football.blocked) {
    const blocks = footballBlocks(kickoff);
    const clashFrom = kickoff - CALENDAR.football.mealBeforeMin;
    const clashTo = kickoff + CALENDAR.football.matchDurMin;
    // The fixture replaces the training slot and any meal it collides with; dinner moves after the match
    items = items.filter((i) => i.slot !== "training"
      && !(i.type === "fuel" && overlaps(toMin(i.time), toMin(i.time) + i.dur, { start: clashFrom, end: clashTo })));
    items.push(...blocks);
    blocks.forEach((b) => occupied.push({ start: toMin(b.time), end: toMin(b.time) + b.dur }));
  }
  items.filter((i) => !MOVABLE.has(i.type)).forEach((i) => occupied.push({ start: toMin(i.time), end: toMin(i.time) + i.dur }));

  const moved = [], shortened = [], dropped = [];
  const placed = [];
  for (const item of items) {
    const start = toMin(item.time);
    if (!MOVABLE.has(item.type) || start == null) { placed.push(item); continue; }
    const clash = busyMerged.some((b) => overlaps(start, start + item.dur, b))
      || placed.some((p) => MOVABLE.has(p.type) && overlaps(start, start + item.dur, { start: toMin(p.time), end: toMin(p.time) + p.dur }));
    if (!clash) { placed.push(item); occupied.push({ start, end: start + item.dur }); continue; }

    const slot = findSlot(item, item.dur, occupied);
    if (slot != null) {
      const next = { ...item, time: fromMin(slot) };
      placed.push(next); occupied.push({ start: slot, end: slot + item.dur });
      moved.push({ id: item.id, title: item.title, from: item.time, to: next.time });
      continue;
    }
    const shortDur = Math.max(CALENDAR.minBlockMin, Math.floor(item.dur / 2));
    const shortSlot = shortDur < item.dur ? findSlot(item, shortDur, occupied) : null;
    if (shortSlot != null) {
      const next = { ...item, time: fromMin(shortSlot), dur: shortDur };
      placed.push(next); occupied.push({ start: shortSlot, end: shortSlot + shortDur });
      shortened.push({ id: item.id, title: item.title, from: item.time, to: next.time, durFrom: item.dur, durTo: shortDur });
      continue;
    }
    dropped.push({ id: item.id, title: item.title });
  }

  return {
    schedule: placed.sort((a, b) => toMin(a.time) - toMin(b.time) || a.id.localeCompare(b.id)),
    moved, shortened, dropped,
    busyMinutes: busyMinutes(busyMerged),
    football,
  };
}

/* ---------- Weather (London, from Open-Meteo in the UI) ---------- */

export function weatherSummary(weather) {
  if (!weather || !isNum(weather.maxTempC)) return null;
  const parts = [`${Math.round(weather.maxTempC)} °C`];
  if (isNum(weather.rainMm)) parts.push(`rain ${weather.rainMm} mm`);
  if (isNum(weather.windKmh)) parts.push(`wind ${Math.round(weather.windKmh)} km/h`);
  return parts.join(" · ");
}

/* Notes, never directions: weather adjusts where and how, not whether you train */
export function weatherNotes(weather, { archetypeId = null } = {}) {
  if (!weather || !isNum(weather.maxTempC)) return [];
  const W = WEATHER;
  const notes = [];
  const wet = isNum(weather.rainMm) && weather.rainMm >= W.heavyRainMm;
  const windy = isNum(weather.windKmh) && weather.windKmh >= W.highWindKmh;
  if (wet || windy) {
    notes.push({ id: "weather-indoor", title: "Keep Zone 2 and walks indoors",
      why: [wet ? `${weather.rainMm} mm of rain` : null, windy ? `wind ${Math.round(weather.windKmh)} km/h` : null].filter(Boolean).join(" and ") + " today.",
      action: "Indoor bike or treadmill for Zone 2; morning light by a bright window, 10 min." });
  }
  if (weather.maxTempC >= W.hotC) {
    notes.push({ id: "weather-hot", title: "Hot day: drink more",
      why: `High of ${Math.round(weather.maxTempC)} °C in London.`,
      action: `Add ${W.hotExtraWaterMl} ml water across the day, and train before 11:00 or after 18:00.` });
  }
  if (weather.maxTempC <= W.coldC) {
    notes.push({ id: "weather-cold", title: "Cold day: warm up indoors",
      why: `High of ${Math.round(weather.maxTempC)} °C in London.`,
      action: "Ankle primer and warm-up inside; dress for 5 °C colder than it feels at the door." });
  }
  const mild = weather.maxTempC >= W.mildMinC && weather.maxTempC <= W.mildMaxC
    && (!isNum(weather.rainMm) || weather.rainMm < W.dryRainMm)
    && (!isNum(weather.windKmh) || weather.windKmh < W.calmWindKmh);
  if (mild && !wet && !windy) {
    notes.push({ id: "weather-daylight", title: "Good day to be outside",
      why: `Dry and ${Math.round(weather.maxTempC)} °C${weather.sunset ? `, sunset ${weather.sunset}` : ""}.`,
      action: archetypeId === "restore" ? "Take the easy walk outdoors and bank the daylight." : "Do the morning walk and any Zone 2 outside." });
  }
  return notes;
}

/* ---------- Data freshness ---------- */

/* How old is the newest scored day? Directives built on old data must say so. */
export function dataFreshness(history, today) {
  const scored = history.filter((h) => h.date <= today && isNum(h.score));
  const latest = scored.length ? scored[scored.length - 1].date : null;
  const lastSyncedAt = history.reduce((m, h) => (isNum(h.syncedAt) && h.syncedAt > (m ?? 0) ? h.syncedAt : m), null);
  if (!latest) return { latestDate: null, daysAgo: null, status: "none", stale: false, lastSyncedAt };
  const daysAgo = daysBetween(latest, today);
  return {
    latestDate: latest, daysAgo,
    status: daysAgo === 0 ? "today" : daysAgo === 1 ? "yesterday" : "stale",
    stale: daysAgo >= FRESHNESS.staleDays,
    lastSyncedAt,
  };
}
