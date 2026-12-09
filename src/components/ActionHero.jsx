/* M12 - Action hero: today's training action big and clear, the score ring, one stat line,
   four time chips (private; hidden for visitors), and the 7-day selector. */
import React, { useState } from "react";
import { Coffee, Utensils, Moon, Sunrise, Check } from "lucide-react";
import { toMin, fromMin } from "../engine.js";
import { tone } from "../theme.js";
import { useNow, londonMin } from "./LiveBar.jsx";

const TRAIN_VI = {
  strength: (label) => `Tập ${String(label || "").replace(/^Strength\s*/i, "") || "sức mạnh"}`,
  endurance: () => "Tập Zone 2",
  mobility: () => "Giãn cơ và thăng bằng",
  rest: () => "Nghỉ ngơi",
  football: () => "Đá bóng",
};
export const trainTitleVi = (train) => (train?.type ? TRAIN_VI[train.type]?.(train.label) ?? train.label : null);

function Ring({ score, color }) {
  const size = 148, stroke = 12, r = (size - stroke) / 2, circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score ?? 0)) / 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(148,163,184,0.15)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone(color)} strokeWidth={stroke}
          strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)}
          style={{ transition: "stroke-dashoffset 900ms cubic-bezier(.2,.8,.2,1)" }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-5xl font-bold leading-none tabular-nums" style={{ color: tone(color) }}>{score ?? "-"}</span>
        <span className="mt-1 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">Sẵn sàng</span>
      </div>
    </div>
  );
}

function TimeChip({ icon: Icon, label, time, extra }) {
  const [done, setDone] = useState(false);
  return (
    <button onClick={() => setDone((d) => !d)} aria-pressed={done}
      className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left transition focus-visible:ring-2 focus-visible:ring-cyan-300 ${done ? "border-emerald-400/50 bg-emerald-400/10" : "border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]"}`}>
      <Icon size={16} className={done ? "text-emerald-300" : "text-cyan-300"} />
      <span className="min-w-0">
        <span className="block font-mono text-[9px] uppercase tracking-[0.14em] text-slate-500">{label}</span>
        <span className={`block font-display text-base font-semibold tabular-nums ${done ? "text-slate-500 line-through" : "text-slate-100"}`}>{time ?? "Chưa rõ"}</span>
        {extra && <span className="block text-[11px] text-slate-400">{extra}</span>}
      </span>
      {done && <Check size={14} className="ml-auto text-emerald-300" />}
    </button>
  );
}

const fmtIn = (min) => (min >= 60 ? `còn ${Math.floor(min / 60)} giờ ${min % 60 ? `${min % 60} phút` : ""}`.trim() : `còn ${min} phút`);

export default function ActionHero({ view, days, selected, onSelect, hideTimes = false }) {
  const now = useNow(30000);
  if (!view) return null;
  const { score, archetype, train, handstandBlock, stats, daily, estimated, isToday } = view;
  const coffeeMin = toMin(daily?.coffee?.time);
  const coffeeExtra = isToday && coffeeMin != null
    ? (londonMin(now) < coffeeMin ? fmtIn(coffeeMin - londonMin(now)) : "đã qua giờ cà phê")
    : null;
  const title = trainTitleVi(train) ?? "Chưa có dữ liệu hôm nay";
  const sub = handstandBlock?.included
    ? `+ handstand ${handstandBlock.minutes} phút`
    : train?.type === "endurance" && train.minutes ? `${train.minutes[0]}-${train.minutes[1]} phút, nhịp nhẹ` : null;

  return (
    <section className="m12-card p-5 sm:p-6" aria-label="Hành động hôm nay">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500">
        {isToday ? "Hôm nay" : view.dateLabel}{estimated ? " · điểm ước tính" : ""}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-5">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-4xl font-bold leading-tight text-slate-100 sm:text-5xl">{title}</h2>
          {sub && <p className="mt-1 text-lg text-slate-300">{sub}</p>}
          <p className="mt-3 font-mono text-xs tabular-nums text-slate-400">
            HRV {stats.hrv ?? "-"} ms · Nhịp tim nghỉ {stats.rhr ?? "-"} · Ngủ {stats.sleepHours != null ? `${String(stats.sleepHours).replace(".", ",")} giờ` : "-"}
          </p>
          <span className="mt-3 inline-block rounded-full border px-3 py-1 font-display text-sm font-semibold tracking-[0.06em]"
            style={{ color: tone(archetype.color), borderColor: `${tone(archetype.color)}55`, background: `${tone(archetype.color)}1f` }}>
            {archetype.label}
          </span>
        </div>
        <Ring score={score} color={archetype.color} />
      </div>

      {!hideTimes && isToday && daily && (
        <div className="mt-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <TimeChip icon={Coffee} label="Cà phê cuối" time={daily.coffee?.time} extra={coffeeExtra} />
          <TimeChip icon={Utensils} label={daily.dinner?.footballEvening ? "Ăn chính xong" : "Ăn tối xong"} time={daily.dinner?.time} />
          <TimeChip icon={Moon} label="Đi ngủ" time={daily.bedtime?.time} />
          <TimeChip icon={Sunrise} label="Dậy mai" time={daily.wake?.time} />
        </div>
      )}
      {hideTimes && <p className="mt-4 font-mono text-[11px] text-slate-500">Giờ cà phê, ăn tối, ngủ và dậy được giữ riêng tư.</p>}
      {!isToday && <p className="mt-4 font-mono text-[11px] text-slate-500">Đang xem ngày cũ. Chỉ dẫn theo giờ chỉ có cho hôm nay.</p>}

      <div className="mt-5 flex items-center gap-2" role="tablist" aria-label="Chọn ngày">
        {days.map((d) => {
          const active = d.date === selected;
          return (
            <button key={d.date} role="tab" aria-selected={active} onClick={() => onSelect(d.date)}
              className={`flex flex-col items-center gap-1 rounded-xl px-2 py-1.5 transition focus-visible:ring-2 focus-visible:ring-cyan-300 ${active ? "bg-cyan-400/15" : "hover:bg-white/[0.04]"}`}>
              <span className={`h-2.5 w-2.5 rounded-full ${active ? "bg-cyan-300" : d.score != null ? "bg-slate-400" : "bg-slate-600"}`} />
              <span className={`font-mono text-[10px] tabular-nums ${active ? "text-cyan-200" : "text-slate-500"}`}>{d.label}</span>
              <span className={`font-mono text-[10px] tabular-nums ${active ? "text-slate-100" : "text-slate-500"}`}>{d.score ?? "-"}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
