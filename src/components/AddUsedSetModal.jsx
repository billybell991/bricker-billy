import { useState, useEffect, useMemo, useRef } from "react";
import { X, Plus } from "lucide-react";
import { createUsedSet, createPart, normalizeSetId, setImageUrl } from "../lib/usedParts.js";
import { PartsPicker, missingFromHave, itemNote } from "./PartsPicker.jsx";
import { inputCls, labelCls, Thumb } from "./usedPartsShared.jsx";

const LOOKS_LIKE_SET = /^\d{3,}(-\d+)?$/;
const LOOKUP_DELAY_MS = 600;

// Add a used set: type its number, the parts list loads, tick what's missing, save.
export function AddUsedSetModal({ existingSets, wantedIndex, onAdd, onClose }) {
  const [form, setForm] = useState({ set_id: "", name: "", theme: "", from_lot: "", instructions: false, box: false, notes: "" });
  const [lookupId, setLookupId] = useState("");
  const [inventory, setInventory] = useState(null);
  const [selected, setSelected] = useState({});
  const nameEdited = useRef(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  useEffect(() => {
    const text = form.set_id.trim();
    const timer = setTimeout(() => setLookupId(LOOKS_LIKE_SET.test(text) ? normalizeSetId(text) : ""), LOOKUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [form.set_id]);

  const handleInventory = (inv) => {
    setInventory(inv);
    if (inv.name && !nameEdited.current) setForm((f) => ({ ...f, name: inv.name }));
  };

  const previewId = form.set_id.trim() ? normalizeSetId(form.set_id) : "";
  const duplicates = previewId ? existingSets.filter((s) => s.set_id === previewId).length : 0;
  const missingItems = useMemo(() => missingFromHave(inventory?.items || [], selected), [inventory, selected]);
  const missingPieces = missingItems.reduce((n, m) => n + m.qty, 0);

  const submit = (e) => {
    e.preventDefault();
    if (!previewId) return;
    const usedSet = createUsedSet({ ...form, set_id: previewId });
    usedSet.parts = missingItems.map(({ item: i, qty }) =>
      createPart({ type: i.type, item_no: i.item_no, color_id: i.color_id, qty, note: itemNote(i) })
    );
    onAdd(usedSet);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <form onSubmit={submit} className="card w-full max-w-2xl max-h-[92vh] flex flex-col relative animate-fade-in">
        <div className="flex items-center justify-between p-5 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Add Used Set</h2>
            <p className="text-xs text-slate-400 mt-0.5">Enter the set number, then count the pieces in front of you: tap − for anything that's short.</p>
          </div>
          <button type="button" onClick={onClose} className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5 transition-colors">
            <X size={16} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <label className={labelCls}>Set Number *</label>
              <input className={`${inputCls} w-full text-base`} value={form.set_id} onChange={set("set_id")} placeholder="e.g. 75877" autoFocus />
              {duplicates > 0 && (
                <p className="text-xs text-amber-400 font-bold mt-1">⚠️ You already have {duplicates} of this set in your used sets</p>
              )}
            </div>
            {previewId && <Thumb key={previewId} src={setImageUrl(previewId)} className="w-16 h-16" />}
          </div>

          <div>
            <label className={labelCls}>Parts You Have</label>
            <div className="bg-white/5 border border-white/10 rounded-xl p-3">
              <PartsPicker
                setId={lookupId}
                wantedIndex={wantedIndex}
                selected={selected}
                setSelected={setSelected}
                onInventory={handleInventory}
                mode="have"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className={labelCls}>Set Name</label>
              <input
                className={`${inputCls} w-full`}
                value={form.name}
                onChange={(e) => {
                  nameEdited.current = true;
                  set("name")(e);
                }}
                placeholder="Filled in from the parts list"
              />
            </div>
            <div>
              <label className={labelCls}>Theme</label>
              <input className={`${inputCls} w-full`} value={form.theme} onChange={set("theme")} placeholder="Star Wars" />
            </div>
            <div>
              <label className={labelCls}>From Lot</label>
              <input className={`${inputCls} w-full`} value={form.from_lot} onChange={set("from_lot")} placeholder="Westboro Lot" />
            </div>
            <div className="col-span-2 flex items-center gap-4 text-xs text-slate-300">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.instructions} onChange={set("instructions")} />Has instructions</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.box} onChange={set("box")} />Has box</label>
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Cost / Comments</label>
              <input className={`${inputCls} w-full`} value={form.notes} onChange={set("notes")} placeholder="Missing stickers, Leia figure not great…" />
            </div>
          </div>
        </div>

        <div className="p-5 pt-4 border-t border-white/10 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-400">
            {missingItems.length
              ? `${missingItems.length} part${missingItems.length === 1 ? "" : "s"} (${missingPieces} pieces) short: will go on your wanted list`
              : "Nothing short: the set looks complete."}
          </p>
          <button
            type="submit"
            disabled={!previewId}
            className="flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-bold px-4 py-2.5 rounded-xl transition-colors"
          >
            <Plus size={15} /> Add Set
          </button>
        </div>
      </form>
    </div>
  );
}
