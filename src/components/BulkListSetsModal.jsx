import { useMemo, useRef, useState } from "react";
import { X, Loader2, CheckCircle2, AlertTriangle, ExternalLink, Store } from "lucide-react";
import { addSetToBrickLink, inventoryLotUrl, LOT_GAP_MS, pause } from "../lib/blListing.js";
import { bulkItemNo, bulkRequest, bulkRows } from "../lib/bulkSets.js";
import { stockKey, useStoreInventory } from "../lib/storeInventory.jsx";
import { DecimalField } from "./NumberFields.jsx";
import { inputCls } from "./usedPartsShared.jsx";

const money = (n) => `$${Number(n).toFixed(2)}`;
const SIGNAL_TONE = {
  "Strong Sell": "text-green-400",
  Consider: "text-yellow-400",
  Hold: "text-slate-400",
  "No Data": "text-red-400",
};

// Review a table of unlisted sets, tick the ones to list, and add them to BrickLink one after another.
// Sets only: loose parts have their own Add to BrickLink screen.
// onListed(list) gets [{ set, quantity }] once, when the batch finishes or the screen closes, so the "listed on"
// markers are saved in one write instead of one per set.
export function BulkListSetsModal({ sets, onListed, onClose }) {
  const rows = useMemo(() => bulkRows(sets), []); // fixed for this visit: rows must not vanish as they're marked listed
  const store = useStoreInventory();
  const inStore = (row) => store.inventory?.items?.[stockKey({ type: "S", item_no: bulkItemNo(row.set), color_id: 0 })];

  const [picked, setPicked] = useState(() => new Set(rows.filter((r) => r.signal === "Strong Sell" && r.suggested > 0).map((r) => r.key)));
  const [prices, setPrices] = useState(() => Object.fromEntries(rows.map((r) => [r.key, r.suggested > 0 ? r.suggested.toFixed(2) : ""])));
  const [results, setResults] = useState({}); // key -> { state: "adding" | "done" | "error", id?, error? }
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState("");
  const stopRef = useRef(false);
  const listedRef = useRef([]);

  const flush = () => {
    if (listedRef.current.length) onListed(listedRef.current);
    listedRef.current = [];
  };
  const close = () => {
    flush();
    onClose();
  };

  const ready = (r) => Number(prices[r.key]) > 0;
  const queue = rows.filter((r) => picked.has(r.key) && ready(r) && results[r.key]?.state !== "done");
  const total = queue.reduce((sum, r) => sum + Number(prices[r.key]) * r.quantity, 0);
  const toggle = (key) =>
    setPicked((cur) => {
      const next = new Set(cur);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  const pickWhere = (test) => setPicked(new Set(rows.filter((r) => test(r) && ready(r) && results[r.key]?.state !== "done").map((r) => r.key)));

  const run = async () => {
    stopRef.current = false;
    setRunning(true);
    setNote("");
    for (const row of queue) {
      if (stopRef.current) break;
      setResults((cur) => ({ ...cur, [row.key]: { state: "adding" } }));
      try {
        const added = await addSetToBrickLink(bulkRequest(row, prices[row.key]), (s) => setNote(`BrickLink is busy, waiting ${s} seconds…`));
        setNote("");
        listedRef.current.push({ set: row.set, quantity: row.quantity });
        setResults((cur) => ({ ...cur, [row.key]: { state: "done", id: added.inventory_id } }));
      } catch (e) {
        setResults((cur) => ({ ...cur, [row.key]: { state: "error", error: e.message } }));
        if (/rate limiting/i.test(e.message)) break; // the rest would only fail the same way
      }
      await pause(LOT_GAP_MS);
    }
    setRunning(false);
    setNote("");
    flush();
    store.refresh();
  };

  const doneCount = rows.filter((r) => results[r.key]?.state === "done").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && !running && close()}>
      <div className="card w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="flex items-start gap-3 p-5 pb-3">
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-lego-yellow uppercase tracking-widest">List several sets</p>
            <h2 className="text-lg font-black text-white">Add sets to BrickLink</h2>
            <p className="text-xs text-slate-400">Sets not yet listed on BrickLink. New sets go in as Sealed, used as Complete, at 90% of the 6-month average. Edit any price first.</p>
          </div>
          <button onClick={close} disabled={running} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 pb-3 text-xs">
          <span className="text-slate-500">Select:</span>
          <button className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300" disabled={running} onClick={() => pickWhere((r) => r.signal === "Strong Sell")}>Strong Sell</button>
          <button className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300" disabled={running} onClick={() => pickWhere((r) => ["Strong Sell", "Consider"].includes(r.signal))}>+ Consider</button>
          <button className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300" disabled={running} onClick={() => pickWhere(() => true)}>All with a price</button>
          <button className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300" disabled={running} onClick={() => setPicked(new Set())}>None</button>
          {store.loading && !store.inventory && <span className="text-slate-500 flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> Checking your store…</span>}
          {store.error && <span className="text-red-300">{store.error}</span>}
        </div>

        <div className="flex-1 overflow-y-auto border-y border-white/10 divide-y divide-white/5">
          {rows.length === 0 && <p className="text-center text-slate-500 text-sm py-10">Every set is already listed on BrickLink.</p>}
          {rows.map((r) => {
            const res = results[r.key];
            const have = inStore(r);
            return (
              <div key={r.key} className={`flex items-center gap-3 px-5 py-2 ${res?.state === "done" ? "opacity-60" : ""}`}>
                <input
                  type="checkbox"
                  className="shrink-0"
                  checked={picked.has(r.key)}
                  disabled={running || res?.state === "done"}
                  onChange={() => toggle(r.key)}
                  aria-label={`List ${r.set.name}`}
                />
                <img src={r.set.image_url} alt="" referrerPolicy="no-referrer" className="w-10 h-10 object-contain bg-black/20 rounded shrink-0" onError={(e) => (e.target.style.visibility = "hidden")} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-white truncate">{r.set.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    #{r.set.set_number} · {r.set.condition === "used" ? "Used" : "New"} · ×{r.quantity} ·{" "}
                    <span className={SIGNAL_TONE[r.signal] || ""}>{r.signal}</span>
                    {r.set.current_value > 0 && ` · avg ${money(r.set.current_value)}`}
                  </p>
                  {have && (
                    <p className="text-[11px] text-amber-300 flex items-center gap-1">
                      <Store size={10} /> Already in your store ({[have.N && `${have.N} new`, have.U && `${have.U} used`].filter(Boolean).join(", ")}); this adds a separate lot
                    </p>
                  )}
                  {res?.state === "error" && <p className="text-[11px] text-red-300 flex items-center gap-1"><AlertTriangle size={10} /> {res.error}</p>}
                </div>
                <div className="shrink-0 w-28">
                  {res?.state === "done" ? (
                    <a href={inventoryLotUrl(res.id)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-bold text-green-400">
                      <CheckCircle2 size={14} /> Listed <ExternalLink size={11} />
                    </a>
                  ) : res?.state === "adding" ? (
                    <span className="flex items-center gap-1 text-xs text-slate-300"><Loader2 size={14} className="animate-spin" /> Adding…</span>
                  ) : (
                    <DecimalField
                      className={`${inputCls} w-full font-bold text-green-300`}
                      value={prices[r.key]}
                      placeholder="price"
                      aria-label={`Price for ${r.set.name}`}
                      onChange={(v) => setPrices((cur) => ({ ...cur, [r.key]: v }))}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-5 pt-3 flex flex-col gap-2">
          {note && <p className="text-xs text-amber-200">{note}</p>}
          {doneCount > 0 && <p className="text-xs text-green-300">{doneCount} listed on BrickLink and marked as listed here.</p>}
          <div className="flex gap-2">
            <button onClick={running ? () => (stopRef.current = true) : close} className="flex-1 bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-bold py-2.5 rounded-xl">
              {running ? "Stop after this one" : "Close"}
            </button>
            <button
              onClick={run}
              disabled={running || queue.length === 0}
              className="flex-[2] flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-sm font-bold py-2.5 rounded-xl"
            >
              {running ? <><Loader2 size={15} className="animate-spin" /> Adding…</> : <>Add {queue.length} to BrickLink{queue.length ? ` (${money(total)} total)` : ""}</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
