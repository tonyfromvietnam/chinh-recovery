/* M12 - The live day: pure helpers behind the minimal dashboard's live layer.
   Body battery, the current time window, "what can still be done" chips, streaks and the
   sticky-note line. Everything takes the clock as an argument (minutes after midnight,
   London), so the UI ticks and the tests stay deterministic. Copy here is Vietnamese because
   the M12 surface is Vietnamese; engine codes stay language-neutral where a choice exists. */
import { isNum, clamp, round1, shiftKey } from "./util.js";
import { logEntries } from "./exercises.js";
import { weekStartOf } from "./directives.js";

export const LIVEDAY = {
  batteryEnd: 18, // body battery left at bedtime, whatever the morning score
  // Drain shape across the waking day: fraction of (score - batteryEnd) remaining.
  // Fast morning, a dip after lunch, slow evening.
  batteryCurve: [[0, 1], [0.25, 0.9], [0.5, 0.68], [0.75, 0.4], [1, 0]],
  windDownMin: 60, // "prepare for sleep" chip appears this long before bedtime
  ankleRoutineMin: 10,
  liveHrSwing: 4, // simulated live HR stays within this of resting HR
};

const evening = (min) => (min < 720 ? min + 1440 : min);
/* Minutes since wake on a wake-anchored clock, so a 00:30 bedtime and a 00:10 "now" both
   land after the 22:30 bedtime of a normal day. */
const sinceWake = (min, wakeMin) => ((min - wakeMin) % 1440 + 1440) % 1440;

/* Body battery now: starts at today's score at wake time, drains to LIVEDAY.batteryEnd at
   bedtime. Well past bedtime it is charging (asleep); just past bedtime it sits at the end. */
export function bodyBatteryNow({ score = null, wakeMin = null, bedMin = null, nowMin = null } = {}) {
  if (!isNum(score) || !isNum(wakeMin) || !isNum(bedMin) || !isNum(nowMin)) return null;
  const span = Math.max(1, evening(bedMin) - wakeMin);
  const msw = sinceWake(nowMin, wakeMin);
  if (msw > span + 180) return { pct: null, charging: true, fraction: 0 };
  const f = clamp(msw / span, 0, 1);
  const curve = LIVEDAY.batteryCurve;
  let factor = 0;
  for (let i = 1; i < curve.length; i++) {
    if (f <= curve[i][0]) {
      const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
      factor = y0 + ((y1 - y0) * (f - x0)) / (x1 - x0);
      break;
    }
  }
  const pct = Math.round(clamp(LIVEDAY.batteryEnd + (score - LIVEDAY.batteryEnd) * factor, 5, 100));
  return { pct, charging: false, fraction: round1(f * 100) / 100 };
}

/* Which part of the day it is, from today's directive times, and what milestone comes next.
   Windows: wake to coffee cut-off (coffee), coffee to dinner (training), dinner to bedtime
   (relax), bedtime onwards (night), before wake (sleeping). */
export function dayWindow({ nowMin = null, wakeMin = null, coffeeMin = null, dinnerMin = null, bedMin = null } = {}) {
  if (![nowMin, wakeMin, coffeeMin, dinnerMin, bedMin].every(isNum)) {
    return { status: "not-enough-data", id: null, label: null, next: null };
  }
  const msw = sinceWake(nowMin, wakeMin);
  const span = Math.max(1, evening(bedMin) - wakeMin);
  const milestones = [
    { id: "coffee", label: "Cà phê cuối", at: sinceWake(coffeeMin, wakeMin), atMin: coffeeMin },
    { id: "dinner", label: "Ăn tối xong", at: sinceWake(dinnerMin, wakeMin), atMin: dinnerMin },
    { id: "bed", label: "Đi ngủ", at: span, atMin: bedMin },
  ];
  const next = milestones.find((m) => m.at > msw) || null;
  const nextOut = next ? { id: next.id, label: next.label, atMin: next.atMin, inMin: next.at - msw } : null;
  if (msw > span + 180) return { status: "ready", id: "sleeping", label: "Đang ngủ", next: { id: "wake", label: "Dậy", atMin: wakeMin, inMin: 1440 - msw } };
  if (msw < milestones[0].at) return { status: "ready", id: "coffee", label: "Khung cà phê", next: nextOut };
  if (msw < milestones[1].at) return { status: "ready", id: "train", label: "Khung tập luyện", next: nextOut };
  if (msw < span) return { status: "ready", id: "relax", label: "Khung thư giãn", next: nextOut };
  return { status: "ready", id: "night", label: "Khung ngủ", next: null };
}

/* "Còn làm được gì": short live suggestions from today's directives and what is still pending.
   The UI marks chips done in local state only; nothing here is stored. */
