/* M11 - Analysis: what drives your mornings, what each habit costs, and what to do about it.
   Every number waits for its gate; below the gate the card shows progress, not a verdict. */
import React, { useMemo } from "react";
import { FlaskConical, ArrowRight } from "lucide-react";
import { Card, CardHeader, VERDICT_TONE } from "./ui.jsx";
import { analyseAll, estimateSleepNeed, baselineMap, ANALYSIS } from "../engine.js";

function Progress({ n, needed }) {
  return (
    <span className="font-mono text-[11px] text-slate-500">
      {Math.min(n, needed)}/{needed}
      <span className="ml-2 inline-block h-1 w-16 overflow-hidden rounded-full bg-slate-700/50 align-middle">
        <span className="block h-full bg-cyan-300/70" style={{ width: `${Math.min(1, n / needed) * 100}%` }} />
      </span>
    </span>
  );
}

function Section({ title, sub, children }) {
  return (
    <div className="mt-6">
      <p className="text-sm font-semibold text-slate-200">{title}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
      {children}
    </div>
  );
}

const signed = (v, unit = "") => `${v > 0 ? "+" : ""}${v}${unit}`;

export default function AnalysisCard({ history, today }) {
  const a = useMemo(() => {
    const need = estimateSleepNeed(history, baselineMap(history)).hours;
    return analyseAll(history, today, { sleepNeedH: need });
  }, [history, today]);
  const { digest, drivers, tags, sleepDebt, bedtimeWindow, consistency, kinetics, predictive, audit } = a;
  const maxBin = Math.max(1, ...bedtimeWindow.bins.map((b) => Math.abs(b.meanHrvPct)));

  return (
    <Card className="p-5 sm:p-6">
      <CardHeader eyebrow="Analysis" title="From data to decisions"
        sub="Drivers, habit effects and sleep patterns from your own history. A finding appears only once its data gate is met."
        right={<FlaskConical size={20} className="text-cyan-300" />} />

      <Section title="This week's digest" sub="Up to five findings, each with the number behind it and one concrete action.">
        {digest.findings.length ? (
          <ul className="mt-3 space-y-2">
            {digest.findings.map((f) => (
              <li key={f.title} className="rounded-xl border border-white/[0.05] bg-slate-900/40 p-3">
                <p className="text-sm font-semibold text-slate-100">{f.title}</p>
                <p className="mt-0.5 text-xs text-slate-400">{f.finding}</p>
                <p className="mt-1.5 flex items-start gap-1.5 text-xs text-cyan-200">
                  <ArrowRight size={13} className="mt-0.5 shrink-0" />{f.action}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-3 rounded-xl bg-slate-900/40 p-3 text-xs text-slate-400">
            <p className="text-slate-300">Nothing passes its gate yet. Collecting:</p>
            <ul className="mt-1 list-inside list-disc space-y-0.5">
              {digest.progress.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </div>
        )}
      </Section>

      <Section title="What drives your mornings" sub={`Spearman correlation over the last ${ANALYSIS.windowDays} days. A driver is ranked from ${ANALYSIS.driverMinPairs} day pairs.`}>
        {drivers.ranked.length ? (
          <ul className="mt-3 space-y-1.5">
            {drivers.ranked.slice(0, 6).map((r) => (
              <li key={`${r.driver}-${r.outcome}`} className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg bg-slate-900/40 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <span className="text-slate-200">{r.driverLabel}</span>
                  <span className="text-slate-500"> → {r.outcomeLabel}</span>
                  <span className="relative mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-slate-700/50">
                    <span className={`absolute top-0 h-full ${r.r >= 0 ? "bg-emerald-300/80" : "bg-rose-300/80"}`}
                      style={{ left: r.r >= 0 ? "50%" : `${50 + r.r * 50}%`, width: `${Math.abs(r.r) * 50}%` }} />
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400">r = {r.r} · {r.strength} · n {r.n}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-400">
            Still collecting pairs. Closest: {drivers.pending[0]
              ? `${drivers.pending[0].driverLabel} (${drivers.pending[0].n}/${drivers.pending[0].needed})`
              : "no driver has pairs yet"}.
          </p>
        )}
      </Section>

      <Section title="What your habits cost" sub={`Each pattern against the rest, next-morning HRV first. Needs ${ANALYSIS.tagMinEach} days with and ${ANALYSIS.tagMinEach} without.`}>
        <ul className="mt-3 space-y-1.5">
          {tags.map((t) => {
            const o = t.outcomes.nextHrvPct;
            return (
              <li key={t.tag} className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg bg-slate-900/40 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <span className="text-slate-200">{t.label}</span>
                  <span className="ml-2 font-mono text-[11px] text-slate-500">
                    {t.verdict === "not enough data" ? t.progress
                      : `HRV ${signed(o.diff, " %")} (CI ${o.ci95[0]} to ${o.ci95[1]}) · RHR ${signed(t.outcomes.nextRhr.diff, " bpm")} · score ${signed(t.outcomes.nextScore.diff, " pts")}`}
                  </span>
                </div>
                <span className={`rounded-md px-2 py-0.5 font-mono text-[11px] ${VERDICT_TONE[t.verdict]}`}>{t.verdict}</span>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Sleep: debt, window, rhythm" sub="Against your learned sleep need where CHINH knows it.">
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-white/[0.05] bg-slate-900/40 p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">Sleep debt · {ANALYSIS.sleepLedgerDays} days</p>
            <p className="mt-1 font-display text-xl font-semibold text-slate-100">{sleepDebt.debtH} h</p>
            <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-slate-700/50">
              <span className={`block h-full ${sleepDebt.debtH >= ANALYSIS.sleepDebtFindingH ? "bg-amber-300/80" : "bg-emerald-300/70"}`}
                style={{ width: `${Math.min(100, sleepDebt.debtH * 10)}%` }} />
            </span>
            <p className="mt-1 text-[11px] text-slate-500">Shortfall {sleepDebt.shortfallH} h, repaid {sleepDebt.surplusH} h · avg {sleepDebt.avgH ?? "-"} h vs {sleepDebt.needH} h need</p>
          </div>
          <div className="rounded-xl border border-white/[0.05] bg-slate-900/40 p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">Best bedtime window</p>
            {bedtimeWindow.best ? (
              <>
                <p className="mt-1 font-display text-xl font-semibold text-emerald-300">{bedtimeWindow.best.label}</p>
                <p className="text-[11px] text-slate-500">HRV {signed(bedtimeWindow.best.meanHrvPct, " %")} over {bedtimeWindow.best.n} nights · your average {bedtimeWindow.currentAvgBed}</p>
              </>
            ) : (
              <>
                <p className="mt-1 font-display text-xl font-semibold text-slate-300">Collecting</p>
                <Progress n={Math.max(0, ...bedtimeWindow.bins.map((b) => b.n))} needed={bedtimeWindow.needed} />
                <p className="mt-1 text-[11px] text-slate-500">nights in the fullest 30-min bedtime slot</p>
              </>
            )}
            {bedtimeWindow.bins.length > 1 && (
              <div className="mt-2 flex items-end gap-1" aria-hidden="true">
                {bedtimeWindow.bins.map((b) => (
                  <span key={b.start} title={`${b.label}: ${signed(b.meanHrvPct, " %")} (${b.n})`}
                    className={`w-3 rounded-t ${b.ready ? "bg-cyan-300/70" : "bg-slate-600/60"}`}
                    style={{ height: `${6 + (Math.abs(b.meanHrvPct) / maxBin) * 26}px` }} />
                ))}
              </div>
            )}
          </div>
          <div className="rounded-xl border border-white/[0.05] bg-slate-900/40 p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">Sleep rhythm · {ANALYSIS.consistencyDays} days</p>
            {consistency.ready ? (
              <>
                <p className="mt-1 font-display text-xl font-semibold text-slate-100">±{consistency.bedSdMin} / ±{consistency.wakeSdMin} min</p>
                <p className="text-[11px] text-slate-500">Bed {consistency.avgBed}, wake {consistency.avgWake} (SD of each)</p>
              </>
            ) : (
              <>
                <p className="mt-1 font-display text-xl font-semibold text-slate-300">Collecting</p>
                <Progress n={Math.min(consistency.nBed, consistency.nWake)} needed={consistency.needed} />
              </>
            )}
          </div>
        </div>
      </Section>

      <Section title="Recovery after hard days" sub="Days until HRV is back inside your normal range after football or a top-quartile load day.">
        {kinetics.ready ? (
          <p className="mt-2 text-sm text-slate-300">
            Median <span className="font-semibold text-slate-100">{kinetics.medianDays} days</span> (range {kinetics.minDays}-{kinetics.maxDays})
            across {kinetics.recovered} hard days{kinetics.censored ? `, ${kinetics.censored} not recovered inside ${ANALYSIS.kineticsLookaheadDays} days` : ""}.
          </p>
        ) : (
          <p className="mt-2 text-sm text-slate-400">Recovered hard days so far: <Progress n={kinetics.recovered} needed={kinetics.needed} /></p>
        )}
      </Section>

      <Section title="Do the score and the advice hold up?" sub="Checked against your workout log (easy / right / failed and reps hit).">
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-xl border border-white/[0.05] bg-slate-900/40 p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">Predictive check</p>
            {predictive.ready ? (
              <ul className="mt-1 space-y-0.5 text-xs text-slate-400">
                {predictive.parts.map((p) => (
                  <li key={p.key} className="flex justify-between">
                    <span className="capitalize">{p.key === "autonomic" ? "HRV & RHR" : p.key}</span>
                    <span className="font-mono">r = {p.r} · {p.strength}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p className="mt-1 text-xs text-slate-400">Logged sessions with a same-day score:</p>
                <Progress n={predictive.n} needed={predictive.needed} />
              </>
            )}
          </div>
          <div className="rounded-xl border border-white/[0.05] bg-slate-900/40 p-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">Advice audit</p>
            {audit.recording ? (
              <ul className="mt-1 space-y-0.5 text-xs text-slate-400">
                {audit.byType.filter((t) => t.n > 0).map((t) => (
                  <li key={t.decision} className="flex justify-between">
                    <span>{t.label}</span>
                    <span className="font-mono">{t.ready ? `${t.agreeRate} % matched (n ${t.n})` : `${t.n}/${t.needed}`}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-slate-400">Morning decisions start being recorded with this version; the audit fills in from there.</p>
            )}
          </div>
        </div>
      </Section>
    </Card>
  );
}
