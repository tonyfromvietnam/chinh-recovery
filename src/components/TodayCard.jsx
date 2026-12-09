/* M10 - The "Today" directives card: the five morning answers, each with the number behind it,
   plus handstand, mobility and football progress. Exact times are private: the public view
   (hideTimes) sees the session type and progress only. */
import React from "react";
import { Dumbbell, Coffee, Utensils, Moon, Sunrise, Hand, Footprints, Trophy } from "lucide-react";
import { Card, Eyebrow } from "./ui.jsx";

const TRAIN_TONE = { strength: "#22e58b", endurance: "#22d3ee", mobility: "#facc15", rest: "#fb5a6e", football: "#a78bfa" };

function Row({ icon: Icon, label, value, reason, tone }) {
  return (
    <div className="grid grid-cols-[28px_1fr] gap-3 border-t border-white/[0.06] py-3 first:border-t-0">
      <Icon size={18} className="mt-0.5 text-cyan-300" />
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">{label}</p>
        {value
          ? <p className="mt-0.5 font-display text-xl font-semibold tabular-nums" style={tone ? { color: tone } : undefined}>{value}</p>
          : <p className="mt-0.5 text-sm text-amber-200/90">Not enough data yet</p>}
        <p className="mt-0.5 font-mono text-[11px] text-slate-500">{reason}</p>
      </div>
    </div>
  );
}

export default function TodayCard({ daily, hideTimes = false }) {
  if (!daily) return null;
  const { train, coffee, dinner, bedtime, wake, handstand, mobilityWeek, football } = daily;
  const hp = handstand.progress;
  const block = handstand.block;
  return (
    <Card className="p-5 sm:p-6">
      <Eyebrow>Today</Eyebrow>
      <h2 className="mt-1 font-display text-2xl font-semibold text-slate-100">Your five answers</h2>

      <div className="mt-2 grid gap-x-8 lg:grid-cols-2">
        <div>
          <Row icon={Dumbbell} label="Train today" tone={TRAIN_TONE[train.type]}
            value={train.label} reason={train.reason} />
          <Row icon={Hand} label="Handstand"
            value={hp.status === "ready" ? `Rung ${hp.rung} · ${hp.rungName}` : `Rung ${hp.rung} · ${hp.rungName ?? "starting out"}`}
            reason={hp.status === "ready"
              ? `Best hold ${hp.bestHoldSec} s · ${hp.sessionsThisWeek} session${hp.sessionsThisWeek === 1 ? "" : "s"} this week. ${hp.criterion}`
              : hp.progress} />
          {block.included
            ? <p className="pb-3 pl-10 font-mono text-[11px] text-slate-500">Skill block today: {block.reason}</p>
            : <p className="pb-3 pl-10 font-mono text-[11px] text-slate-500">Skill block today: none. {block.reason}</p>}
        </div>
        {!hideTimes && (
          <div>
            <Row icon={Coffee} label="Last coffee" value={coffee.time} reason={coffee.reason} />
            <Row icon={Utensils} label={dinner.footballEvening ? "Main meal finished by" : "Dinner finished by"} value={dinner.time} reason={dinner.reason} />
            <Row icon={Moon} label="Bedtime tonight" value={bedtime.time} reason={bedtime.reason} />
            <Row icon={Sunrise} label="Wake tomorrow" value={wake.time} reason={wake.reason} />
          </div>
        )}
      </div>
      {hideTimes && <p className="mt-1 font-mono text-[11px] text-slate-500">Coffee, dinner, bed and wake times are kept private.</p>}

      <div className="mt-3 grid gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-2">
        <div className="flex items-start gap-2.5">
          <Footprints size={16} className="mt-0.5 shrink-0 text-cyan-300" />
          <div className="min-w-0">
            <p className="text-sm text-slate-200">Mobility this week: {mobilityWeek.days}/{mobilityWeek.target} days</p>
            <p className="font-mono text-[11px] text-slate-500">{mobilityWeek.status === "ready" ? mobilityWeek.reason : mobilityWeek.progress}</p>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <Trophy size={16} className="mt-0.5 shrink-0 text-cyan-300" />
          <div className="min-w-0">
            <p className="text-sm text-slate-200">Football: {football.matchesLogged} match{football.matchesLogged === 1 ? "" : "es"} logged</p>
            <p className="font-mono text-[11px] text-slate-500">{football.progress} {football.returnCriteria.note}</p>
          </div>
        </div>
      </div>
    </Card>
  );
}
