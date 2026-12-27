import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { COLORS_A_Z } from "../lib/blOrder.js";
import { itemImageUrl } from "../lib/usedParts.js";
import { CONDITION_LABEL, cleanCollection, collectionLabel, createLot } from "../lib/looseParts.js";
import { IntField } from "./NumberFields.jsx";
import { Thumb, inputCls, labelCls } from "./usedPartsShared.jsx";

const NUMBER_OK = /^[A-Za-z0-9.-]{1,40}$/;

/** Looks the typed number up in the BrickLink catalog once typing pauses: { state: "idle" | "checking" | "found" | "missing" | "error", name, message }. */
function useItemLookup(type, itemNo) {
  const [result, setResult] = useState({ state: "idle", name: "", message: "" });
  useEffect(() => {
    const no = itemNo.trim();
    if (!NUMBER_OK.test(no)) {
      setResult({ state: "idle", name: "", message: "" });
      return undefined;
    }
    setResult({ state: "checking", name: "", message: "" });
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const resp = await fetch(`/api/bl-item?${new URLSearchParams({ type, item_no: no })}`, { signal: controller.signal });
        const body = await resp.json().catch(() => ({}));
        if (resp.ok) setResult({ state: "found", name: body.name || "", message: "" });
        else setResult({ state: resp.status === 404 ? "missing" : "error", name: "", message: body.error || `Lookup failed (${resp.status}).` });
      } catch (e) {
        if (e.name !== "AbortError") setResult({ state: "error", name: "", message: "Couldn't reach the lookup. You can still add it." });
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [type, itemNo]);
  return result;
}

/** Adds one part or minifigure by number to a collection. onAdd gets the finished lot and the collection it belongs to. */
export function ManualAddLot({ names, collection, onCollection, onAdd, onClose }) {
  const [type, setType] = useState("P");
  const [itemNo, setItemNo] = useState("");
  const [colorId, setColorId] = useState(0);
  const [qty, setQty] = useState(1);
  const [condition, setCondition] = useState("U");
  const [note, setNote] = useState("");
  const [added, setAdded] = useState("");
  const info = useItemLookup(type, itemNo);

  const numberOk = NUMBER_OK.test(itemNo.trim());
  const needsColor = type === "P";
  const canAdd = numberOk && (!needsColor || colorId > 0) && info.state !== "missing";

  const submit = (e) => {
    e.preventDefault();
    if (!canAdd) return;
    const lot = createLot({ type, item_no: itemNo.trim(), color_id: needsColor ? colorId : 0, name: info.name, qty, condition, note, collection });
    onAdd(lot);
    setAdded(`Added ${qty} × ${lot.item_no}${info.name ? ` ${info.name}` : ""} to ${collectionLabel(cleanCollection(collection))}.`);
    setItemNo("");
    setQty(1);
    setNote("");
  };

  const tab = (value, label) => (
    <button
      type="button"
      onClick={() => setType(value)}
      className={`flex-1 px-3 py-2 text-sm font-bold rounded-xl border-2 ${type === value ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-300 hover:text-white"}`}
    >
      {label}
    </button>
  );

  return (
    <form onSubmit={submit} className="shrink-0 bg-white/5 border border-white/10 rounded-xl p-3 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-white">Add a part or minifigure by number</p>
        <button type="button" onClick={onClose} className="text-xs text-slate-400 hover:text-white underline">Close</button>
      </div>
      <div className="flex gap-2 max-w-xs">{tab("P", "Part")}{tab("M", "Minifigure")}</div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[160px]">
          <span className={labelCls}>{type === "M" ? "Minifigure number (e.g. sw1077)" : "Part number (e.g. 3001)"}</span>
          <input className={`${inputCls} w-full`} value={itemNo} onChange={(e) => setItemNo(e.target.value)} autoFocus placeholder={type === "M" ? "sw1077" : "3001"} />
        </label>
        {needsColor && (
          <label className="min-w-[160px]">
            <span className={labelCls}>Color</span>
            <select className={`${inputCls} w-full ${colorId ? "" : "ring-1 ring-amber-500"}`} value={colorId} onChange={(e) => setColorId(Number(e.target.value))}>
              <option value={0}>Pick a color…</option>
              {COLORS_A_Z.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <div className="w-32">
          <span className={labelCls}>Quantity</span>
          <IntField min={1} value={qty} onChange={setQty} height="h-10" />
        </div>
        <label>
          <span className={labelCls}>Condition</span>
          <select className={`${inputCls} h-10`} value={condition} onChange={(e) => setCondition(e.target.value)}>
            {Object.entries(CONDITION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-[200px]">
          <span className={labelCls}>My remark (private, optional)</span>
          <input className={`${inputCls} w-full`} maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Leave empty for parts that go in a bin" />
        </label>
        {names.length > 1 && (
          <label className="min-w-[180px]">
            <span className={labelCls}>Add to list</span>
            <select className={`${inputCls} w-full`} value={collection} onChange={(e) => onCollection(e.target.value)}>
              {names.map((n) => <option key={n || "unsorted"} value={n}>{collectionLabel(n)}</option>)}
            </select>
          </label>
        )}
        <button type="submit" disabled={!canAdd} className="flex items-center gap-1.5 h-10 px-4 rounded-xl bg-green-600 hover:bg-green-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold">
          <Plus size={16} /> Add
        </button>
      </div>
      {numberOk && (
        <div className="flex items-center gap-3 text-xs">
          <Thumb src={itemImageUrl({ type, item_no: itemNo.trim(), color_id: colorId })} className="w-10 h-10" />
          <span className={info.state === "missing" ? "text-red-300" : info.state === "found" ? "text-green-300" : "text-slate-400"}>
            {info.state === "checking" && "Checking BrickLink…"}
            {info.state === "found" && (info.name || "Found on BrickLink")}
            {(info.state === "missing" || info.state === "error") && info.message}
          </span>
        </div>
      )}
      {added && <p className="text-xs text-green-300">{added}</p>}
    </form>
  );
}
