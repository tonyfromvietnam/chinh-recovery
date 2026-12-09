/* M12 - Slim live status bar: London weather (Open-Meteo, graceful fallback), the London
   clock ticking each second, and the strap sync indicator. */
import React, { useState, useEffect } from "react";
import { MapPin, RefreshCw } from "lucide-react";

export function useNow(stepMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(t);
  }, [stepMs]);
  return now;
}

const londonParts = (ms) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { h: Number(get("hour")) % 24, m: Number(get("minute")), s: Number(get("second")) };
};
export const londonMin = (ms) => { const p = londonParts(ms); return p.h * 60 + p.m; };
export const londonClock = (ms) => {
  const p = londonParts(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(p.h)}:${pad(p.m)}:${pad(p.s)}`;
};
export const londonDateVi = (ms) => new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Europe/London", weekday: "long", day: "numeric", month: "numeric", year: "numeric",
}).format(new Date(ms));

const WMO_VI = (code) => {
  if (code == null) return null;
  if (code === 0) return "Trời quang";
  if (code <= 2) return "Ít mây";
  if (code === 3) return "Nhiều mây";
  if (code === 45 || code === 48) return "Sương mù";
  if (code >= 51 && code <= 57) return "Mưa phùn";
  if (code >= 61 && code <= 67) return "Mưa";
  if (code >= 71 && code <= 77) return "Tuyết";
  if (code >= 80 && code <= 82) return "Mưa rào";
  if (code >= 95) return "Dông";
  return "Thời tiết London";
};

const CURRENT_URL = "https://api.open-meteo.com/v1/forecast?latitude=51.5074&longitude=-0.1278"
  + "&current=temperature_2m,weather_code&timezone=Europe%2FLondon";

export default function LiveBar({ weather = null, syncAt = null, viewer = false }) {
  const now = useNow(1000);
  const [current, setCurrent] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetch(CURRENT_URL)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (!cancelled && json?.current) setCurrent(json.current); })
      .catch(() => { /* fall back to the daily weather the dashboard already has */ });
    return () => { cancelled = true; };
  }, []);

  const weatherText = current
    ? `${Math.round(current.temperature_2m)}°C · ${WMO_VI(current.weather_code)}`
    : Number.isFinite(weather?.maxTempC)
      ? `Cao nhất ${Math.round(weather.maxTempC)}°C hôm nay`
      : null;
  const syncText = viewer
    ? "Cập nhật mỗi sáng"
    : syncAt
      ? `Đồng bộ vòng lúc ${new Date(syncAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}`
      : "Chưa đồng bộ hôm nay";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-white/[0.07] pb-3 font-mono text-[11px] text-slate-400">
      <span className="flex items-center gap-1.5">
        <MapPin size={12} className="text-cyan-300" /> London{weatherText ? ` · ${weatherText}` : ""}
      </span>
      <span className="tabular-nums text-slate-300">{londonClock(now)}</span>
      <span className="capitalize">{londonDateVi(now)}</span>
      <span className="ml-auto flex items-center gap-1.5">
        <span className={`live-dot h-2 w-2 rounded-full ${syncAt || viewer ? "bg-emerald-400" : "bg-slate-500"}`} aria-hidden="true" />
        <RefreshCw size={11} /> {syncText}
      </span>
    </div>
  );
}
