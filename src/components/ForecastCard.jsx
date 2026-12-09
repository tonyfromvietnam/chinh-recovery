/* M12 - "Dự đoán sáng mai": tonight's bedtime slider drives tomorrow's forecast from the
   owner's own sleep-to-HRV regression (engine forecastTomorrow). Owner only: it works with
   exact bed and wake times, so the dashboard never renders it for visitors. */
import React, { useState, useMemo } from "react";
import { Sunrise } from "lucide-react";
import { forecastTomorrow, toMin, fromMin } from "../engine.js";
import { tone } from "../theme.js";

const VERDICT = {
  heavy: (f) => `Ngủ ${fromMin(f.bed)}: sáng mai khoảng ${f.score.lo}-${f.score.hi}, tập nặng được.`,
  moderate: (f) => `Ngủ ${fromMin(f.bed)}: sáng mai khoảng ${f.score.lo}-${f.score.hi}, tập vừa phải.`,
  light: (f) => `Ngủ ${fromMin(f.bed)}: sáng mai khoảng ${f.score.lo}-${f.score.hi}, nên tập nhẹ.`,
  recover: (f) => `Ngủ ${fromMin(f.bed)}: sáng mai khoảng ${f.score.lo}-${f.score.hi}, ưu tiên hồi phục.`,
};

function Out({ label, value, unit }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-center">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-slate-500">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-slate-100">{value}<span className="ml-0.5 text-sm text-slate-500">{unit}</span></p>
    </div>
  );
}

export default function ForecastCard({ history, today, daily, sleepNeedH }) {
  const wakeMin = toMin(daily?.wake?.time);
  const defaultBed = toMin(daily?.bedtime?.time);
  const [bed, setBed] = useState(() => (defaultBed != null ? (defaultBed < 720 ? defaultBed + 1440 : defaultBed) : 1350));
  const f = useMemo(
    () => forecastTomorrow(history, today, { bedtimeMin: bed % 1440, wakeMin, sleepNeedH }),
    [history, today, bed, wakeMin, sleepNeedH]);
  const compare = useMemo(() => [1350, 1410].map((b) => ({
    bed: b,
    f: forecastTomorrow(history, today, { bedtimeMin: b % 1440, wakeMin, sleepNeedH }),
  })), [history, today, wakeMin, sleepNeedH]);

  return (
    <section className="m12-card p-5 sm:p-6" aria-label="Dự đoán sáng mai">
      <div className="flex items-center gap-2">
        <Sunrise size={16} className="text-cyan-300" />
        <h2 className="font-display text-xl font-semibold text-slate-100">Dự đoán sáng mai</h2>
      </div>

      {f.status !== "ready" ? (
        <p className="mt-3 text-sm text-slate-400">
          {wakeMin == null
            ? "Chưa dự đoán được: cần giờ dậy mai trong Cài đặt để tính giấc ngủ đêm nay."
            : `Chưa dự đoán được: cần ${f.needed} đêm có giấc ngủ và HRV, hiện có ${f.n} đêm.`}
        </p>
      ) : (
        <>
          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <label htmlFor="forecast-bed" className="text-sm text-slate-300">Giờ đi ngủ tối nay</label>
              <span className="font-mono text-base tabular-nums text-cyan-300">{fromMin(bed)}</span>
            </div>
            <input id="forecast-bed" type="range" min={1290} max={1470} step={15} value={bed}
              onChange={(e) => setBed(Number(e.target.value))} className="chinh-range mt-2 w-full" />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
              <span>21:30</span><span>Dậy {daily.wake.time}</span><span>00:30</span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <Out label="HRV dự đoán" value={f.hrv.pred} unit="ms" />
            <Out label="Nhịp tim nghỉ" value={f.rhr.pred} unit="bpm" />
            <Out label="Điểm sẵn sàng" value={`${f.score.lo}-${f.score.hi}`} unit="" />
          </div>
          <p className="mt-3 text-base font-medium text-slate-100">{VERDICT[f.band]({ ...f, bed })}</p>

          <div className="mt-4 space-y-2">
            {compare.map(({ bed: b, f: cf }) => cf.status === "ready" && (
              <div key={b} className="grid grid-cols-[52px_1fr_64px] items-center gap-3 text-xs">
                <span className="font-mono tabular-nums text-slate-400">{fromMin(b)}</span>
                <div className="h-2 overflow-hidden rounded-full bg-slate-700/50">
                  <div className="h-full rounded-full transition-all duration-500" style={{ width: `${cf.score.mid}%`, background: tone("#22e58b") }} />
                </div>
                <span className="text-right font-mono tabular-nums text-slate-300">{cf.score.lo}-{cf.score.hi}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 font-mono text-[11px] text-slate-500">
            Mô hình từ {f.n} đêm dữ liệu thật của bạn (ngủ thêm 1 giờ đi cùng HRV {f.hrv.slope > 0 ? "+" : ""}{String(f.hrv.slope).replace(".", ",")} ms){f.preliminary ? ", sơ bộ" : ""}. Ngủ khoảng {String(f.sleepH).replace(".", ",")} giờ đêm nay.
          </p>
        </>
      )}
    </section>
  );
}
