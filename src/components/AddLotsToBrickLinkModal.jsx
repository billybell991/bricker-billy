import { useState } from "react";
import { X, Loader2, CheckCircle2, AlertTriangle, ExternalLink, Upload } from "lucide-react";
import { colorName, itemImageUrl } from "../lib/usedParts.js";
import { CONDITION_LABEL, lotPrice } from "../lib/looseParts.js";
import { LOT_GAP_MS, addLotToBrickLink, inventoryLotUrl, pause } from "../lib/blListing.js";
import { stockKey } from "../lib/storeInventory.jsx";
import { Thumb } from "./usedPartsShared.jsx";
import { FigToggle, FigPartsList } from "./MinifigBreakdown.jsx";

const money = (n) => `$${Number(n).toFixed(2)}`;

/** What will happen to a lot: top up an existing store lot, create a new one, or skip (no price). */
export function planLot(lot, prices, inventory) {
  const existing = inventory?.items?.[stockKey(lot)];
  const target = existing?.lot?.[lot.condition];
  // A lot with its own buyer remark describes one particular piece, so it never folds into an existing lot.
  if (target && !lot.description) return { action: "merge", inventoryId: target, have: existing[lot.condition] };
  const { price } = lotPrice(lot, prices);
  return price > 0 ? { action: "create", price } : { action: "skip" };
}

function Plan({ plan, lot }) {
  if (plan.action === "merge") return <span className="text-sky-300">Top up your lot ({plan.have} {CONDITION_LABEL[lot.condition].toLowerCase()} → {plan.have + lot.qty}), keeps its price</span>;
  if (plan.action === "create") return <span className="text-green-300">New lot at {money(plan.price)} each{lot.description ? ` · “${lot.description}”` : ""}</span>;
  return <span className="text-amber-300">Skipped: no price yet (type one in the list)</span>;
}

// Review → send each lot → results. Lots BrickLink accepts are removed from Loose Parts; the rest stay with the reason.
export function AddLotsToBrickLinkModal({ stock, prices, store, onDone, onClose }) {
  const [phase, setPhase] = useState("review"); // review | adding | done
  const [results, setResults] = useState({}); // lot id → { ok, action, inventory_id } | { ok: false, error }
  const [lots] = useState(stock); // fixed when opened: added lots leave the stock list but stay on this screen
  const [openFigs, setOpenFigs] = useState(() => new Set()); // lot ids of minifigures shown part by part
  const toggleFig = (id) =>
    setOpenFigs((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const [waiting, setWaiting] = useState("");
  const plans = lots.map((lot) => ({ lot, plan: planLot(lot, prices, store.inventory) }));
  const sendable = plans.filter((p) => p.plan.action !== "skip");
  const done = Object.keys(results).length;

  const run = async () => {
    setPhase("adding");
    const out = {};
    for (const [i, { lot, plan }] of sendable.entries()) {
      if (i > 0) await pause(LOT_GAP_MS);
      try {
        const r = await addLotToBrickLink(
          {
            type: lot.type,
            item_no: lot.item_no,
            color_id: lot.color_id,
            condition: lot.condition,
            quantity: lot.qty,
            unit_price: plan.price ?? lotPrice(lot, prices).price,
            description: lot.description,
            remarks: lot.note,
            merge: !lot.description,
          },
          (seconds) => setWaiting(`BrickLink asked us to slow down. Trying again in ${seconds}s…`)
        );
        out[lot.id] = { ok: true, ...r };
      } catch (e) {
        out[lot.id] = { ok: false, error: e.message };
      }
      setWaiting("");
      setResults({ ...out });
    }
    const added = new Set(Object.entries(out).filter(([, r]) => r.ok).map(([id]) => id));
    onDone(added);
    store.refresh();
    setPhase("done");
  };

  const ok = Object.values(results).filter((r) => r.ok);
  const failed = Object.values(results).filter((r) => !r.ok).length;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && phase !== "adding" && onClose()}>
      <div className="card w-full max-w-2xl max-h-[88vh] flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-lego-yellow uppercase tracking-widest">Add to BrickLink</p>
            <h2 className="text-lg font-black text-white">
              {phase === "done"
                ? `Added ${ok.length} lot${ok.length === 1 ? "" : "s"}${failed ? `, ${failed} failed` : ""}`
                : `${sendable.length} of ${lots.length} lot${lots.length === 1 ? "" : "s"} ready`}
            </h2>
          </div>
          <button onClick={onClose} disabled={phase === "adding"} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        {store.loading && !store.inventory && (
          <p className="text-xs text-slate-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Checking your store for lots to top up…</p>
        )}
        {store.error && <p className="text-xs text-red-300">{store.error} Every part will be added as a new lot.</p>}
        {waiting && <p className="text-xs text-amber-300 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> {waiting}</p>}

        <div className="overflow-y-auto flex-1 flex flex-col divide-y divide-white/5">
          {plans.map(({ lot, plan }) => {
            const r = results[lot.id];
            return (
              <div key={lot.id} className="py-2">
              <div className="flex items-center gap-3">
                {lot.type === "M" && <FigToggle open={openFigs.has(lot.id)} onClick={() => toggleFig(lot.id)} />}
                <Thumb src={itemImageUrl(lot)} className="w-9 h-9" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-white truncate">
                    <span className="font-mono text-sky-300">{lot.item_no}</span> {lot.name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {lot.type === "P" ? colorName(lot.color_id) : "Minifig"} · {CONDITION_LABEL[lot.condition]} · ×{lot.qty} ·{" "}
                    {r ? (
                      r.ok ? (
                        <span className="text-green-300">{r.action === "merged" ? "Topped up" : "Created"}</span>
                      ) : (
                        <span className="text-red-300">{r.error}</span>
                      )
                    ) : (
                      <Plan plan={plan} lot={lot} />
                    )}
                  </p>
                </div>
                <div className="shrink-0 w-6 flex justify-center">
                  {r?.ok ? (
                    <a href={inventoryLotUrl(r.inventory_id)} target="_blank" rel="noreferrer" title="Open this lot on BrickLink" className="text-green-400 hover:text-green-300">
                      <ExternalLink size={14} />
                    </a>
                  ) : r ? (
                    <AlertTriangle size={14} className="text-red-400" />
                  ) : phase === "adding" && plan.action !== "skip" ? (
                    <Loader2 size={14} className="animate-spin text-slate-500" />
                  ) : null}
                </div>
              </div>
              {lot.type === "M" && openFigs.has(lot.id) && <div className="mt-1.5 ml-10"><FigPartsList itemNo={lot.item_no} count={lot.qty} /></div>}
              </div>
            );
          })}
        </div>

        {phase === "done" ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              {ok.length ? "Added lots were removed from Loose Parts. " : ""}
              {failed || lots.length > sendable.length ? "The rest are still in your list." : ""}
            </p>
            <button onClick={onClose} className="bg-lego-blue hover:bg-blue-600 text-white text-sm font-bold px-4 py-2 rounded-xl">Done</button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button onClick={onClose} disabled={phase === "adding"} className="flex-1 bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-bold py-2.5 rounded-xl">Cancel</button>
            <button
              onClick={run}
              disabled={!sendable.length || phase === "adding" || (store.loading && !store.inventory)}
              className="flex-[2] flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-sm font-bold py-2.5 rounded-xl"
            >
              {phase === "adding" ? (
                <><Loader2 size={15} className="animate-spin" /> Adding {Math.min(done + 1, sendable.length)} of {sendable.length}…</>
              ) : (
                <><Upload size={15} /> Add {sendable.length} lot{sendable.length === 1 ? "" : "s"} to BrickLink</>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
