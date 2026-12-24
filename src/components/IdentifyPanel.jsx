import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, Plus, Trash2, X, Check, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { colorName, itemCatalogUrl, itemImageUrl } from "../lib/usedParts.js";
import { COLORS_A_Z } from "../lib/blOrder.js";
import { prepareImage, identifyPhotos } from "../lib/identify.js";
import { createLot, priceKey } from "../lib/looseParts.js";
import { LIST_PRICE_PCT, listPrice } from "../lib/pricing.js";
import { fetchLivePrice } from "../lib/blPrice.js";
import { StoreCount } from "../lib/storeInventory.jsx";
import { QtyStepper, inputCls, labelCls, Thumb } from "./usedPartsShared.jsx";
import { DecimalField } from "./NumberFields.jsx";
import { FigureCheck } from "./FigureCheck.jsx";
import { useConfirm } from "./ConfirmDialog.jsx";

const ANGLES_MAX_PHOTOS = 4; // the same pieces from different angles
const SEPARATE_MAX_PHOTOS = 20; // a different handful in each photo
const SEPARATE_KEY = "identify_separate";

const pct = (score) => `${Math.round(score * 100)}%`;
const money = (v) => `$${v.toFixed(2)}`;
const priceable = (r) => r.item_no.trim() && (r.type === "M" || r.color_id);

// The suggested listing price for a row, from the live BrickLink lookup: 90% of the 6-month sold average.
function PriceInfo({ row, price, onRetry }) {
  if (!priceable(row)) return null;
  if (!price || price.status === "loading") {
    return <p className="text-xs text-slate-500 flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> Checking BrickLink price…</p>;
  }
  if (price.status === "error") {
    return (
      <p className="text-xs text-red-300 flex items-center gap-2 flex-wrap">
        {price.error}
        <button type="button" onClick={onRetry} className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-slate-100 font-bold">
          Retry
        </button>
      </p>
    );
  }
  const { entry } = price;
  const each = listPrice(entry.avg);
  if (!(each > 0)) return <p className="text-xs text-slate-400">No BrickLink sales or listings for this part, color and condition.</p>;
  const basis =
    entry.source === "sold"
      ? `${LIST_PRICE_PCT}% of the ${money(entry.avg)} average of ${entry.qty_sold} sold in 6 months`
      : `${LIST_PRICE_PCT}% of the ${money(entry.avg)} average of current listings (no sales in 6 months)`;
  return (
    <p className="text-xs text-slate-300">
      Sell at <span className="text-green-300 font-bold">{money(each)}</span> each
      {row.qty > 1 && <span className="text-slate-400"> · {money(each * row.qty)} for {row.qty}</span>}
      <span className="text-slate-500"> · {basis}</span>
    </p>
  );
}

function MatchBadge({ score }) {
  if (score == null) {
    return <span className="text-[10px] font-bold rounded-full px-1.5 py-0.5 border bg-slate-500/15 text-slate-300 border-slate-500/30">entered by hand</span>;
  }
  const good = score >= 0.8;
  return (
    <span
      className={`text-[10px] font-bold rounded-full px-1.5 py-0.5 border flex items-center gap-1 ${
        good ? "bg-green-500/15 text-green-300 border-green-500/30" : "bg-amber-500/15 text-amber-300 border-amber-500/30"
      }`}
      title="How closely the catalog picture matches your piece. Always compare the two pictures."
    >
      {good ? <Check size={10} /> : <AlertTriangle size={10} />} {pct(score)} match
    </span>
  );
}

