import { useEffect, useMemo, useState } from "react";
import { X, Loader2, RefreshCw } from "lucide-react";
import { monthlySales, salesTotals, soldTotals, themeReturns } from "../lib/sales.js";
import { DecimalField } from "./NumberFields.jsx";
import { inputCls } from "./usedPartsShared.jsx";

const money = (n) => `$${Number(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const FEE_KEY = "sales_fee_pct";
const pctText = (v) => (v === null ? "—" : `${v}%`);
const monthLabel = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", year: "2-digit", timeZone: "UTC" });

// Money in from BrickLink orders by month, plus what sold sets really returned compared with what the stock is predicted to.
export function SalesReportModal({ soldSets, stock, onClose }) {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [feePct, setFeePct] = useState(() => localStorage.getItem(FEE_KEY) || "");

  const load = (fresh) => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    fetch(`/api/sales${fresh ? "?fresh=1" : ""}`, { cache: "no-store" })
      .then(async (resp) => {
        const body = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(body.error || `Couldn't load sales (${resp.status}).`);
        setState({ loading: false, error: "", data: body });
      })
      .catch((e) => setState({ loading: false, error: e.message || "Couldn't reach the server.", data: null }));
  };
  useEffect(() => load(false), []);

  const months = useMemo(() => monthlySales(state.data?.orders || []), [state.data]);
  const totals = useMemo(() => salesTotals(months, feePct), [months, feePct]);
  const peak = Math.max(1, ...months.map((m) => m.total));
  const sold = useMemo(() => soldTotals(soldSets), [soldSets]);
  const themes = useMemo(() => themeReturns(soldSets, stock).filter((t) => t.sold > 0 || t.stock > 0), [soldSets, stock]);
  const currencies = [...new Set((state.data?.orders || []).map((o) => o.currency).filter(Boolean))];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-3xl max-h-[92vh] overflow-y-auto p-6 flex flex-col gap-5">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-xs font-semibold text-lego-yellow uppercase tracking-widest">Sales report</p>
            <h2 className="text-lg font-black text-white">How the business is doing</h2>
          </div>
          <button onClick={() => load(true)} disabled={state.loading} className="text-slate-400 hover:text-white" title="Reload from BrickLink"><RefreshCw size={16} className={state.loading ? "animate-spin" : ""} /></button>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <section>
          <h3 className="text-sm font-bold text-white mb-2">BrickLink orders, last 12 months</h3>
          {state.loading && !state.data ? (
            <p className="text-xs text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Reading your orders…</p>
          ) : state.error ? (
            <p className="text-xs text-red-300" role="alert">{state.error}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                {[
                  ["Orders", totals.orders, `${totals.items} items`],
                  ["Sales", money(totals.total), `${money(totals.subtotal)} items + ${money(totals.shipping)} shipping`],
                  ["Average order", money(totals.average), ""],
                  [feePct ? "After fees" : "Fees", feePct ? money(totals.subtotal - totals.fees) : "—", feePct ? `${money(totals.fees)} at ${feePct}% of items` : "enter your fee % below"],
                ].map(([label, value, sub]) => (
                  <div key={label} className="bg-white/5 rounded-xl p-3">
                    <p className="text-[10px] text-slate-400 uppercase tracking-wider">{label}</p>
                    <p className="text-lg font-black text-white">{value}</p>
                    <p className="text-[10px] text-slate-500">{sub}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400 mb-3">
                BrickLink + payment fee %
                <DecimalField className={`${inputCls} w-20`} value={feePct} placeholder="0" onChange={(v) => { setFeePct(v); localStorage.setItem(FEE_KEY, v); }} />
                <span className="text-slate-500">(the API doesn't report fees; take it from your BrickLink statement)</span>
              </div>
              <div className="flex flex-col gap-1">
                {months.map((m) => (
                  <div key={m.month} className="flex items-center gap-2 text-xs">
                    <span className="w-14 text-slate-400 shrink-0">{monthLabel(m.month)}</span>
                    <div className="flex-1 h-4 bg-white/5 rounded overflow-hidden"><div className="h-full bg-lego-blue" style={{ width: `${(m.total / peak) * 100}%` }} /></div>
                    <span className="w-24 text-right font-bold text-white shrink-0">{money(m.total)}</span>
                    <span className="w-16 text-right text-slate-500 shrink-0">{m.orders} order{m.orders === 1 ? "" : "s"}</span>
                  </div>
                ))}
              </div>
              {currencies.length > 1 && <p className="text-[11px] text-amber-300 mt-2">Orders in more than one currency ({currencies.join(", ")}); totals use BrickLink's converted amounts where it gave them.</p>}
            </>
          )}
        </section>

        <section>
          <h3 className="text-sm font-bold text-white mb-1">Sold sets: what they really returned</h3>
          <p className="text-xs text-slate-400 mb-2">
            {sold.count} sold for {money(sold.revenue)}, profit {money(sold.profit)}, return {pctText(sold.realized)} on cost. "Predicted" is what the sets still in stock should return at today's market value.
          </p>
          <div className="text-xs">
            <div className="grid grid-cols-[1fr_3rem_4rem_3rem_4rem] gap-2 px-2 py-1 text-[10px] uppercase tracking-wider text-slate-500">
              <span>Theme</span><span className="text-right">Sold</span><span className="text-right">Realized</span><span className="text-right">In stock</span><span className="text-right">Predicted</span>
            </div>
            {themes.map((t) => (
              <div key={t.theme} className="grid grid-cols-[1fr_3rem_4rem_3rem_4rem] gap-2 px-2 py-1 border-t border-white/5 text-slate-200">
                <span className="truncate">{t.theme}</span>
                <span className="text-right">{t.sold}</span>
                <span className={`text-right font-bold ${t.realized === null ? "text-slate-500" : t.realized >= 0 ? "text-green-400" : "text-red-400"}`}>{pctText(t.realized)}</span>
                <span className="text-right">{t.stock}</span>
                <span className="text-right text-slate-300">{pctText(t.predicted)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
