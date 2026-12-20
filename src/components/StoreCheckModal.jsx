import { useEffect, useMemo, useRef, useState } from "react";
import { X, Loader2, RefreshCw, ExternalLink, CheckCircle2 } from "lucide-react";
import { inventoryLotUrl, LOT_GAP_MS, pause, repriceLotOnBrickLink } from "../lib/blListing.js";
import { fetchLivePrice } from "../lib/blPrice.js";
import { priceItem, repriceSuggestion, staleLots, untaggedParts } from "../lib/stale.js";

const money = (n) => `$${Number(n).toFixed(2)}`;
const CHECK_BATCH = 30;
const DAY_CHOICES = [90, 180, 365];

const lotName = (l) => [l.name || l.item_no, l.color_name && l.type === "PART" ? `(${l.color_name})` : ""].filter(Boolean).join(" ");

function LotRow({ lot, children }) {
  return (
    <div className="flex items-center gap-3 px-5 py-2 text-xs">
      <div className="flex-1 min-w-0">
        <p className="font-bold text-white truncate">{lotName(lot)}</p>
        <p className="text-slate-400 truncate">
          {lot.item_no} · {lot.condition === "N" ? "New" : "Used"} · ×{lot.qty}
          {lot.age != null && ` · listed ${lot.age} days ago`}
        </p>
      </div>
      {children}
      <a href={inventoryLotUrl(lot.inventory_id)} target="_blank" rel="noreferrer" className="text-slate-500 hover:text-white shrink-0" title="Open in BrickLink"><ExternalLink size={13} /></a>
    </div>
  );
}