function ResultRow({ row, price, store, open, onToggle, onChange, onRemove, onRetryPrice, onAddWanted, onAddInventory }) {
  const patch = (fields) => onChange({ ...row, ...fields });
  const suggested = price?.status === "ok" ? listPrice(price.entry.avg) : 0;
  const pickAlternative = (alt) => {
    const current = { item_no: row.item_no, name: row.name, img: row.img, score: row.score, type: row.type };
    patch({
      item_no: alt.item_no,
      name: alt.name,
      img: alt.img,
      score: alt.score,
      type: alt.type,
      alternatives: [current, ...row.alternatives.filter((a) => a.item_no !== alt.item_no)].filter((a) => a.item_no && a.score != null),
    });
  };

  if (!open) {
    const link = row.item_no.trim() ? itemCatalogUrl({ ...row, item_no: row.item_no.trim() }) : "";
    const lowMatch = row.score != null && row.score < 0.8;
    return (
      <div className="bg-white/5 border border-white/10 rounded-xl p-2 flex items-center gap-2">
        <div className="flex items-center gap-1 shrink-0">
          {row.crop && <img src={row.crop} alt="Your piece" className="w-14 h-14 object-contain bg-black/20 rounded-lg" />}
          {link ? (
            <a href={link} target="_blank" rel="noreferrer" title="Open on BrickLink">
              <Thumb src={itemImageUrl(row)} fallback={row.img} className="w-14 h-14" />
            </a>
          ) : (
            <Thumb src="" className="w-14 h-14" />
          )}
        </div>
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <p className="text-xs font-semibold text-sky-300 leading-tight line-clamp-2">
            {lowMatch && <AlertTriangle size={11} className="inline text-amber-300 mr-1 -mt-0.5" aria-label="Low match" />}
            {row.name || row.item_no || "Unnamed piece"}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            {row.type === "P" && !row.color_id ? (
              <select className={`${inputCls} text-xs py-1 max-w-[9rem] ring-1 ring-amber-500`} value={row.color_id} onChange={(e) => patch({ color_id: Number(e.target.value) })}>
                <option value={0}>Pick a color</option>
                {COLORS_A_Z.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            ) : (
              row.type === "P" && <span className="text-xs text-slate-200">{colorName(row.color_id)}</span>
            )}
            {row.condition === "N" && <span className="text-[10px] font-bold text-sky-300 border border-sky-400/40 rounded px-1">New</span>}
            <QtyStepper compact value={row.qty} onChange={(qty) => patch({ qty })} />
          </div>
        </div>
        <div className="flex flex-col items-center gap-3 shrink-0">
          <button type="button" onClick={onToggle} className="p-1.5 text-slate-300 hover:text-white" title="Show details" aria-label="Show details" aria-expanded={false}>
            <ChevronDown size={20} />
          </button>
          <button type="button" onClick={onRemove} className="p-1.5 text-slate-500 hover:text-red-400" title="Remove this row" aria-label="Remove this row">
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <div className="flex items-center gap-1 shrink-0">
          {row.crop && <img src={row.crop} alt="Your piece" title="Your piece" className="w-16 h-16 object-contain bg-black/20 rounded-lg" />}
          {row.item_no.trim() ? (
            <a href={itemCatalogUrl({ ...row, item_no: row.item_no.trim() })} target="_blank" rel="noreferrer" title="Open on BrickLink">
              <Thumb src={itemImageUrl(row)} fallback={row.img} className="w-16 h-16 hover:ring-1 hover:ring-sky-400" />
            </a>
          ) : (
            <Thumb src="" className="w-16 h-16" />
          )}
        </div>
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            {row.item_no.trim() ? (
              <a
                href={itemCatalogUrl({ ...row, item_no: row.item_no.trim() })}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-sky-300 hover:underline font-semibold truncate"
                title="Open on BrickLink"
              >
                {row.name || row.item_no}
              </a>
            ) : (
              <p className="text-sm text-white font-semibold truncate">Unnamed piece</p>
            )}
            <MatchBadge score={row.score} />
          </div>
          <div className="flex items-end gap-2 flex-wrap">
            <div>
              <label className={labelCls}>{row.type === "M" ? "Minifig #" : "Part #"}</label>
              <input className={`${inputCls} w-28 font-mono`} value={row.item_no} onChange={(e) => patch({ item_no: e.target.value, name: "", img: "", score: null })} />
            </div>
            {row.type === "P" && (
              <div>
                <label className={labelCls}>Color</label>
                <select
                  className={`${inputCls} w-44 ${row.color_id ? "" : "ring-1 ring-amber-500"}`}
                  value={row.color_id}
                  onChange={(e) => patch({ color_id: Number(e.target.value) })}
                >
                  <option value={0}>Pick a color</option>
                  {COLORS_A_Z.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className={labelCls}>Qty</label>
              <QtyStepper value={row.qty} onChange={(qty) => patch({ qty })} />
            </div>
            <div>
              <label className={labelCls}>Condition</label>
              <div className="flex gap-1">
                {[["U", "Used"], ["N", "New"]].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => patch({ condition: value })}
                    className={`text-xs font-bold px-2.5 py-1.5 rounded-lg border transition-colors ${
                      row.condition === value ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-400 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <PriceInfo row={row} price={price} onRetry={onRetryPrice} />
          <div className="flex items-end gap-2 flex-wrap">
            <div>
              <label className={labelCls}>Price each ($)</label>
              <DecimalField
                className={`${inputCls} w-24 ${row.price != null ? "text-green-300 font-bold" : ""}`}
                value={row.price ?? (suggested > 0 ? suggested.toFixed(2) : "")}
                placeholder="price"
                onChange={(text) => {
                  const n = parseFloat(text);
                  if (text === "") patch({ price: null });
                  else if (!isNaN(n)) patch({ price: n });
                }}
                title="Filled in from the 6-month average. Type your own price; clear it to go back to automatic"
              />
            </div>
            <div className="flex-1 min-w-[12rem]">
              <label className={labelCls}>Remark for buyers (optional)</label>
              <input
                className={`${inputCls} w-full`}
                maxLength={255}
                value={row.description || ""}
                onChange={(e) => patch({ description: e.target.value })}
                placeholder="e.g. Faint bite marks on the head"
                title="Shown to buyers on the BrickLink listing. A piece with a remark is listed as its own lot."
              />
            </div>
            <div className="flex-1 min-w-[12rem]">
              <label className={labelCls}>My remark (private)</label>
              <input
                className={`${inputCls} w-full`}
                maxLength={255}
                value={row.note || ""}
                onChange={(e) => patch({ note: e.target.value })}
                placeholder="e.g. Special Pieces, Minifigs drawer"
                title="Only you see this (BrickLink's Remarks field): a hint for where to find it"
              />
            </div>
          </div>
          <StoreCount item={row} store={store} />
          {row.type === "M" && row.item_no.trim() && (
            <FigureCheck key={row.item_no.trim()} row={row} onPatch={patch} onAddWanted={onAddWanted} onAddInventory={onAddInventory} />
          )}
          {row.alternatives.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-wider">Not it? Tap the right one</p>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {row.alternatives.map((a) => (
                  <button
                    key={a.item_no}
                    type="button"
                    onClick={() => pickAlternative(a)}
                    title={`${a.item_no} — ${a.name}`}
                    className="shrink-0 w-20 flex flex-col items-center gap-0.5 rounded-lg border border-white/10 bg-black/20 hover:border-lego-blue p-1"
                  >
                    <Thumb src={a.img} className="w-12 h-12" />
                    <span className="text-[10px] font-mono text-slate-300 truncate w-full text-center">{a.item_no}</span>
                    <span className="text-[10px] text-slate-500">{pct(a.score)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex flex-col items-center gap-2 shrink-0">
          <button type="button" onClick={onToggle} className="text-slate-300 hover:text-white" title="Hide details" aria-label="Hide details" aria-expanded={true}>
            <ChevronUp size={18} />
          </button>
          <button type="button" onClick={onRemove} className="text-slate-500 hover:text-red-400 p-1" title="Remove this row" aria-label="Remove this row">
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

const blankRow = (crop = "") => ({ key: `m${Date.now()}${Math.random().toString(36).slice(2, 5)}`, type: "P", item_no: "", name: "", img: "", crop, color_id: 0, qty: 1, condition: "U", score: null, alternatives: [], price: null, description: "", note: "" });
// Photos → proposed parts → review → add to stock.
export function IdentifyPanel({ onAdd, store, onAddFigureToWanted, onAddFigureToInventory }) {
  const [photos, setPhotos] = useState([]); // { name, base64, preview }
  const [phase, setPhase] = useState({ kind: "idle", msg: "" });
  const [rows, setRows] = useState([]);
  const [expanded, setExpanded] = useState(() => new Set()); // row keys showing full details; the rest show the compact line
  const toggleRow = (key) => setExpanded((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const addBlankRow = (crop) => {
    const row = blankRow(crop);
    setRows((all) => [...all, row]);
    setExpanded((s) => new Set(s).add(row.key));
  };
  const [unmatched, setUnmatched] = useState([]); // { label, crop }
  const [prices, setPrices] = useState({}); // priceKey → { status: "loading" | "ok" | "error", entry?, error? }
  const [priceRound, setPriceRound] = useState(0); // bumped to re-run lookups that failed
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [separate, setSeparate] = useState(() => localStorage.getItem(SEPARATE_KEY) === "1"); // photos of different pieces, not angles
  const maxPhotos = separate ? SEPARATE_MAX_PHOTOS : ANGLES_MAX_PHOTOS;
  const chooseSeparate = (value) => {
    setSeparate(value);
    localStorage.setItem(SEPARATE_KEY, value ? "1" : "0");
  };
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  // Phones and tablets get a "Take photo" button that opens the camera directly; desktops just choose a file.
  const [canUseCamera] = useState(() => !!window.matchMedia?.("(pointer: coarse)").matches);
  const busy = phase.kind === "working";
  const missingColor = rows.filter((r) => r.type === "P" && !r.color_id).length;
  const { ask, dialog } = useConfirm();
  const removeRow = (r) =>
    ask(
      { title: "Remove this piece?", message: `${r.name || r.item_no || "This row"}${r.type === "P" && r.color_id ? ` · ${colorName(r.color_id)}` : ""} will be taken off the list.` },
      () => setRows((all) => all.filter((x) => x.key !== r.key))
    );
  const ready = rows.filter((r) => priceable(r) && !r.inInventory); // a figure kept in the Minifigures inventory isn't also listed

  // Look up a price for every part/color/condition on the list. Debounced so typing a part number doesn't fire a lookup per key.
  const wantedKeys = [...new Set(rows.filter(priceable).map((r) => priceKey({ ...r, item_no: r.item_no.trim() })))].join(",");
  useEffect(() => {
    if (!wantedKeys) return;
    const timer = setTimeout(() => {
      for (const key of wantedKeys.split(",")) {
        if (prices[key]) continue;
        const [type, item_no, color_id, condition] = key.split("|");
        setPrices((p) => ({ ...p, [key]: { status: "loading" } }));
        fetchLivePrice({ type, item_no, color_id: Number(color_id), condition })
          .then((entry) => setPrices((p) => ({ ...p, [key]: { status: "ok", entry } })))
          .catch((e) => setPrices((p) => ({ ...p, [key]: { status: "error", error: e.message } })));
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [wantedKeys, priceRound]);

  const retryFailedPrices = () => {
    setPrices((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v.status !== "error")));
    setPriceRound((n) => n + 1);
  };
  // Coming back to the page (after the camera, a locked screen or a dropped connection) retries any red price.
  useEffect(() => {
    const onBack = () => {
      if (document.visibilityState === "visible") retryFailedPrices();
    };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("online", onBack);
    return () => {
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("online", onBack);
    };
  }, []);

  const rowPrice = (r) => (priceable(r) ? prices[priceKey({ ...r, item_no: r.item_no.trim() })] : undefined);
  const listTotal = ready.reduce((sum, r) => {
    const p = rowPrice(r);
    const each = r.price ?? (p?.status === "ok" ? listPrice(p.entry.avg) : 0);
    return sum + each * r.qty;
  }, 0);

  const addFiles = async (fileList) => {
    setError("");
    const files = [...fileList].slice(0, Math.max(0, maxPhotos - photos.length));
    try {
      const prepared = await Promise.all(files.map(async (f) => ({ name: f.name, ...(await prepareImage(f)) })));
      setPhotos((p) => [...p, ...prepared].slice(0, maxPhotos));
    } catch {
      setError("Couldn't read that image. Try a JPG or PNG photo.");
    }
  };

  const identify = async () => {
    setError("");
    setNotice("");
    setRows([]);
    setExpanded(new Set());
    setUnmatched([]);
    try {
      setPhase({ kind: "working", msg: "Finding pieces in your photo…" });
      const result = await identifyPhotos(photos, (msg) => setPhase({ kind: "working", msg }), { separate });
      setRows(result.rows);
      setUnmatched(result.unmatched);
      if (result.skipped.length) setNotice(`Couldn't read photo${result.skipped.length === 1 ? "" : "s"} ${result.skipped.join(", ")}: take ${result.skipped.length === 1 ? "it" : "them"} again in a separate run.`);
      setPhase({ kind: "idle", msg: "" });
    } catch (e) {
      setError(e.message || "Something went wrong.");
      setPhase({ kind: "idle", msg: "" });
    }
  };

  const addToStock = () => {
    onAdd(ready.map((r) => createLot({ type: r.type, item_no: r.item_no, color_id: r.color_id, name: r.name, qty: r.qty, condition: r.condition, price: r.price, description: r.description, note: r.note })));
    setRows([]);
    setUnmatched([]);
    setPhotos([]);
  };

  return (
    <div data-voice-scroll className="flex flex-col gap-4 overflow-y-auto flex-1 min-h-0">
      {dialog}
      <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex flex-col gap-3">
        <p className="text-xs text-slate-300">
          Spread the pieces out on a plain surface in good light, with nothing overlapping, and take a photo.
        </p>
        <div className="flex gap-2 flex-wrap items-center text-xs">
          {[
            [false, `Same pieces, different angles (up to ${ANGLES_MAX_PHOTOS})`],
            [true, `Different pieces in each photo (up to ${SEPARATE_MAX_PHOTOS})`],
          ].map(([value, label]) => (
            <button
              key={String(value)}
              type="button"
              disabled={busy}
              onClick={() => chooseSeparate(value)}
              className={`font-bold px-3 py-1.5 rounded-xl border transition-colors ${
                separate === value ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-400 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
          <span className="basis-full text-[11px] text-slate-500">
            {separate ? "Counts add up across photos, so don't photograph the same pieces twice." : "A part seen in several photos is counted once, at the highest count in any one photo."}
          </span>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {photos.map((p, i) => (
            <div key={i} className="relative">
              <img src={p.preview} alt={p.name} className="w-24 h-24 object-cover rounded-lg border border-white/10" />
              <button type="button" onClick={() => setPhotos((all) => all.filter((_, n) => n !== i))} disabled={busy} className="absolute -top-1.5 -right-1.5 bg-black/80 hover:bg-red-600 rounded-full p-0.5 text-white">
                <X size={12} />
              </button>
            </div>
          ))}
          {photos.length < maxPhotos && canUseCamera && (
            <button
              type="button"
              onClick={() => cameraRef.current?.click()}
              disabled={busy}
              className="w-28 h-28 flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-lego-blue/60 bg-lego-blue/10 text-sky-300 hover:text-white hover:border-lego-blue text-sm font-bold"
            >
              <Camera size={28} /> Take photo
            </button>
          )}
          {photos.length < maxPhotos && (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="w-28 h-28 flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-white/20 text-slate-400 hover:text-white hover:border-white/40 text-sm"
            >
              <ImagePlus size={24} /> {photos.length ? "Add photo" : "Choose photo"}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          {/* capture="environment" opens the rear camera on phones; one shot at a time */}
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={identify}
            disabled={!photos.length || busy}
            className="flex items-center justify-center gap-2 w-full sm:w-auto min-h-[56px] bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white text-base font-bold px-6 py-3 rounded-xl"
          >
            {busy ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />} Identify parts
          </button>
          {busy && <p className="text-xs text-slate-400">{phase.msg}</p>}
        </div>
        {error && <p className="text-xs text-red-300" role="alert">{error}</p>}
        {notice && <p className="text-xs text-amber-300">{notice}</p>}
        {store.error && <p className="text-xs text-red-300">{store.error}</p>}
      </div>

      {(rows.length > 0 || unmatched.length > 0) && (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-400">
              Found {rows.length} kind{rows.length === 1 ? "" : "s"} of piece. Check each picture pair (yours, then the catalog match), the name, color and quantity.
              Tap the arrow for details.
              {missingColor > 0 && <span className="text-amber-300"> {missingColor} still need a color.</span>}
            </p>
            <button
              type="button"
              onClick={() => setExpanded(expanded.size === rows.length ? new Set() : new Set(rows.map((r) => r.key)))}
              className="shrink-0 text-sm font-bold text-sky-300 hover:text-white border border-white/15 rounded-lg px-3 min-h-[44px]"
            >
              {expanded.size === rows.length ? "Collapse all" : "Expand all"}
            </button>
          </div>
          <div className="flex flex-col gap-2">
            {rows.map((r) => (
              <ResultRow key={r.key} row={r} open={expanded.has(r.key)} onToggle={() => toggleRow(r.key)} price={rowPrice(r)} store={store} onRetryPrice={retryFailedPrices} onAddWanted={onAddFigureToWanted} onAddInventory={onAddFigureToInventory} onChange={(next) => setRows((all) => all.map((x) => (x.key === r.key ? next : x)))}               onRemove={() => removeRow(r)} />
            ))}
            {unmatched.length > 0 && (
              <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3 flex flex-col gap-2">
                <p className="text-xs text-amber-200">Couldn't identify {unmatched.length === 1 ? "this piece" : `these ${unmatched.length} pieces`}. Tap one to enter it by hand.</p>
                <div className="flex gap-2 flex-wrap">
                  {unmatched.map((u, i) => (
                    <button
                      key={i}
                      type="button"
                      title={u.label}
                      onClick={() => {
                        addBlankRow(u.crop);
                        setUnmatched((all) => all.filter((_, n) => n !== i));
                      }}
                      className="rounded-lg border border-white/10 hover:border-lego-blue"
                    >
                      <img src={u.crop} alt={u.label} className="w-16 h-16 object-contain bg-black/20 rounded-lg" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => addBlankRow()}
              className="self-start flex items-center gap-1.5 text-xs text-slate-300 hover:text-white"
            >
              <Plus size={13} /> Add a row by hand
            </button>
          </div>
          <div className="sticky bottom-0 bg-lego-card/95 backdrop-blur py-3 flex items-center justify-between gap-3 border-t border-white/10">
            <p className="text-xs text-slate-400">
              {ready.length} of {rows.length} ready · {ready.reduce((n, r) => n + r.qty, 0)} pieces
              {listTotal > 0 && <span className="text-green-300 font-bold"> · {money(listTotal)} at list price</span>}
            </p>
            <button
              type="button"
              onClick={addToStock}
              disabled={!ready.length}
              className="flex items-center justify-center gap-2 min-h-[52px] bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-base font-bold px-5 py-3 rounded-xl"
            >
              <Plus size={18} /> Add {ready.length || ""} to loose parts
            </button>
          </div>
        </>
      )}
    </div>
  );
}
