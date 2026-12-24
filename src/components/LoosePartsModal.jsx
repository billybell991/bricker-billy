import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { X, Download, RefreshCw, Trash2, Camera, Boxes, Upload, Search, Mic, MicOff, ChevronDown, ChevronUp } from "lucide-react";
import { colorName, itemImageUrl, itemCatalogUrl } from "../lib/usedParts.js";
import { compareInventory } from "../lib/blOrder.js";
import { useVoicePaging } from "../lib/useVoicePaging.js";
import { CONDITION_LABEL, addLots, buildStoreXml, cleanCollection, collectionLabel, collectionSummary, lotPrice, moveLots, priceKey, stockTotals } from "../lib/looseParts.js";
import { LIST_PRICE_PCT } from "../lib/pricing.js";
import { fetchLivePrice } from "../lib/blPrice.js";
import { StoreCount, useStoreInventory } from "../lib/storeInventory.jsx";
import { IdentifyPanel } from "./IdentifyPanel.jsx";
import { FigToggle, FigPartsRows } from "./MinifigBreakdown.jsx";
import { AddLotsToBrickLinkModal } from "./AddLotsToBrickLinkModal.jsx";
import { useConfirm, usePrompt } from "./ConfirmDialog.jsx";
import { ALL, CollectionBar } from "./CollectionBar.jsx";
import { QtyStepper, inputCls, Thumb } from "./usedPartsShared.jsx";
import { DecimalField } from "./NumberFields.jsx";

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

// Moves a lot to another collection.
function MoveSelect({ lot, names, onMove, className }) {
  if (names.length < 2) return null;
  return (
    <label className="text-[10px] uppercase tracking-wider text-slate-400">
      Collection
      <select value={cleanCollection(lot.collection)} onChange={(e) => onMove(lot, e.target.value)} className={className}>
        {names.map((n) => <option key={n || "unsorted"} value={n}>{collectionLabel(n)}</option>)}
      </select>
    </label>
  );
}

