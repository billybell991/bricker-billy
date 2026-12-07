import { useState } from "react";
import { X, Loader2, CheckCircle2, ExternalLink, Store } from "lucide-react";
import { LIST_PRICE_PCT, listPrice } from "../lib/pricing.js";
import { addSetToBrickLink, inventoryLotUrl } from "../lib/blListing.js";
import { stockKey, useStoreInventory } from "../lib/storeInventory.jsx";
import { inputCls, labelCls } from "./usedPartsShared.jsx";

const money = (n) => `$${Number(n).toFixed(2)}`;
const COMPLETENESS = { S: "Sealed", C: "Complete", B: "Incomplete" };

// Review → add → confirmation, for listing one set (any quantity) in your BrickLink store.
export function AddToBrickLinkModal({ set, copies, onListed, onClose }) {
  const isNew = set.condition !== "used";
  const suggested = listPrice(set.current_value);
  const [form, setForm] = useState({
    set_no: set.set_id || set.set_number,
    condition: isNew ? "N" : "U",
    completeness: isNew ? "S" : "C",
    quantity: Math.max(1, copies),
    unit_price: suggested > 0 ? suggested.toFixed(2) : "",
    description: "",
    remarks: "",
    stock_room: false,
  });
  const [phase, setPhase] = useState({ kind: "review", error: "" }); // review | adding | done
  const [result, setResult] = useState(null);
  const store = useStoreInventory();
  const patch = (fields) => setForm((f) => ({ ...f, ...fields }));

  const setNo = form.set_no.trim();
  const have = store.inventory?.items?.[stockKey({ type: "S", item_no: /-\d+$/.test(setNo) ? setNo : `${setNo}-1`, color_id: 0 })];
  const price = Number(form.unit_price);
  const valid = setNo && form.quantity >= 1 && price > 0 && !(form.completeness === "S" && form.condition === "U");

  const submit = async () => {
    setPhase({ kind: "adding", error: "" });
    try {
      const added = await addSetToBrickLink({ ...form, set_no: setNo, unit_price: price });
      setResult(added);
      setPhase({ kind: "done", error: "" });
      store.refresh();
      onListed?.(form.quantity);
    } catch (e) {
      setPhase({ kind: "review", error: e.message });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && phase.kind !== "adding" && onClose()}>
      <div className="card w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <img src={set.image_url} alt="" referrerPolicy="no-referrer" className="w-16 h-16 object-contain bg-black/20 rounded-lg shrink-0" onError={(e) => (e.target.style.visibility = "hidden")} />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-lego-yellow uppercase tracking-widest">Add to BrickLink</p>
            <h2 className="text-lg font-black text-white truncate">{set.name}</h2>
            <p className="text-xs text-slate-400">{set.theme} · #{set.set_number}</p>
          </div>
          <button onClick={onClose} disabled={phase.kind === "adding"} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        {phase.kind === "done" ? (
          <div className="flex flex-col items-center text-center gap-3 py-4">
            <CheckCircle2 size={44} className="text-green-400" />
            <p className="text-white font-bold">
              Added {form.quantity} × {result.item_no} to your BrickLink store at {money(price)} each.
            </p>
            {form.stock_room && <p className="text-xs text-slate-400">It's in stockroom A, so buyers won't see it until you move it out.</p>}
            <a href={inventoryLotUrl(result.inventory_id)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 text-white text-sm font-bold px-4 py-2.5 rounded-xl">
              <ExternalLink size={14} /> Check it in my BrickLink inventory
            </a>
            <button onClick={onClose} className="text-xs text-slate-400 hover:text-white">Done</button>
          </div>
        ) : (
          <>
            <div className={`text-xs rounded-xl px-3 py-2 border ${have ? "bg-amber-500/10 border-amber-500/30 text-amber-200" : "bg-white/5 border-white/10 text-slate-400"}`}>
              {store.loading && !store.inventory ? (
                <span className="flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Checking your store…</span>
              ) : store.error ? (
                <span className="text-red-300">{store.error}</span>
              ) : have ? (
                <span>
                  <Store size={12} className="inline mr-1" />
                  Already in your store: {[have.N && `${have.N} new`, have.U && `${have.U} used`].filter(Boolean).join(", ")} ({have.lots} lot{have.lots === 1 ? "" : "s"})
                  {(have.ids || []).map((id, i) => (
                    <a key={id} href={inventoryLotUrl(id)} target="_blank" rel="noreferrer" className="ml-2 underline">view{have.ids.length > 1 ? ` ${i + 1}` : ""}</a>
                  ))}
                  . Adding creates a separate lot.
                </span>
              ) : (
                <span>Not in your store yet.</span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Set #</label>
                <input className={`${inputCls} w-full font-mono`} value={form.set_no} onChange={(e) => patch({ set_no: e.target.value })} />
              </div>
              <div>
                <label className={labelCls}>Quantity</label>
                <input className={`${inputCls} w-full`} type="number" min="1" max="99" value={form.quantity} onChange={(e) => patch({ quantity: Math.min(99, Math.max(1, parseInt(e.target.value, 10) || 1)) })} />
                {copies > 1 && <p className="text-[10px] text-slate-500 mt-0.5">You own {copies} {isNew ? "new" : "used"}</p>}
              </div>
              <div>
                <label className={labelCls}>Condition</label>
                <div className="flex gap-1">
                  {[["N", "New"], ["U", "Used"]].map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => patch({ condition: v, completeness: v === "U" && form.completeness === "S" ? "C" : form.completeness })}
                      className={`flex-1 text-xs font-bold px-2.5 py-1.5 rounded-lg border ${form.condition === v ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-400 hover:text-white"}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={labelCls}>Completeness</label>
                <select className={`${inputCls} w-full`} value={form.completeness} onChange={(e) => patch({ completeness: e.target.value })}>
                  {Object.entries(COMPLETENESS)
                    .filter(([v]) => v !== "S" || form.condition === "N")
                    .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div className="col-span-2">
                <label className={labelCls}>Price each (CAD)</label>
                <input className={`${inputCls} w-32 font-bold text-green-300`} type="number" min="0" step="0.01" value={form.unit_price} onChange={(e) => patch({ unit_price: e.target.value })} />
                <p className="text-[11px] text-slate-500 mt-1">
                  {suggested > 0
                    ? `Suggested ${money(suggested)}: ${LIST_PRICE_PCT}% of the ${money(set.current_value)} 6-month average sold${set.qty_sold_6m ? ` (${set.qty_sold_6m} sold)` : ""}.`
                    : "No BrickLink sales data for this set. Enter your own price."}
                  {form.quantity > 1 && price > 0 && ` ${form.quantity} × ${money(price)} = ${money(price * form.quantity)}.`}
                </p>
              </div>
              <div className="col-span-2">
                <label className={labelCls}>Description (buyers see this)</label>
                <input className={`${inputCls} w-full`} maxLength={255} value={form.description} onChange={(e) => patch({ description: e.target.value })} placeholder="e.g. Box has shelf wear" />
              </div>
              <div className="col-span-2">
                <label className={labelCls}>Remarks (private)</label>
                <input className={`${inputCls} w-full`} maxLength={255} value={form.remarks} onChange={(e) => patch({ remarks: e.target.value })} placeholder="Only you see this" />
              </div>
              <label className="col-span-2 flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={form.stock_room} onChange={(e) => patch({ stock_room: e.target.checked })} />
                Put it in stockroom A (hidden from buyers until you release it)
              </label>
            </div>

            {phase.error && <p className="text-xs text-red-300" role="alert">{phase.error}</p>}

            <div className="flex gap-2">
              <button onClick={onClose} disabled={phase.kind === "adding"} className="flex-1 bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-bold py-2.5 rounded-xl">Cancel</button>
              <button
                onClick={submit}
                disabled={!valid || phase.kind === "adding"}
                className="flex-[2] flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-sm font-bold py-2.5 rounded-xl"
              >
                {phase.kind === "adding" ? <><Loader2 size={15} className="animate-spin" /> Adding…</> : <>Add {form.quantity} to BrickLink{price > 0 ? ` at ${money(price)}` : ""}</>}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