// Looks over your BrickLink store: lots that have sat a long time (with the market price next to yours, and a one-tap
// reprice), and parts with no bin tag that the location rules can't place.
export function StoreCheckModal({ onClose }) {
  const [state, setState] = useState({ loading: true, error: "", lots: [] });
  const [tab, setTab] = useState("stale");
  const [days, setDays] = useState(180);
  const [market, setMarket] = useState({}); // inventory_id → price entry, or null when the lookup failed
  const [applied, setApplied] = useState({}); // inventory_id → new price, or { error }
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const stopRef = useRef(false);

  const load = () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    fetch("/api/admin/bl-lots", { cache: "no-store" })
      .then(async (resp) => {
        const body = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(body.error || `Couldn't load your store (${resp.status}).`);
        setState({ loading: false, error: "", lots: body.lots || [] });
      })
      .catch((e) => setState({ loading: false, error: e.message || "Couldn't reach the server.", lots: [] }));
  };
  useEffect(load, []);

  const stale = useMemo(() => staleLots(state.lots, { days }), [state.lots, days]);
  const untagged = useMemo(() => untaggedParts(state.lots), [state.lots]);
  const rows = useMemo(
    () =>
      stale
        .map((lot) => ({ lot, s: market[lot.inventory_id] ? repriceSuggestion(lot, market[lot.inventory_id]) : null }))
        .sort((a, b) => Number(!!b.s?.worth) - Number(!!a.s?.worth) || b.lot.age - a.lot.age),
    [stale, market]
  );
  const todo = rows.filter((r) => r.s?.worth && applied[r.lot.inventory_id] === undefined);
  const unchecked = stale.filter((l) => market[l.inventory_id] === undefined);

  const checkNext = async () => {
    stopRef.current = false;
    setChecking(true);
    const batch = unchecked.slice(0, CHECK_BATCH);
    let next = 0;
    const worker = async () => {
      while (next < batch.length && !stopRef.current) {
        const lot = batch[next++];
        try {
          const entry = await fetchLivePrice(priceItem(lot));
          setMarket((m) => ({ ...m, [lot.inventory_id]: entry }));
        } catch {
          setMarket((m) => ({ ...m, [lot.inventory_id]: null }));
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setChecking(false);
  };

  const apply = async (list) => {
    setApplying(true);
    for (const { lot, s } of list) {
      try {
        await repriceLotOnBrickLink(lot.inventory_id, s.suggested, lot.price);
        setApplied((a) => ({ ...a, [lot.inventory_id]: s.suggested }));
      } catch (e) {
        setApplied((a) => ({ ...a, [lot.inventory_id]: { error: e.message } }));
        if (/rate limiting/i.test(e.message)) break;
      }
      await pause(LOT_GAP_MS);
    }
    setApplying(false);
  };

  const tabBtn = (id, label) => (
    <button onClick={() => setTab(id)} className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${tab === id ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-card border-white/10 text-slate-400 hover:text-white"}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && !applying && onClose()}>
      <div className="card w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="flex items-start gap-3 p-5 pb-3">
          <div className="flex-1">
            <p className="text-xs font-semibold text-lego-yellow uppercase tracking-widest">Store check</p>
            <h2 className="text-lg font-black text-white">Slow lots and missing bin tags</h2>
          </div>
          <button onClick={load} disabled={state.loading} className="text-slate-400 hover:text-white" title="Reload your store"><RefreshCw size={16} className={state.loading ? "animate-spin" : ""} /></button>
          <button onClick={onClose} disabled={applying} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <div className="flex items-center gap-2 px-5 pb-3">
          {tabBtn("stale", `Slow lots (${stale.length})`)}
          {tabBtn("untagged", `No bin tag (${untagged.length})`)}
        </div>

        {state.loading && !state.lots.length ? (
          <p className="px-5 pb-6 text-xs text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Reading your store…</p>
        ) : state.error ? (
          <p className="px-5 pb-6 text-xs text-red-300" role="alert">{state.error}</p>
        ) : tab === "stale" ? (
          <>
            <div className="flex flex-wrap items-center gap-2 px-5 pb-3 text-xs">
              <span className="text-slate-400">Listed more than</span>
              {DAY_CHOICES.map((d) => (
                <button key={d} onClick={() => setDays(d)} className={`px-2.5 py-1 rounded-lg ${days === d ? "bg-white/15 text-white" : "bg-white/5 text-slate-400 hover:text-white"}`}>{d} days</button>
              ))}
              <span className="flex-1" />
              {checking ? (
                <button onClick={() => (stopRef.current = true)} className="px-3 py-1.5 rounded-lg bg-white/5 text-slate-300 font-bold flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Checking… stop</button>
              ) : (
                <button onClick={checkNext} disabled={!unchecked.length || applying} className="px-3 py-1.5 rounded-lg bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white font-bold">
                  {unchecked.length ? `Check market prices (next ${Math.min(CHECK_BATCH, unchecked.length)})` : "All checked"}
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto border-y border-white/10 divide-y divide-white/5">
              {rows.length === 0 && <p className="text-center text-slate-500 text-sm py-10">No lots have been listed that long.</p>}
              {rows.slice(0, 200).map(({ lot, s }) => {
                const done = applied[lot.inventory_id];
                return (
                  <LotRow key={lot.inventory_id} lot={lot}>
                    <div className="text-right shrink-0">
                      <p className="text-slate-300">Yours {money(lot.price)}</p>
                      {market[lot.inventory_id] === undefined ? (
                        <p className="text-slate-600">not checked</p>
                      ) : market[lot.inventory_id] === null ? (
                        <p className="text-red-300">lookup failed</p>
                      ) : s.suggested > 0 ? (
                        <p className={s.worth ? "text-amber-300 font-bold" : "text-slate-500"}>
                          Market {money(s.suggested)}{s.change !== null && ` (${s.change > 0 ? "+" : ""}${s.change}%)`}
                        </p>
                      ) : (
                        <p className="text-slate-500">no sales data</p>
                      )}
                    </div>
                    <div className="w-24 shrink-0 text-right">
                      {typeof done === "number" ? (
                        <span className="text-green-400 font-bold flex items-center justify-end gap-1"><CheckCircle2 size={13} /> {money(done)}</span>
                      ) : done?.error ? (
                        <span className="text-red-300" title={done.error}>failed</span>
                      ) : s?.worth ? (
                        <button disabled={applying} onClick={() => apply([{ lot, s }])} className="px-2.5 py-1 rounded-lg bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white font-bold">Set {money(s.suggested)}</button>
                      ) : null}
                    </div>
                  </LotRow>
                );
              })}
              {rows.length > 200 && <p className="text-center text-slate-500 text-xs py-3">Showing the 200 oldest of {rows.length}.</p>}
            </div>
            <div className="p-5 pt-3 flex gap-2">
              <button onClick={onClose} disabled={applying} className="flex-1 bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-bold py-2.5 rounded-xl">Close</button>
              <button onClick={() => apply(todo)} disabled={!todo.length || applying} className="flex-[2] flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-sm font-bold py-2.5 rounded-xl">
                {applying ? <><Loader2 size={15} className="animate-spin" /> Updating…</> : `Set ${todo.length} suggested price${todo.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="px-5 pb-3 text-xs text-slate-400">Parts with no remark that the location rules can't place either, so Orders and Find say "find by part number". Add a bin tag in BrickLink and they show up properly.</p>
            <div className="flex-1 overflow-y-auto border-t border-white/10 divide-y divide-white/5">
              {untagged.length === 0 && <p className="text-center text-slate-500 text-sm py-10">Every part has a place.</p>}
              {untagged.slice(0, 300).map((lot) => <LotRow key={lot.inventory_id} lot={lot} />)}
              {untagged.length > 300 && <p className="text-center text-slate-500 text-xs py-3">Showing 300 of {untagged.length}.</p>}
            </div>
            <div className="p-5 pt-3"><button onClick={onClose} className="w-full bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-bold py-2.5 rounded-xl">Close</button></div>
          </>
        )}
      </div>
    </div>
  );
}
