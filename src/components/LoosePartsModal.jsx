import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { X, Download, RefreshCw, Trash2, Camera, Boxes, Upload, Search, Mic, MicOff, ChevronDown, ChevronUp, Plus } from "lucide-react";
import { colorName, itemImageUrl, itemCatalogUrl } from "../lib/usedParts.js";
import { compareInventory } from "../lib/blOrder.js";
import { useVoicePaging } from "../lib/useVoicePaging.js";
import { CONDITION_LABEL, LOOSE_OFFERED_KEY, addLots, binTagsFor, buildStoreXml, cleanCollection, collectionLabel, collectionSummary, lotPrice, moveLots, offerRemarks, priceKey, stockTotals } from "../lib/looseParts.js";
import { isBinTag } from "../lib/locations.js";
import { LIST_PRICE_PCT } from "../lib/pricing.js";
import { fetchLivePrice } from "../lib/blPrice.js";
import { StoreCount, useStoreInventory } from "../lib/storeInventory.jsx";
import { IdentifyPanel } from "./IdentifyPanel.jsx";
import { FigToggle, FigPartsRows } from "./MinifigBreakdown.jsx";
import { AddLotsToBrickLinkModal } from "./AddLotsToBrickLinkModal.jsx";
import { useConfirm, usePrompt } from "./ConfirmDialog.jsx";
import { ALL, CollectionBar } from "./CollectionBar.jsx";
import { ManualAddLot } from "./ManualAddLot.jsx";
import { QtyStepper, inputCls, Thumb } from "./usedPartsShared.jsx";
import { DecimalField, IntField } from "./NumberFields.jsx";

const money = (n) => `$${n.toFixed(2)}`;

// A part matches when every word typed is in its number, name, color or remarks.
const matchesQuery = (lot, words) => {
  if (!words.length) return true;
  const hay = [lot.item_no, lot.name, lot.type === "P" ? colorName(lot.color_id) : "minifig", lot.note, lot.description, lot.collection].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
};

// Tap a picture to see it bigger; tap anywhere to close.
function LotImage({ lot, onZoom }) {
  return (
    <button type="button" onClick={() => onZoom(lot)} className="shrink-0 rounded-lg hover:ring-1 hover:ring-sky-400" title="Tap to enlarge" aria-label={`Enlarge ${lot.item_no}`}>
      <Thumb src={itemImageUrl(lot)} className="w-16 h-16" />
    </button>
  );
}

function ZoomedLot({ lot, onClose }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 cursor-zoom-out" onClick={onClose}>
      <div className="flex flex-col items-center gap-3 max-w-full">
        <img src={itemImageUrl(lot)} alt={lot.name} referrerPolicy="no-referrer" className="w-[min(80vw,22rem)] h-[min(80vw,22rem)] object-contain bg-white/95 rounded-2xl p-3" />
        <p className="text-sm font-semibold text-white text-center">{lot.name}</p>
        <p className="text-xs text-slate-300">{lot.item_no}{lot.type === "P" && lot.color_id ? ` · ${colorName(lot.color_id)}` : ""}</p>
      </div>
    </div>
  );
}

function priceNote(source, entry) {
  switch (source) {
    case "sold": return `${LIST_PRICE_PCT}% of the 6-month average sold${entry?.qty_sold ? ` (${entry.qty_sold} sold)` : ""}`;
    case "stock": return `${LIST_PRICE_PCT}% of the current store average (none sold in 6 months)`;
    case "manual": return "your price";
    case "none": return "BrickLink has no price data. Enter your own.";
    default: return "waiting for BrickLink price…";
  }
}