// One lot as a compact card for phones: picture, name, color and quantity up front; price and remarks behind the arrow.
function StockCard({ lot, prices, store, patch, onRemove, onZoom, figOpen, onToggleFig, names, showCollection, onMove }) {
  const [open, setOpen] = useState(false);
  const { price, source, entry } = lotPrice(lot, prices);
  return (
    <div className="border-t border-white/5 py-2.5">
      <div className="flex items-start gap-3">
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
          <input className={`${inputCls} w-full text-sm`} maxLength={255} value={lot.note || ""} onChange={(e) => patch(lot.id, { note: e.target.value })} placeholder="My remark (private)" />
          <MoveSelect lot={lot} names={names} onMove={onMove} className={`${inputCls} block mt-1 text-sm`} />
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

function StockPanel({ stock, update, prices, store, scope, names, showCollection }) {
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
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => sorted.filter((l) => matchesQuery(l, words)), [sorted, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id, fields) => update((all) => all.map((l) => (l.id === id ? { ...l, ...fields } : l)));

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

  const moveOne = (lot, name) => update((all) => moveLots(all, [lot.id], name));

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
          <p className="text-xs mt-1">Use <b>Identify from photo</b> to add pieces.</p>
        </div>
      </div>
    );
  }

  return (
    <div data-voice-scroll className="flex flex-col gap-3 min-h-0 flex-1 overflow-y-auto">
      {dialog}
      {zoom && <ZoomedLot lot={zoom} onClose={() => setZoom(null)} />}
      <p className="text-xs text-slate-300 shrink-0">
        {totals.lots} lot{totals.lots === 1 ? "" : "s"} · {totals.pieces} pieces · listing value <b className="text-green-300">{money(totals.value)}</b>
        {totals.unpriced > 0 && <span className="text-amber-300"> · {totals.unpriced} not priced yet</span>}
      </p>
      <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-stretch gap-2 shrink-0">
        <button onClick={() => setShowAdd(true)} className="col-span-3 sm:col-span-1 flex items-center justify-center gap-2 min-h-[52px] bg-green-600 hover:bg-green-500 text-white text-base font-bold px-4 rounded-xl" title="Review, then add these lots to your BrickLink store">
          <Upload size={18} /> Add to BrickLink
        </button>
        <button onClick={store.refresh} disabled={store.loading} className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 min-h-[56px] bg-lego-card hover:bg-white/10 border border-white/10 text-slate-200 text-xs sm:text-sm font-bold px-2 sm:px-3 rounded-xl" title="Re-check how many of each part your BrickLink store has">
          <RefreshCw size={18} className={store.loading ? "animate-spin" : ""} /> Recheck store
        </button>
        <button onClick={download} className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 min-h-[56px] bg-lego-card hover:bg-white/10 border border-white/10 text-slate-200 text-xs sm:text-sm font-bold px-2 sm:px-3 rounded-xl" title="Backup: a file for BrickLink's Inventory → Upload page">
          <Download size={18} /> Download XML
        </button>
        <button onClick={clearAll} className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 min-h-[56px] bg-lego-card hover:bg-red-600/20 border border-red-500/40 text-red-300 hover:text-red-200 text-xs sm:text-sm font-bold px-2 sm:px-3 rounded-xl" title="Empty the list after uploading it to BrickLink">
          <Trash2 size={18} /> Clear list
        </button>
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
          className={`${inputCls} w-full pl-9 pr-10 min-h-[48px] text-base`}
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-white" aria-label="Clear search">
            <X size={16} />
          </button>
        )}
      </div></div>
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
              names={names}
              showCollection={showCollection}
              onMove={moveOne}
            />
          ))}
        </div>
      ) : (
      <div className="overflow-x-auto shrink-0">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-lego-card">
            <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/10">
              <th className="pb-2">Part</th><th className="pb-2">Color</th><th className="pb-2">Cond.</th>
              <th className="pb-2">Qty</th><th className="pb-2">Price each</th><th className="pb-2 text-right pr-2">Lot</th><th />
            </tr>
          </thead>
          <tbody>
            {shown.map((lot) => {
              const { price, source, entry } = lotPrice(lot, prices);
              return (
                <Fragment key={lot.id}>
                <tr className="border-t border-white/5">
                  <td className="py-1.5 pr-2">
                    <div className="flex items-center gap-2">
                      {lot.type === "M" && <FigToggle open={openFigs.has(lot.id)} onClick={() => toggleFig(lot.id)} />}
                      <LotImage lot={lot} onZoom={setZoom} />
                      <div className="min-w-0">
                        <a href={itemCatalogUrl(lot)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono text-xs">{lot.item_no}</a>
                        <p className="text-[11px] text-slate-400 truncate max-w-[220px]">{lot.name}</p>
                        {showCollection && <span className="inline-block text-[10px] text-amber-300 border border-amber-400/30 rounded px-1">{collectionLabel(lot.collection)}</span>}
                        <StoreCount item={lot} store={store} />
                        <input
                          className={`${inputCls} w-full max-w-[240px] mt-1 text-[11px] py-1`}
                          maxLength={255}
                          value={lot.description || ""}
                          onChange={(e) => patch(lot.id, { description: e.target.value })}
                          placeholder="Remark for buyers"
                          title="Shown to buyers on the BrickLink listing. A lot with a remark is listed on its own."
                        />
                        <input
                          className={`${inputCls} w-full max-w-[240px] mt-1 text-[11px] py-1`}
                          maxLength={255}
                          value={lot.note || ""}
                          onChange={(e) => patch(lot.id, { note: e.target.value })}
                          placeholder="My remark (private)"
                          title="Only you see this (BrickLink's Remarks field): a hint for where to find it"
                        />
                        <MoveSelect lot={lot} names={names} onMove={moveOne} className={`${inputCls} block mt-1 text-[11px] py-1 max-w-[240px]`} />
                      </div>
                    </div>
                  </td>
                  <td className="py-1.5 pr-2 text-xs text-slate-300">{lot.type === "P" ? colorName(lot.color_id) || "—" : "Minifig"}</td>
                  <td className="py-1.5 pr-2">
                    <select value={lot.condition} onChange={(e) => patch(lot.id, { condition: e.target.value })} className={`${inputCls} text-xs`}>
                      {Object.entries(CONDITION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <QtyStepper value={lot.qty} onChange={(qty) => patch(lot.id, { qty })} />
                  </td>
                  <td className="py-1.5 pr-2">
                    <div className="flex items-center gap-2">
                      <DecimalField
                        value={lot.price}
                        placeholder={price > 0 && source !== "manual" ? price.toFixed(2) : "price"}
                        onChange={(text) => {
                          const n = parseFloat(text);
                          if (text === "") patch(lot.id, { price: null });
                          else if (!isNaN(n)) patch(lot.id, { price: n });
                        }}
                        className={`${inputCls} w-24 ${lot.price ? "text-green-300 font-bold" : ""}`}
                        title="Type a price to override the automatic one; clear it to go back to automatic"
                      />
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 max-w-[210px]">{priceNote(source, entry)}</p>
                  </td>
                  <td className="py-1.5 pr-2 text-right font-bold text-white">{price > 0 ? money(price * lot.qty) : "—"}</td>
                  <td className="py-1.5 text-right">
                    <button onClick={() => removeLot(lot)} className="p-2 text-slate-500 hover:text-red-400" title="Remove" aria-label="Remove this lot"><Trash2 size={18} /></button>
                  </td>
                </tr>
                {lot.type === "M" && openFigs.has(lot.id) && <FigPartsRows itemNo={lot.item_no} count={lot.qty} colSpan={7} />}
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
  const { askName, nameDialog } = usePrompt();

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
      <div ref={rootRef} className="card w-full max-w-5xl h-[88vh] flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xl font-black text-white">Loose Parts</h2>
            <p className={`text-xs ${statusColor}`}>{status.msg || "Identify loose pieces from a photo, then list them in your BrickLink store."}</p>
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

        <div className="grid grid-cols-2 gap-2">
          {[
            { id: "stock", label: `Stock (${stock.length})`, icon: <Boxes size={20} /> },
            { id: "identify", label: "Identify from photo", icon: <Camera size={20} /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center justify-center gap-2 min-h-[56px] text-sm sm:text-base font-bold px-3 py-2 rounded-xl border-2 transition-colors ${
                tab === t.id ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-300 hover:text-white"
              }`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        <CollectionBar
          mode={tab}
          names={tab === "identify" && !names.length ? [""] : names}
          summary={summary}
          value={tab === "stock" ? openView : addTo}
          onChange={tab === "stock" ? chooseView : setAddTo}
          onNew={newCollection}
          onRename={renameCollection}
          totalLots={stock.length}
        />
        {nameDialog}

        {tab === "stock" ? (
          <StockPanel
            stock={scoped}
            update={update}
            prices={prices}
            store={store}
            scope={openView === ALL ? null : { name: openView }}
            names={names}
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
