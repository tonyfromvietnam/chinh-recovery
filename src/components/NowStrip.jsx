/* M12 - "Bây giờ": the live strip. Current time window with a countdown, body battery now,
   what can still be done (local-state chips), and a simulated live heart rate. Owner only,
   today only; the dashboard hides it for visitors and past days. */
import React, { useState } from "react";
import { Clock3, BatteryMedium, BatteryCharging, HeartPulse, Check } from "lucide-react";
import { bodyBatteryNow, dayWindow, nowActions, liveHr, toMin, fromMin } from "../engine.js";
import { useNow, londonMin } from "./LiveBar.jsx";
import { trainTitleVi } from "./ActionHero.jsx";

const fmtIn = (min) => (min >= 60 ? `còn ${Math.floor(min / 60)} giờ ${min % 60 ? `${min % 60} phút` : ""}`.trim() : `còn ${min} phút`);

function Cell({ label, children, sub }) {
  return (
    <div className="min-w-0 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">{label}</p>
      <div className="mt-1">{children}</div>
      {sub && <p className="mt-0.5 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

export default function NowStrip({ daily, score, rhr, drillsRemaining = 0, sessionDone = false, wakeMin = null }) {
  const now = useNow(1000);
  const [doneChips, setDoneChips] = useState({});
  if (!daily) return null;
  const nowMin = londonMin(now);
  const coffeeMin = toMin(daily.coffee?.time);
  const dinnerMin = toMin(daily.dinner?.time);
  const bedMin = toMin(daily.bedtime?.time);
  const wake = wakeMin ?? toMin(daily.wake?.time);
  const win = dayWindow({ nowMin, wakeMin: wake, coffeeMin, dinnerMin, bedMin });
  const battery = bodyBatteryNow({ score, wakeMin: wake, bedMin, nowMin });
  const chips = nowActions({
    nowMin, coffeeMin, bedMin,
    trainType: daily.train?.type, trainLabel: trainTitleVi(daily.train),
    handstandBlockMin: daily.handstand?.block?.included ? daily.handstand.block.minutes : 0,
    drillsRemaining, sessionDone,
  }).filter((c) => !doneChips[c.id]);
  const hr = liveHr(rhr, now);

  return (
    <section className="m12-card p-4 sm:p-5" aria-label="Bây giờ">
      <div className="flex items-center gap-2">
        <Clock3 size={15} className="text-cyan-300" />
        <h2 className="font-display text-lg font-semibold text-slate-100">Bây giờ</h2>
        <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cell label="Khung giờ"
          sub={win.next ? `${win.next.label} ${fromMin(win.next.atMin)} · ${fmtIn(win.next.inMin)}` : win.status === "ready" ? "Ngày đã khép lại" : "Chưa đủ dữ liệu giờ giấc"}>
          <p className="font-display text-xl font-semibold text-slate-100">{win.label ?? "Chưa rõ"}</p>
        </Cell>
        <Cell label="Pin cơ thể"
          sub={battery?.charging ? "Đang sạc (ngủ)" : battery ? "Từ điểm sáng nay, hao dần tới giờ ngủ" : "Chưa đủ dữ liệu"}>
          {battery?.charging
            ? <p className="flex items-center gap-1.5 font-display text-xl font-semibold text-slate-100"><BatteryCharging size={20} className="text-cyan-300" /> Đang sạc</p>
            : <p className="flex items-center gap-1.5 font-display text-xl font-semibold tabular-nums text-slate-100"><BatteryMedium size={20} className="text-emerald-300" /> {battery ? `${battery.pct}%` : "Chưa rõ"}</p>}
        </Cell>
        <Cell label="Nhịp tim" sub="mô phỏng trực tiếp">
          <p className="flex items-center gap-1.5 font-display text-xl font-semibold tabular-nums text-slate-100">
            <HeartPulse size={20} className="text-rose-300" /> {hr != null ? `${hr} bpm` : "Chưa rõ"}
          </p>
        </Cell>
        <Cell label="Còn làm được gì" sub={chips.length ? "Chạm để đánh dấu xong" : "Xong hết rồi"}>
          {chips.length ? (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((c) => (
                <button key={c.id} onClick={() => setDoneChips((d) => ({ ...d, [c.id]: true }))}
                  className="flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-2.5 py-1 text-xs font-medium text-cyan-200 transition hover:bg-cyan-400/20 focus-visible:ring-2 focus-visible:ring-cyan-300">
                  <Check size={12} /> {c.label}
                </button>
              ))}
            </div>
          ) : <p className="font-display text-xl font-semibold text-slate-100">Nghỉ ngơi thôi</p>}
        </Cell>
      </div>
    </section>
  );
}