export function nowActions({ nowMin = null, coffeeMin = null, bedMin = null, trainType = null, trainLabel = null,
  handstandBlockMin = 0, drillsRemaining = 0, sessionDone = false } = {}) {
  if (!isNum(nowMin)) return [];
  const bedE = isNum(bedMin) ? evening(bedMin) : null;
  // Evening-anchored clock: the small hours count as the end of the waking day
  const nowE = nowMin < 360 ? nowMin + 1440 : nowMin;
  const chips = [];
  if (isNum(coffeeMin) && nowE < coffeeMin) chips.push({ id: "coffee", label: "Uống cà phê được" });
  if (trainType && trainType !== "rest" && !sessionDone) {
    chips.push({ id: "session", label: trainLabel || "Buổi tập hôm nay" });
  }
  if (isNum(handstandBlockMin) && handstandBlockMin > 0 && !sessionDone) {
    chips.push({ id: "handstand", label: `Handstand ${handstandBlockMin} phút` });
  }
  if (drillsRemaining > 0) chips.push({ id: "ankle", label: `Bài cổ chân ${LIVEDAY.ankleRoutineMin} phút` });
  if (bedE != null && nowE >= bedE - LIVEDAY.windDownMin && nowE < bedE) {
    chips.push({ id: "winddown", label: "Tắt màn hình, chuẩn bị ngủ" });
  }
  return chips;
}

/* Simulated live heart rate: resting HR with a gentle two-wave drift. Pure in nowMs so the
   UI can tick it; the UI labels it as a simulation. */
export function liveHr(rhr, nowMs) {
  if (!isNum(rhr) || !isNum(nowMs)) return null;
  const drift = 2 * Math.sin(nowMs / 9000) + 1.5 * Math.sin(nowMs / 3700 + 1.3);
  return Math.round(rhr + clamp(drift, -LIVEDAY.liveHrSwing, LIVEDAY.liveHrSwing));
}

/* Streaks and counts for the personal strip. Missing days break the sleep streak (unknown
   is not a kept night); the streak counts back from today, or from yesterday when today
   has no sleep recorded yet. */
export function streaks(history = [], today, { sleepNeedH = null } = {}) {
  const need = isNum(sleepNeedH) && sleepNeedH > 0 ? sleepNeedH : 8;
  const byDate = new Map(history.map((h) => [h.date, h]));
  let sleepStreak = 0;
  let cursor = byDate.get(today)?.sleepHours != null ? today : shiftKey(today, -1);
  while (true) {
    const d = byDate.get(cursor);
    if (!d || !isNum(d.sleepHours) || d.sleepHours < need) break;
    sleepStreak++;
    cursor = shiftKey(cursor, -1);
  }
  const weekFrom = weekStartOf(today);
  const sessionsThisWeek = history.filter((h) =>
    h.date >= weekFrom && h.date <= today &&
    ((h.workout?.exercises || []).length > 0 || h.session?.type === "football" || h.session?.type === "zone2")).length;
  const handstandSessions = new Set(logEntries(history, "handstand").map((e) => e.date)).size;
  return { sleepStreak, sleepNeedH: need, sessionsThisWeek, handstandSessions };
}

/* One handwritten line for the sticky note, from today's numbers. Ankle first (rehab),
   then sore legs/shoulders, then sleep debt, then the day's tone. */
export function stickyNoteLine({ checkin = {}, score = null, debtH = 0 } = {}) {
  if (isNum(checkin.ankleHip) && checkin.ankleHip >= 4) {
    return { code: "ankle", text: `Cổ chân còn cứng ${checkin.ankleHip}/5. Tập nhẹ chân, ưu tiên bài cổ chân.` };
  }
  if (isNum(checkin.lower) && checkin.lower >= 4) {
    return { code: "legs", text: `Chân còn mỏi ${checkin.lower}/5. Hôm nay giảm tải chân, giữ phần trên.` };
  }
  if (isNum(checkin.upper) && checkin.upper >= 4) {
    return { code: "shoulders", text: `Vai còn mỏi ${checkin.upper}/5. Bỏ handstand hôm nay, để vai nghỉ.` };
  }
  if (isNum(debtH) && debtH >= 2) {
    return { code: "debt", text: `Nợ ngủ ${round1(debtH)} giờ. Tối nay đi ngủ sớm hơn 30 phút nhé.` };
  }
  if (isNum(score) && score >= 80) {
    return { code: "strong", text: "Ngày khỏe. Tập hết mình, nhớ khởi động kỹ cổ chân." };
  }
  if (isNum(score) && score < 50) {
    return { code: "recover", text: "Hôm nay hồi phục là chính. Đi bộ nhẹ và giãn cơ thôi." };
  }
  return { code: "steady", text: "Giữ nhịp đều: tập đúng bài, ngủ đúng giờ." };
}
