import { priceTrend, sparkPoints } from "../lib/priceTrend.js";

/** A small line of the set's market value over time, with the move over the last month. Shows nothing without history. */
export function PriceTrend({ points }) {
  const trend = priceTrend(points);
  if (!trend) return null;
  const up = trend.change > 0;
  const tone = trend.change === 0 ? "text-slate-400" : up ? "text-green-400" : "text-red-400";
  return (
    <div className="flex items-center gap-2" title={`Market value since ${trend.since}`}>
      <svg viewBox="0 0 100 24" className={`w-20 h-6 shrink-0 ${tone}`} aria-hidden="true">
        <polyline points={sparkPoints(trend.series)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <span className={`text-xs font-bold ${tone}`}>
        {trend.change === 0 ? "No change" : `${up ? "▲" : "▼"} ${Math.abs(trend.change)}%`}
      </span>
      <span className="text-[10px] text-slate-500">since {trend.since}</span>
    </div>
  );
}
