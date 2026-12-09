/* M12 - Personal touches: the sticky note (one handwritten line from today's numbers),
   streak counters, and the signature footer. Owner only. */
import React from "react";
import { Flame, MoonStar, Dumbbell, Hand } from "lucide-react";

export function StickyNote({ note, dateLabel }) {
  if (!note) return null;
  return (
    <div className="sticky-note relative max-w-xs px-4 pb-3 pt-4" role="note">
      <p className="font-hand text-xl leading-snug">{note.text}</p>
      <p className="mt-1 text-right font-hand text-base opacity-70">{dateLabel}</p>
    </div>
  );
}

export function StreakRow({ streaks }) {
  if (!streaks) return null;
  const items = [
    { icon: MoonStar, label: `Ngủ đủ ${String(streaks.sleepNeedH).replace(".", ",")}h`, value: `${streaks.sleepStreak} đêm` },
    { icon: Dumbbell, label: "Tuần này", value: `${streaks.sessionsThisWeek} buổi tập` },
    { icon: Hand, label: "Handstand", value: `${streaks.handstandSessions} buổi` },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500"><Flame size={12} className="text-amber-300" /> Chuỗi</span>
      {items.map(({ icon: Icon, label, value }) => (
        <span key={label} className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1.5 text-xs text-slate-300">
          <Icon size={13} className="text-cyan-300" /> {label}: <strong className="font-semibold text-slate-100">{value}</strong>
        </span>
      ))}
    </div>
  );
}

export function SignatureFooter({ viewer = false }) {
  return (
    <footer className="mt-8 flex flex-wrap items-end justify-between gap-3 border-t border-white/[0.06] pt-4">
      <p className="font-mono text-[11px] text-slate-500">
        {viewer ? "Bản công khai, chỉ xem. Giờ giấc và lý do ngày nghỉ được giữ riêng tư." : "CHINH · Dữ liệu vòng Amazfit · London"}
      </p>
      <p className="font-hand text-3xl leading-none text-slate-300" aria-label="Chinh">Chinh</p>
    </footer>
  );
}