function useIsPhone() {
  const query = "(max-width: 639px)";
  const [phone, setPhone] = useState(() => !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return undefined;
    const onChange = () => setPhone(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return phone;
}

// One lot as a compact card for phones: picture, name, color and quantity up front; price and remarks behind the arrow.
function StockCard({ lot, prices, store, patch, onRemove, onZoom, figOpen, onToggleFig, showCollection }) {
  const [open, setOpen] = useState(false);
  const { price, source, entry } = lotPrice(lot, prices);
  return (
    <div className={`border-t border-white/5 py-2.5 ${lot.checked ? "bg-green-500/10" : ""}`}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => patch(lot.id, { checked: !lot.checked })} className={`self-center p-1 text-xl font-black ${lot.checked ? "text-green-400" : "text-white/20"}`} aria-pressed={!!lot.checked} aria-label="Mark as checked">✓</button>
        <LotImage lot={lot} onZoom={onZoom} />
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <p className="text-sm font-semibold text-white leading-tight line-clamp-2">{lot.name || lot.item_no}</p>
          <p className="text-xs text-slate-300">
            <a href={itemCatalogUrl(lot)} target="_blank" rel="noreferrer" className="text-sky-300 font-mono">{lot.item_no}</a>
            <span> · {lot.type === "P" ? colorName(lot.color_id) || "No color" : "Minifig"}</span>
            {lot.condition === "N" && <span className="ml-1.5 text-[10px] font-bold text-sky-300 border border-sky-400/40 rounded px-1">New</span>}
            {showCollection && <span className="ml-1.5 text-[10px] text-amber-300 border border-amber-400/30 rounded px-1">{collectionLabel(lot.collection)}</span>}
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <QtyStepper compact value={lot.qty} onChange={(qty) => patch(lot.id, { qty })} />
            {price > 0 && <span className="text-xs font-bold text-green-300">{money(price * lot.qty)}</span>}
          </div>
        </div>
        <div className="flex flex-col items-center gap-3 shrink-0">
          <button type="button" onClick={() => setOpen((v) => !v)} className="p-1.5 text-slate-300 hover:text-white" aria-expanded={open} aria-label={open ? "Hide details" : "Show details"}>
            {open ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
          </button>
          <button type="button" onClick={onRemove} className="p-1.5 text-slate-500 hover:text-red-400" aria-label="Remove this lot" title="Remove">
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      {open && (
        <div className="mt-2 flex flex-col gap-2 pl-[76px]">
          <StoreCount item={lot} store={store} />
          <div className="flex items-end gap-2 flex-wrap">
            <label className="text-[10px] uppercase tracking-wider text-slate-400">
              Condition
              <select value={lot.condition} onChange={(e) => patch(lot.id, { condition: e.target.value })} className={`${inputCls} block mt-1 text-sm`}>
                {Object.entries(CONDITION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="text-[10px] uppercase tracking-wider text-slate-400">
              Price each ($)
              <DecimalField
                value={lot.price}
                placeholder={price > 0 && source !== "manual" ? price.toFixed(2) : "price"}
                onChange={(text) => {
                  const n = parseFloat(text);
                  if (text === "") patch(lot.id, { price: null });
                  else if (!isNaN(n)) patch(lot.id, { price: n });
                }}
                className={`${inputCls} block mt-1 w-24 ${lot.price ? "text-green-300 font-bold" : ""}`}
              />
            </label>
          </div>
          <p className="text-[10px] text-slate-500">{priceNote(source, entry)}</p>
          <input className={`${inputCls} w-full text-sm`} maxLength={255} value={lot.description || ""} onChange={(e) => patch(lot.id, { description: e.target.value })} placeholder="Remark for buyers" />
          <div className="relative">
            <input className={`${inputCls} w-full text-sm ${lot.note ? "pr-9" : ""}`} maxLength={255} value={lot.note || ""} onChange={(e) => patch(lot.id, { note: e.target.value })} placeholder="My remark (private)" />
            {lot.note && (
              <button type="button" onClick={() => patch(lot.id, { note: "" })} className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white" aria-label="Clear my remark"><X size={16} /></button>
            )}
          </div>
          {lot.type === "M" && (
            <>
              <div className="flex items-center gap-2 text-xs text-slate-300"><FigToggle open={figOpen} onClick={onToggleFig} /> Parts of this figure</div>
              {figOpen && (
                <table className="w-full text-sm"><tbody><FigPartsRows itemNo={lot.item_no} count={lot.qty} colSpan={1} /></tbody></table>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function StockPanel({ stock, update, prices, store, scope, showCollection }) {
  const [message, setMessage] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [openFigs, setOpenFigs] = useState(() => new Set()); // lot ids of minifigures shown part by part
  const toggleFig = (id) =>
    setOpenFigs((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const totals = useMemo(() => stockTotals(stock, prices), [stock, prices]);
  const sorted = useMemo(() => [...stock].sort(compareInventory), [stock]); // BrickLink's inventory order: black first, then down the colors
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(null);
  const { ask, dialog } = useConfirm();
  const isPhone = useIsPhone();
  const hideKey = `loose_hide_checked:${scope ? scope.name.toLowerCase() : ALL}`;
  const [hideChecked, setHideCheckedState] = useState(() => localStorage.getItem(hideKey) === "1");
  const setHideChecked = (on) => {
    setHideCheckedState(on);
    localStorage.setItem(hideKey, on ? "1" : "0");
  };
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => sorted.filter((l) => matchesQuery(l, words) && !(hideChecked && l.checked)), [sorted, query, hideChecked]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id, fields) => update((all) => all.map((l) => (l.id === id ? { ...l, ...fields } : l)));
  const checkedCount = stock.filter((l) => l.checked).length;
  const setChecked = (ids, checked) => {
    const set = new Set(ids);
    update((all) => all.map((l) => (set.has(l.id) && !!l.checked !== checked ? { ...l, checked } : l)));
  };

  // Space checks the outlined row (the first unchecked one) and the outline moves to the next; Backspace takes the last one back.
  // Typing in a remark or price box is left alone; the quantity box doesn't count as typing, so Space works from it.
  const currentId = shown.find((l) => !l.checked)?.id;
  const currentNote = shown.find((l) => !l.checked)?.note || "";
  const rootRef = useRef(null);
  const keyRef = useRef({});
  keyRef.current = { currentId, currentNote, blocked: showAdd || !!zoom };
  const historyRef = useRef([]);
  const scrollNextRef = useRef(false);
  useEffect(() => {
    const isTextField = (t) =>
      (t.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "reset"].includes(t.type)) || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable;
    let swallowKeyUp = false;
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || keyRef.current.blocked) return;
      if (e.key !== " " && e.key !== "Backspace" && e.key !== "ArrowDown") return;
      const t = e.target;
      const scope = rootRef.current?.closest(".card");
      if (!(t === document.body || scope?.contains(t)) || t.closest?.("[role=alertdialog],[role=dialog],form")) return;
      if (isTextField(t) && !(e.key === " " && t.closest?.("[data-loose-counter]"))) return;
      if (e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        const id = keyRef.current.currentId;
        if (!id) return;
        // Down arrow = goes in a bin: empty the private remark (the set reference) as well as checking. A bin tag stays: it is where the part goes.
        const clear = e.key === "ArrowDown" && !isBinTag(keyRef.current.currentNote);
        historyRef.current.push({ id, note: clear ? keyRef.current.currentNote : undefined });
        update((all) => all.map((l) => (l.id === id ? { ...l, checked: true, ...(clear ? { note: "" } : {}) } : l)));
      } else {
        const prev = historyRef.current.pop();
        if (!prev) return;
        e.preventDefault();
        update((all) => all.map((l) => (l.id === prev.id ? { ...l, checked: false, ...(prev.note !== undefined ? { note: prev.note } : {}) } : l)));
      }
      swallowKeyUp = e.key === " ";
      if (t !== document.body && !isTextField(t)) t.blur();
      scrollNextRef.current = true;
    };
    const onKeyUp = (e) => {
      if (swallowKeyUp && e.key === " ") {
        swallowKeyUp = false;
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [update]);
  useEffect(() => {
    if (!scrollNextRef.current) return;
    scrollNextRef.current = false;
    rootRef.current?.querySelector("[data-current-row]")?.scrollIntoView({ block: "nearest" });
  }, [currentId]);

  const download = () => {
    const { xml, count, skipped } = buildStoreXml(stock, prices);
    const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "bricklink-store-inventory.xml";
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`Downloaded ${count} lot${count === 1 ? "" : "s"}${skipped ? `; ${skipped} without a price were left out` : ""}. On BrickLink: Inventory → Upload.`);
  };

  const clearAll = () => {
    const ids = new Set(stock.map((l) => l.id));
    const where = scope ? `“${collectionLabel(scope.name)}”` : "Loose Parts";
    ask(
      {
        title: scope ? `Clear ${where}?` : `Clear all ${stock.length} lot${stock.length === 1 ? "" : "s"}?`,
        message: `This removes ${stock.length} lot${stock.length === 1 ? "" : "s"} from ${where} on every device. (Add to BrickLink removes added lots by itself; use this after an XML upload.)`,
        yesLabel: "Yes, clear list",
        noLabel: "No, keep them",
      },
      () => update((all) => all.filter((l) => !ids.has(l.id)))
    );
  };

  const clearShownRemarks = () => {
    const ids = new Set(shown.filter((l) => l.note).map((l) => l.id));
    ask(
      { title: "Clear my remarks?", message: `This empties “My remark (private)” on ${ids.size} lot${ids.size === 1 ? "" : "s"} shown. Buyer remarks are not touched.`, yesLabel: "Yes, clear them", noLabel: "No, keep them" },
      () => update((all) => all.map((l) => (ids.has(l.id) ? { ...l, note: "" } : l)))
    );
  };

  // Writes where each part is kept (craft box, labelled drawer, "Minifigures") into the empty remarks of the lots shown.
  const fillShownRemarks = () => {
    const tags = binTagsFor(shown, store.inventory?.items);
    if (!tags.size) {
      setMessage("Nothing to fill: the lots shown already have a remark, will top up a lot in your store, or are found by part number in the cabinets.");
      return;
    }
    update((all) => all.map((l) => (tags.has(l.id) ? { ...l, note: tags.get(l.id) } : l)));
    const counts = new Map();
    for (const tag of tags.values()) counts.set(tag, (counts.get(tag) || 0) + 1);
    setMessage(`Filled “My remark (private)” on ${tags.size} lot${tags.size === 1 ? "" : "s"}: ${[...counts].map(([tag, n]) => `${tag} ${n}`).join(", ")}. Lots that top up a store lot or live in the cabinets were left blank.`);
  };

  const removeLot = (lot) =>
    ask(
      { title: "Remove this lot?", message: `${lot.name || lot.item_no}${lot.type === "P" && lot.color_id ? ` · ${colorName(lot.color_id)}` : ""} (${lot.qty}) will be removed from Loose Parts on every device.` },
      () => update((all) => all.filter((l) => l.id !== lot.id))
    );

  if (!stock.length) {
    return (
      <div className="flex-1 flex items-center justify-center py-16 text-slate-500 text-center">
        <div>
          <div className="text-5xl mb-3">🔩</div>
          <p className="font-semibold">{scope ? `Nothing in “${collectionLabel(scope.name)}” yet.` : "No loose parts yet."}</p>
          <p className="text-xs mt-1">Use <b>Identify from photo</b> or <b>Add a part or minifigure by number</b>.</p>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} data-voice-scroll className="flex flex-col gap-2 min-h-0 flex-1 overflow-y-auto">
      {dialog}
      {zoom && <ZoomedLot lot={zoom} onClose={() => setZoom(null)} />}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
        <p className="text-xs text-slate-300 sm:flex-1 sm:min-w-0">
          {totals.lots} lot{totals.lots === 1 ? "" : "s"} · {totals.pieces} pieces · listing value <b className="text-green-300">{money(totals.value)}</b>
          {totals.unpriced > 0 && <span className="text-amber-300"> · {totals.unpriced} not priced yet</span>}
        </p>
        <div className="grid grid-cols-3 sm:flex items-stretch gap-2">
          <button onClick={() => setShowAdd(true)} className="col-span-3 sm:col-span-1 flex items-center justify-center gap-2 min-h-[52px] sm:min-h-[40px] bg-green-600 hover:bg-green-500 text-white text-base sm:text-sm font-bold px-4 rounded-xl" title="Review, then add these lots to your BrickLink store">
            <Upload size={18} /> Add to BrickLink
          </button>
          <button onClick={store.refresh} disabled={store.loading} className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 min-h-[56px] sm:min-h-[40px] bg-lego-card hover:bg-white/10 border border-white/10 text-slate-200 text-xs sm:text-sm font-bold px-2 sm:px-3 rounded-xl" title="Re-check how many of each part your BrickLink store has">
            <RefreshCw size={18} className={store.loading ? "animate-spin" : ""} /> Recheck store
          </button>
          <button onClick={download} className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 min-h-[56px] sm:min-h-[40px] bg-lego-card hover:bg-white/10 border border-white/10 text-slate-200 text-xs sm:text-sm font-bold px-2 sm:px-3 rounded-xl" title="Backup: a file for BrickLink's Inventory → Upload page">
            <Download size={18} /> Download XML
          </button>
          <button onClick={clearAll} className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 min-h-[56px] sm:min-h-[40px] bg-lego-card hover:bg-red-600/20 border border-red-500/40 text-red-300 hover:text-red-200 text-xs sm:text-sm font-bold px-2 sm:px-3 rounded-xl" title="Empty the list after uploading it to BrickLink">
            <Trash2 size={18} /> Clear list
          </button>
        </div>
      </div>
      <div className="sticky top-0 z-10 bg-lego-card py-1 shrink-0"><div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
        <input
          type="text"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search parts: number, name or color"
          aria-label="Search loose parts"
          className={`${inputCls} w-full pl-9 pr-10 min-h-[44px] text-base`}
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white" aria-label="Clear search">
            <X size={16} />
          </button>
        )}
      </div></div>
      <div className="flex items-center gap-2 flex-wrap text-xs shrink-0">
        <span className={`font-bold ${checkedCount === stock.length ? "text-green-300" : "text-slate-300"}`}>Checked {checkedCount} / {stock.length}</span>
        <div className="flex-1 min-w-[80px] h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full bg-green-500 transition-all" style={{ width: `${stock.length ? (checkedCount / stock.length) * 100 : 0}%` }} />
        </div>
        <label className="flex items-center gap-1.5 text-slate-300"><input type="checkbox" checked={hideChecked} onChange={(e) => setHideChecked(e.target.checked)} /> Hide checked</label>
        <button type="button" onClick={() => setChecked(shown.map((l) => l.id), true)} className="text-slate-300 hover:text-white underline">Check all shown</button>
        <button type="button" onClick={() => setChecked(shown.map((l) => l.id), false)} className="text-slate-300 hover:text-white underline">Uncheck all shown</button>
        <button type="button" onClick={clearShownRemarks} disabled={!shown.some((l) => l.note)} className="text-slate-300 hover:text-white underline disabled:opacity-40 disabled:no-underline" title="Empty “My remark” on every lot shown (use the search or Hide checked to pick which)">Clear my remarks on shown</button>
        <button type="button" onClick={fillShownRemarks} disabled={!store.inventory} className="text-slate-300 hover:text-white underline disabled:opacity-40 disabled:no-underline" title="Fill each empty “My remark” on the lots shown with where the part is kept: its craft box or labelled drawer, or Minifigures. New lots get this by themselves; use it to redo ones you emptied. Remarks you already typed are kept.">Fill my remarks on shown</button>
        {!isPhone && <span className="basis-full text-[11px] text-slate-500">Press Space to check the outlined row and move to the next. Backspace undoes the last one.</span>}
      </div>
      {words.length > 0 && (
        <p className="text-xs text-slate-400">
          {shown.length ? `${shown.length} of ${sorted.length} lots match` : "No lots match that. Check the spelling or try the part number."}
          {shown.length > 0 && <span> · {shown.reduce((n, l) => n + l.qty, 0)} pieces</span>}
        </p>
      )}
      {message && <p className="text-xs text-sky-300">{message}</p>}
      {store.error && <p className="text-xs text-red-300">{store.error}</p>}
      {showAdd && (
        <AddLotsToBrickLinkModal
          stock={stock}
          prices={prices}
          store={store}
          onDone={(added) => update((all) => all.filter((l) => !added.has(l.id)))}
          onClose={() => setShowAdd(false)}
        />
      )}

      {isPhone ? (
        <div className="flex flex-col shrink-0">
          {shown.map((lot) => (
            <StockCard
              key={lot.id}
              lot={lot}
              prices={prices}
              store={store}
              patch={patch}
              onRemove={() => removeLot(lot)}
              onZoom={setZoom}
              figOpen={openFigs.has(lot.id)}
              onToggleFig={() => toggleFig(lot.id)}
              showCollection={showCollection}
            />
          ))}
        </div>
      ) : (
      <div className="overflow-x-auto shrink-0">
        <table className="w-full text-sm min-w-[960px]">
          <thead className="bg-lego-card">
            <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/10">
              <th className="pb-2 w-6" /><th className="pb-2">Part</th><th className="pb-2">In my store</th><th className="pb-2">Qty</th><th className="pb-2">Cond.</th>
              <th className="pb-2">Price each</th><th className="pb-2">Remark for buyers</th><th className="pb-2">My remark (private)</th><th className="pb-2 text-right pr-2">Lot</th><th />
            </tr>
          </thead>
          <tbody>
            {shown.map((lot) => {
              const { price, source, entry } = lotPrice(lot, prices);
              const current = lot.id === currentId;
              return (
                <Fragment key={lot.id}>
                <tr
                  data-current-row={current ? "" : undefined}
                  onClick={() => patch(lot.id, { checked: !lot.checked })}
                  className={`border-t border-white/5 cursor-pointer select-none hover:bg-white/5 ${lot.checked ? "bg-green-500/10" : ""} ${current ? "outline outline-2 -outline-offset-2 outline-lego-blue/70" : ""}`}
                >
                  <td className="py-1 pr-1 w-6 text-center" title={lot.checked ? "Checked: tap the row to undo" : "Tap the row to mark as checked"}>
                    <span className={`text-base font-black ${lot.checked ? "text-green-400" : "text-white/15"}`}>✓</span>
                  </td>
                  <td className="py-1 pr-2">
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      {lot.type === "M" && <FigToggle open={openFigs.has(lot.id)} onClick={() => toggleFig(lot.id)} />}
                      <button type="button" onClick={() => setZoom(lot)} className="shrink-0 cursor-zoom-in rounded-lg hover:ring-2 hover:ring-lego-blue transition" title="Click to enlarge" aria-label={`Enlarge ${lot.item_no}`}>
                        <Thumb src={itemImageUrl(lot)} className="w-14 h-14" />
                      </button>
                      <div className="min-w-0">
                        <p className="text-xs text-white truncate max-w-[260px]" title={lot.name}>{lot.name || lot.item_no}</p>
                        <p className="text-[11px] text-slate-400 truncate max-w-[260px]">
                          <a href={itemCatalogUrl(lot)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono">{lot.item_no}</a>
                          {` · ${lot.type === "P" ? colorName(lot.color_id) || "No color" : "Minifig"}`}
                          {showCollection && <span className="ml-1.5 text-[10px] text-amber-300 border border-amber-400/30 rounded px-1">{collectionLabel(lot.collection)}</span>}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-1 pr-2 w-44 leading-tight" onClick={(e) => e.stopPropagation()}>
                    <StoreCount item={lot} store={store} />
                  </td>
                  <td className="py-1 pr-2 w-28" data-loose-counter onClick={(e) => e.stopPropagation()}>
                    <IntField min={1} height="h-8" value={lot.qty} onChange={(qty) => patch(lot.id, { qty })} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
                  </td>
                  <td className="py-1 pr-2" onClick={(e) => e.stopPropagation()}>
                    <select value={lot.condition} onChange={(e) => patch(lot.id, { condition: e.target.value })} className={`${inputCls} text-xs py-1`}>
                      {Object.entries(CONDITION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </td>
                  <td className="py-1 pr-2 w-24" onClick={(e) => e.stopPropagation()}>
                    <DecimalField
                      value={lot.price}
                      placeholder={price > 0 && source !== "manual" ? price.toFixed(2) : "price"}
                      onChange={(text) => {
                        const n = parseFloat(text);
                        if (text === "") patch(lot.id, { price: null });
                        else if (!isNaN(n)) patch(lot.id, { price: n });
                      }}
                      className={`${inputCls} w-full py-1 ${lot.price ? "text-green-300 font-bold" : ""}`}
                      title={`${priceNote(source, entry)}. Type a price to override it; clear it to go back to automatic.`}
                    />
                  </td>
                  <td className="py-1 pr-2" onClick={(e) => e.stopPropagation()}>
                    <input
                      className={`${inputCls} w-full min-w-[150px] text-xs py-1`}
                      maxLength={255}
                      value={lot.description || ""}
                      onChange={(e) => patch(lot.id, { description: e.target.value })}
                      placeholder="Remark for buyers"
                      title="Shown to buyers on the BrickLink listing. A lot with a remark is listed on its own."
                    />
                  </td>
                  <td className="py-1 pr-2" onClick={(e) => e.stopPropagation()}>
                    <div className="relative">
                      <input
                        className={`${inputCls} w-full min-w-[150px] text-xs py-1 ${lot.note ? "pr-7" : ""}`}
                        maxLength={255}
                        value={lot.note || ""}
                        onChange={(e) => patch(lot.id, { note: e.target.value })}
                        placeholder="My remark (private)"
                        title="Only you see this (BrickLink's Remarks field): where to find it, e.g. a bin or the part-out bag"
                      />
                      {lot.note && (
                        <button type="button" onClick={() => patch(lot.id, { note: "" })} className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white" title="Clear my remark (it goes in a bin)" aria-label="Clear my remark">
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="py-1 pr-2 text-right font-bold text-white whitespace-nowrap">{price > 0 ? money(price * lot.qty) : "—"}</td>
                  <td className="py-1 text-right" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => removeLot(lot)} className="p-2 text-slate-500 hover:text-red-400" title="Remove" aria-label="Remove this lot"><Trash2 size={16} /></button>
                  </td>
                </tr>
                {lot.type === "M" && openFigs.has(lot.id) && <FigPartsRows itemNo={lot.item_no} count={lot.qty} colSpan={10} />}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
      <p className="text-[11px] text-slate-500 shrink-0">
        Prices are in CAD. <b>Add to BrickLink</b> tops up a lot you already have in the same color and condition (keeping its price) and creates new lots for the rest. The XML download always creates new lots.
      </p>
    </div>
  );
}

export function LoosePartsModal({ stock, update, status, onClose, onAddFigureToWanted, onAddFigureToInventory }) {
  const [tab, setTab] = useState(stock.length ? "stock" : "identify");
  const store = useStoreInventory();

  // Each lot gets its "where it is kept" remark written once, the first time it shows up with the store check loaded (new lots,
  // and the existing ones the first time this device sees them). A remark you empty later stays empty; "Fill my remarks" refills it.
  const offeredRef = useRef(null);
  useEffect(() => {
    const items = store.inventory?.items;
    if (!items) return;
    if (!offeredRef.current) {
      try {
        offeredRef.current = new Set(JSON.parse(localStorage.getItem(LOOSE_OFFERED_KEY)) || []);
      } catch {
        offeredRef.current = new Set();
      }
    }
    const offer = offerRemarks(stock, offeredRef.current, items);
    if (!offer) return;
    offeredRef.current = offer.offered;
    localStorage.setItem(LOOSE_OFFERED_KEY, JSON.stringify([...offer.offered]));
    if (offer.tags.size) update((all) => all.map((l) => (offer.tags.has(l.id) && !l.note ? { ...l, note: offer.tags.get(l.id) } : l)));
  }, [stock, store.inventory, update]);
  const { askName, nameDialog } = usePrompt();
  const { ask: askYesNo, dialog: yesNoDialog } = useConfirm();
  const [showManual, setShowManual] = useState(false);

  // Collections: named groups of lots (a bin, a purchase). Which one is open, which one new pieces go into, and the empty ones
  // you've created are remembered on this device.
  const [view, setView] = useState(() => localStorage.getItem("loose_view") ?? ALL);
  const [addToChoice, setAddTo] = useState(() => localStorage.getItem("loose_add_to") ?? "");
  const [extra, setExtra] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("loose_extra_collections")) || [];
    } catch {
      return [];
    }
  });
  useEffect(() => localStorage.setItem("loose_view", view), [view]);
  useEffect(() => localStorage.setItem("loose_add_to", addToChoice), [addToChoice]);
  useEffect(() => localStorage.setItem("loose_extra_collections", JSON.stringify(extra)), [extra]);

  const summary = useMemo(() => collectionSummary(stock), [stock]);
  const names = useMemo(() => {
    const byKey = new Map(summary.map((s) => [s.name.toLowerCase(), s.name]));
    for (const n of extra) if (!byKey.has(n.toLowerCase())) byKey.set(n.toLowerCase(), n);
    return [...byKey.values()].sort((a, b) => (a === "") - (b === "") || a.localeCompare(b, "en", { sensitivity: "base" }));
  }, [summary, extra]);
  const find = (name) => names.find((n) => n.toLowerCase() === String(name).toLowerCase());
  const openView = view === ALL ? ALL : find(view) ?? ALL;
  const addTo = find(addToChoice) ?? names[0] ?? "";
  const scoped = useMemo(
    () => (openView === ALL ? stock : stock.filter((l) => cleanCollection(l.collection).toLowerCase() === openView.toLowerCase())),
    [stock, openView]
  );

  const chooseView = (name) => {
    setView(name);
    if (name !== ALL) setAddTo(name);
  };
  const newCollection = () =>
    askName({ title: "New collection", message: "A name for this bin or lot, for example “Star Wars lot”.", okLabel: "Create", placeholder: "Collection name" }, (text) => {
      const name = cleanCollection(text);
      if (!name) return;
      setExtra((e) => [...e.filter((x) => x.toLowerCase() !== name.toLowerCase()), name]);
      setView(name);
      setAddTo(name);
    });
  const deleteCollection = (name) => {
    const ids = stock.filter((l) => cleanCollection(l.collection).toLowerCase() === name.toLowerCase()).map((l) => l.id);
    const pieces = stock.filter((l) => ids.includes(l.id)).reduce((n, l) => n + l.qty, 0);
    askYesNo(
      {
        title: `Delete “${name}”?`,
        message: ids.length
          ? `This deletes the list and its ${ids.length} lot${ids.length === 1 ? "" : "s"} (${pieces} pieces) from Loose Parts on every device. This can't be undone from here.`
          : "This list is empty. It will be removed.",
        yesLabel: ids.length ? "Yes, delete list and lots" : "Yes, delete list",
        noLabel: "No, keep it",
      },
      () => {
        if (ids.length) {
          const gone = new Set(ids);
          update((all) => all.filter((l) => !gone.has(l.id)));
        }
        setExtra((e) => e.filter((x) => x.toLowerCase() !== name.toLowerCase()));
        setView(ALL);
        if (addToChoice.toLowerCase() === name.toLowerCase()) setAddTo("");
      }
    );
  };
  const renameCollection = (old) =>
    askName({ title: "Rename collection", message: "Naming it the same as another collection joins them.", value: old, okLabel: "Rename" }, (text) => {
      const name = cleanCollection(text);
      if (!name || name === old) return;
      const ids = stock.filter((l) => cleanCollection(l.collection).toLowerCase() === old.toLowerCase()).map((l) => l.id);
      if (ids.length) update((all) => moveLots(all, ids, name));
      setExtra((e) => [...e.filter((x) => x.toLowerCase() !== old.toLowerCase() && x.toLowerCase() !== name.toLowerCase()), name]);
      if (view.toLowerCase() === old.toLowerCase()) setView(name);
      if (addToChoice.toLowerCase() === old.toLowerCase()) setAddTo(name);
    });

  // Automatic prices come live from BrickLink (cached on the server for a week).
  const [prices, setPrices] = useState({});
  const wantedKeys = [...new Set(stock.filter((l) => !l.price).map(priceKey))].join(",");
  useEffect(() => {
    if (!wantedKeys) return;
    for (const key of wantedKeys.split(",")) {
      const [type, item_no, color_id, condition] = key.split("|");
      fetchLivePrice({ type, item_no, color_id: Number(color_id), condition })
        .then((entry) => setPrices((p) => ({ ...p, [key]: entry })))
        .catch(() => {});
    }
  }, [wantedKeys]);

  const statusColor = { saved: "text-green-400", saving: "text-slate-400", error: "text-red-400", idle: "text-slate-500" }[status.kind];
  const rootRef = useRef(null);
  const voice = useVoicePaging(rootRef);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={rootRef} className="card w-full max-w-7xl       h-[92vh] flex flex-col gap-2 sm:gap-3 p-3 sm:p-4">
              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <div className="min-w-0 flex-1 sm:flex-none sm:w-64">
                  <h2 className="text-xl font-black text-white leading-tight">Loose Parts</h2>
                  <p className={`text-xs truncate ${statusColor}`} title={status.msg || undefined}>{status.msg || "Identify loose pieces from a photo, then list them in your BrickLink store."}</p>
                </div>
                <div className="order-last sm:order-none w-full sm:w-auto sm:flex-1 grid grid-cols-2 gap-2">
                  {[
                    { id: "stock", label: `Stock (${stock.length})`, icon: <Boxes size={18} /> },
                    { id: "identify", label: "Identify from photo", icon: <Camera size={18} /> },
                  ].map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setTab(t.id)}
                      className={`flex items-center justify-center gap-2 min-h-[44px] text-sm font-bold px-3 py-1.5 rounded-xl border-2 transition-colors ${
                        tab === t.id ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-300 hover:text-white"
                      }`}
                    >
                      {t.icon} {t.label}
                    </button>
                  ))}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {voice.supported && (
              <button
                onClick={voice.toggle}
                className={`flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border text-sm font-bold ${voice.on ? "bg-red-600/80 border-red-400 text-white animate-pulse" : "bg-lego-accent/30 border-white/10 text-slate-300 hover:text-white"}`}
                title={voice.on ? "Listening: say next, previous, top or bottom. Tap to stop." : 'Voice paging: say "next" or "previous" to scroll'}
                aria-pressed={voice.on}
              >
                {voice.on ? <Mic size={18} /> : <MicOff size={18} />} {voice.on ? "Listening" : "Voice"}
              </button>
            )}
            <button onClick={onClose} className="p-2.5 text-slate-400 hover:text-white" aria-label="Close"><X size={22} /></button>
          </div>
        </div>
        {(voice.on || voice.error) && (
          <p className={`text-xs -mt-2 ${voice.error ? "text-red-300" : "text-slate-400"}`}>
            {voice.error || `Say "next", "previous", "top" or "bottom".${voice.heard ? ` Heard: “${voice.heard}”` : ""}`}
          </p>
        )}

        <CollectionBar
          trailing={tab === "stock" && !showManual ? (
            <button type="button" onClick={() => setShowManual(true)} className="flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border-2 border-dashed border-white/20 text-slate-200 hover:text-white hover:border-white/40 text-sm font-bold">
              <Plus size={16} /> Add a part or minifigure by number
            </button>
          ) : null}
          mode={tab}
          names={tab === "identify" && !names.length ? [""] : names}
          summary={summary}
          value={tab === "stock" ? openView : addTo}
          onChange={tab === "stock" ? chooseView : setAddTo}
          onNew={newCollection}
          onRename={renameCollection}
          onDelete={deleteCollection}
          totalLots={stock.length}
        />
        {nameDialog}
        {yesNoDialog}
        {tab === "stock" && showManual && (
          <ManualAddLot
            names={names}
            collection={addTo}
            onCollection={setAddTo}
            onAdd={(lot) => update((all) => addLots(all, [lot]))}
            onClose={() => setShowManual(false)}
          />
        )}

        {tab === "stock" ? (
          <StockPanel
            key={openView}
            stock={scoped}
            update={update}
            prices={prices}
            store={store}
            scope={openView === ALL ? null : { name: openView }}
            showCollection={openView === ALL && names.length > 1}
          />
        ) : (
          <IdentifyPanel
            store={store}
            onAddFigureToWanted={onAddFigureToWanted}
            onAddFigureToInventory={onAddFigureToInventory}
            onAdd={(lots) => {
              update((all) => addLots(all, lots.map((l) => ({ ...l, collection: addTo }))));
              setView(addTo);
              setTab("stock");
            }}
          />
        )}
      </div>
    </div>
  );
}
