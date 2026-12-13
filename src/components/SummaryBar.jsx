import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

const CAD = (v) =>
  `$${Number(v).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} CAD`;

const money = (v) => (v > 0 ? `$${Number(v).toFixed(2)}` : "—");

// A summary card that opens a list of the sets with one signal. Picking a row jumps to that set in the grid.
function SignalDropdown({ stat, sets, onPick, onShowAll, onBrickLinkClick }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const list = sets
    .filter((s) => s.signal === stat.signal)
    .sort((a, b) => (b.profit || 0) - (a.profit || 0));

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`card w-full p-4 text-center hover:brightness-125 transition-all ${open ? "ring-1 ring-white/30" : ""}`}
      >
        <p className="text-[10px] text-slate-400 uppercase tracking-wider mb-1">{stat.label}</p>
        <p className={`text-lg font-black ${stat.color} leading-tight`}>{stat.value}</p>
        <p className="text-[10px] text-slate-400 mt-0.5 flex items-center justify-center gap-1">
          {stat.sub}
          <ChevronDown size={11} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </p>
      </button>

      {open && (
        <div className="absolute z-30 right-0 lg:left-1/2 lg:right-auto lg:-translate-x-1/2 mt-2 w-[min(92vw,22rem)] bg-lego-card border border-white/15 rounded-xl shadow-2xl overflow-hidden text-left">
          <div className="max-h-80 overflow-y-auto divide-y divide-white/5">
            {list.length === 0 ? (
              <p className="text-center text-slate-500 text-xs py-6">No sets in this category.</p>
            ) : (
              list.map((s) => (
                <div key={s.id} className="flex items-center gap-2 px-3 py-2 hover:bg-white/5 transition-colors">
                  <button
                    type="button"
                    onClick={() => { setOpen(false); onPick(s); }}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                    title="Show this set below"
                  >
                    <img
                      src={s.image_url}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 object-contain rounded bg-white/10 flex-shrink-0"
                      onError={(e) => { e.target.style.visibility = "hidden"; }}
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-white truncate">{s.name}</span>
                      <span className="block text-[10px] text-slate-400">
                        #{s.set_number}{s.condition === "used" ? " · used" : ""}
                      </span>
                    </span>
                  </button>
                  <span className="text-right flex-shrink-0">
                    <span className="block text-xs font-bold text-green-400">{money(s.current_value)}</span>
                    <span className="block text-[10px] text-slate-500">paid {money(s.cost)}</span>
                  </span>
                  {onBrickLinkClick && (
                    <button
                      type="button"
                      onClick={() => onBrickLinkClick(s)}
                      className="text-[10px] bg-lego-blue/10 hover:bg-lego-blue/20 border border-lego-blue/40 text-sky-300 px-2 py-1 rounded-lg font-bold flex-shrink-0"
                      title="Add to my BrickLink store"
                    >
                      + BL
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          {list.length > 0 && (
            <button
              type="button"
              onClick={() => { setOpen(false); onShowAll(stat.signal); }}
              className="w-full text-xs font-bold text-sky-300 hover:text-white bg-white/5 hover:bg-white/10 py-2 transition-colors"
            >
              Show all {list.length} below
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function SummaryBar({ summary, sets, onPickSet, onShowSignal, onBrickLinkClick }) {
  const profitPct =
    summary.total_cost > 0
      ? (((summary.total_market_value - summary.total_cost) / summary.total_cost) * 100).toFixed(1)
      : 0;

  const stats = [
    { label: "Total Sets", value: summary.total_sets, sub: "in inventory", color: "text-white" },
    { label: "Total Cost", value: CAD(summary.total_cost), sub: "invested", color: "text-slate-300" },
    { label: "Market Value", value: CAD(summary.total_market_value), sub: `+${profitPct}% overall`, color: "text-green-400" },
    { label: "Unrealized Gains", value: CAD(summary.total_profit_potential), sub: "if sold at BL avg", color: "text-yellow-400" },
    { label: "🔥 Strong Sell", value: summary.strong_sell_count, sub: "ready to flip", color: "text-green-400", signal: "Strong Sell" },
    { label: "👀 Consider", value: summary.consider_count, sub: "worth watching", color: "text-yellow-400", signal: "Consider" },
    { label: "💤 Hold", value: summary.hold_count, sub: "to keep", color: "text-slate-400", signal: "Hold" },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-8">
      {stats.map((s) =>
        s.signal ? (
          <SignalDropdown
            key={s.label}
            stat={s}
            sets={sets}
            onPick={onPickSet}
            onShowAll={onShowSignal}
            onBrickLinkClick={onBrickLinkClick}
          />
        ) : (
          <div key={s.label} className="card p-4 text-center">
            <p className="text-[10px] text-slate-400 uppercase tracking-wider mb-1">{s.label}</p>
            <p className={`text-lg font-black ${s.color} leading-tight`}>{s.value}</p>
            <p className="text-[10px] text-slate-400 mt-0.5">{s.sub}</p>
          </div>
        )
      )}
    </div>
  );
}
