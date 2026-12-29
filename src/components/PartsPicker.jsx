import { Fragment, useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import { colorName, itemKey, itemImageUrl, wantedLookup } from "../lib/usedParts.js";
import { fetchSetInventory } from "../lib/rebrickable.js";
import { fetchMinifigParts, figPartItems } from "../lib/minifigParts.js";
import { StoreCount, useStoreInventory } from "../lib/storeInventory.jsx";
import { collectionLabel, looseKey } from "../lib/looseParts.js";
import { compareInventory } from "../lib/blOrder.js";
import { inputCls, Thumb, WantedBadge, RebrickableKeyForm } from "./usedPartsShared.jsx";
import { FigToggle } from "./MinifigBreakdown.jsx";
import { IntField } from "./NumberFields.jsx";

// A minifigure's parts (item.fig = the figure's number) are rows of their own, so they get their own key.
export const inventoryRowKey = (item) => `${itemKey(item)}|${item.spare}${item.fig ? `|in:${item.fig}` : ""}`;

/** Note saved with a part added from this list. */
export const itemNote = (item) => (item.spare ? "spare" : item.fig ? `from ${item.fig}` : "");

const NO_TRACKED = new Set();

// " · Star Wars lot 2, Random parts bin 1": which collections hold the part. Nothing when it's all in one unnamed pile.
const whereText = (where = []) => (where.length === 1 && !where[0].name ? "" : ` · ${where.map((w) => `${collectionLabel(w.name)} ${w.qty}`).join(", ")}`);

// For a part you're short on: whether it's already in your BrickLink store (one shared lookup for the whole page)
// and whether you hold it as a loose part.
function ShortStock({ item, short, loose, onTake }) {
  const store = useStoreInventory();
  const have = loose?.[looseKey(item)];
  const takeQty = have ? Math.min(short, have.qty) : 0;
  return (
    <>
      <StoreCount item={item} store={store} className="block max-w-[170px] whitespace-normal leading-tight" />
      {have && (
        <span
          className={`block text-[11px] font-bold leading-tight ${have.qty >= short ? "text-green-300" : "text-amber-300"}`}
          title={have.note ? `Loose parts: ${have.note}` : "In your Loose Parts list"}
        >
          In loose parts: {have.qty}
          {have.qty >= short ? " ✓ enough" : ` (need ${short})`}
          {whereText(have.where)}
          {have.note ? ` · ${have.note}` : ""}
        </span>
      )}
      {onTake && takeQty > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTake(item, takeQty);
          }}
          className="mt-0.5 text-[11px] font-bold px-2 py-0.5 rounded-md bg-green-600/30 border border-green-500/50 text-green-200 hover:bg-green-600/50"
          title="Takes them out of Loose Parts and counts them as in this set"
        >
          Use {takeQty} from loose parts
        </button>
      )}
    </>
  );
}

// Listed the way BrickLink's inventory is (see lib/blOrder.js): parts by color then name, then figures, spares last.
// This only changes the order shown; counts and checks are stored per part and color.
const byColor = compareInventory;

// Bigger picture of a part or figure so it can be matched against the real piece. Click anywhere or press Esc to close.
function ZoomedImage({ item, onClose }) {
  const large = item.type === "M" ? `https://img.bricklink.com/ItemImage/ML/${encodeURIComponent(item.item_no)}.png` : item.img || itemImageUrl(item);
  const color = item.type === "P" ? (item.colorUnmapped ? "" : colorName(item.color_id) || item.color_name) : "Minifig";
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm cursor-zoom-out" onClick={onClose}>
      <div className="flex flex-col items-center gap-3 max-w-full">
        <img
          src={large}
          alt={item.name || item.item_no}
          referrerPolicy="no-referrer"
          className="w-[min(88vw,560px)] h-[min(60vh,560px)] object-contain bg-white rounded-2xl p-4"
          onError={(e) => {
            const fallback = itemImageUrl(item);
            if (e.target.src !== fallback && !e.target.dataset.triedFallback) {
              e.target.dataset.triedFallback = "1";
              e.target.src = fallback;
            }
          }}
        />
        <div className="text-center">
          <p className="text-sm font-bold text-white">{item.name || item.item_no}</p>
          <p className="text-xs text-slate-300">
            <span className="font-mono">{item.item_no}</span>
            {color ? ` · ${color}` : ""} · in set ×{item.qty}
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
}

const allPresent = (items) => Object.fromEntries(items.map((i) => [inventoryRowKey(i), i.qty]));

/** In "have" mode the picker holds how many of each part are on hand; this returns the shortfalls as { item, qty }. */
export function missingFromHave(items, have) {
  return items
    .map((item) => ({ item, qty: item.qty - Math.min(item.qty, have[inventoryRowKey(item)] ?? item.qty) }))
    .filter((m) => m.qty > 0 && !m.item.colorUnmapped);
}

// Loads a set's full parts list (Rebrickable → BrickLink IDs) and lets the user tick the missing ones.
// Selection is owned by the parent as { rowKey: qty } so it can decide what "add" means.
// mode="have": every row starts at the "in set" count and the user counts down what's actually there;
// selected then holds the on-hand count per row.
// A minifigure row can be expanded into its own parts. Those parts are added to the inventory handed to onInventory,
// so the parent treats them like any other row. In "missing" mode a figure and its parts are alternatives: picking one
// clears the other.
export function PartsPicker({ setId, wantedIndex, tracked = NO_TRACKED, selected, setSelected, onInventory, mode = "missing", verified, setVerified, resumeFor, loose, prefs, setPrefs, onTakeLoose, taken, onUndoTake }) {
  const haveMode = mode === "have";
  const canVerify = haveMode && !!setVerified;
  const [state, setState] = useState({ loading: false, error: "", needsKey: false, inventory: null });
  // The filter options live with the parent when it hands them in (so they come back with the set); otherwise they're kept here.
  const [localPrefs, setLocalPrefs] = useState({});
  const view = prefs ?? localPrefs;
  const setView = setPrefs ?? setLocalPrefs;
  const pref = (key) => (value) => setView((p) => ({ ...p, [key]: value }));
  const filter = view.filter ?? "";
  const setFilter = pref("filter");
  const showSpares = !!view.showSpares;
  const setShowSpares = pref("showSpares");
  const hideVerified = !!view.hideVerified;
  const setHideVerified = pref("hideVerified");
  const onlyMissing = !!view.onlyMissing;
  const setOnlyMissing = pref("onlyMissing");
  const [zoom, setZoom] = useState(null); // the row whose picture is enlarged
  const [reloadTick, setReloadTick] = useState(0);
  const [openFigs, setOpenFigs] = useState({}); // figure number → "loading" | "open" | error message
  const requestRef = useRef(0);
  const inventoryRef = useRef(null);
  const onInventoryRef = useRef(onInventory);
  const setSelectedRef = useRef(setSelected);
  const setVerifiedRef = useRef(setVerified);
  const resumeRef = useRef(resumeFor);
  const selectedRef = useRef(selected);
  const pendingFigsRef = useRef([]);
  onInventoryRef.current = onInventory;
  setSelectedRef.current = setSelected;
  setVerifiedRef.current = setVerified;
  resumeRef.current = resumeFor;
  selectedRef.current = selected;
  inventoryRef.current = state.inventory;

  useEffect(() => {
    const request = ++requestRef.current;
    // The parent can hand back the counts and checks from an earlier visit to this same set.
    const resuming = !!setId && resumeRef.current === setId;
    if (!resuming) {
      setSelectedRef.current({});
      setVerifiedRef.current?.({});
    }
    pendingFigsRef.current = [];
    setOpenFigs({});
    if (!setId) {
      setState({ loading: false, error: "", needsKey: false, inventory: null });
      return;
    }
    setState({ loading: true, error: "", needsKey: false, inventory: null });
    fetchSetInventory(setId, { fresh: reloadTick > 0 })
      .then((inventory) => {
        if (request !== requestRef.current) return;
        if (resuming && haveMode) {
          // Counts typed into a minifigure's parts need those parts loaded again to be counted.
          pendingFigsRef.current = [...new Set(Object.keys(selectedRef.current).map((k) => k.match(/\|in:(.+)$/)?.[1]).filter(Boolean))];
        }
        setState({ loading: false, error: "", needsKey: false, inventory });
        if (haveMode) setSelectedRef.current((prev) => ({ ...allPresent(inventory.items || []), ...(resuming ? prev : {}) }));
        onInventoryRef.current?.(inventory);
      })
      .catch((e) => {
        if (request !== requestRef.current) return;
        setState({ loading: false, error: e.message || "Could not load the parts list.", needsKey: !!e.needsKey, inventory: null });
      });
    return () => {
      requestRef.current++; // a late answer for a set we've moved off must not touch the current one
    };
  }, [setId, reloadTick, haveMode]);

  const toggleFig = (fig) => {
    const no = fig.item_no;
    if (openFigs[no] === "open" || openFigs[no] === "loading") {
      setOpenFigs((o) => {
        const { [no]: _closed, ...rest } = o;
        return rest;
      });
      return;
    }
    if (inventoryRef.current?.items.some((i) => i.fig === no)) {
      setOpenFigs((o) => ({ ...o, [no]: "open" })); // parts already loaded: just show them again
      return;
    }
    const request = requestRef.current;
    setOpenFigs((o) => ({ ...o, [no]: "loading" }));
    fetchMinifigParts(no)
      .then((parts) => {
        if (request !== requestRef.current) return;
        if (!parts.length) {
          setOpenFigs((o) => ({ ...o, [no]: "BrickLink has no parts breakdown for this figure." }));
          return;
        }
        const inventory = { ...inventoryRef.current, items: [...inventoryRef.current.items, ...figPartItems(parts, no, fig.qty)] };
        inventoryRef.current = inventory;
        setState((s) => ({ ...s, inventory }));
        setOpenFigs((o) => ({ ...o, [no]: "open" }));
        onInventoryRef.current?.(inventory);
      })
      .catch((e) => {
        if (request === requestRef.current) setOpenFigs((o) => ({ ...o, [no]: e.message || "Couldn't load this figure's parts." }));
      });
  };

  useEffect(() => {
    if (!zoom) return;
    const onKey = (e) => e.key === "Escape" && (e.stopPropagation(), setZoom(null));
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [zoom]);

  // After a resume, reopen the figures whose parts had been counted.
  useEffect(() => {
    if (!state.inventory) return;
    for (const no of pendingFigsRef.current.splice(0)) {
      const fig = state.inventory.items.find((i) => i.type === "M" && i.item_no === no && !i.fig);
      if (fig) toggleFig(fig);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.inventory]);

  const isShort = (i) => (selected[inventoryRowKey(i)] ?? i.qty) < i.qty;

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const items = state.inventory?.items || [];
    const onlyShort = canVerify && onlyMissing;
    return items.filter(
      (i) =>
        !i.fig &&
        // Only missing lists every short part, even a checked one or a spare, so it always agrees with the "N parts short" count
        (showSpares || !i.spare || (onlyShort && isShort(i))) &&
        !(canVerify && hideVerified && !onlyMissing && verified?.[inventoryRowKey(i)]) &&
        // a figure stays when any of its parts is short
        (!onlyShort || isShort(i) || (i.type === "M" && items.some((p) => p.fig === i.item_no && isShort(p)))) &&
        (!q || [i.item_no, i.name, i.color_name].some((v) => String(v).toLowerCase().includes(q)))
    ).sort(byColor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.inventory, filter, showSpares, hideVerified, onlyMissing, selected, canVerify, verified]);

  const selectable = (item) => !item.colorUnmapped && !tracked.has(itemKey(item));

  const partsOf = (fig) => (state.inventory?.items || []).filter((i) => i.fig === fig.item_no);
  const partsShown = (fig) => partsOf(fig).filter((p) => !(canVerify && onlyMissing) || isShort(p));

  const toggleVerified = (item) => setVerified((v) => ({ ...v, [inventoryRowKey(item)]: !v[inventoryRowKey(item)] }));

  const setNeeded = (item, value) => {
    const key = inventoryRowKey(item);
    const qty = Math.min(item.qty, Math.max(0, parseInt(value, 10) || 0));
    const items = state.inventory?.items || [];
    setSelected((s) => {
      if (haveMode) return { ...s, [key]: qty };
      const { [key]: _removed, ...rest } = s;
      if (qty <= 0) return rest;
      const next = { ...rest, [key]: qty };
      // whole figure and its parts are alternatives
      const clear = item.fig
        ? [inventoryRowKey({ type: "M", item_no: item.fig, spare: false })]
        : item.type === "M" ? items.filter((i) => i.fig === item.item_no).map(inventoryRowKey) : [];
      for (const k of clear) delete next[k];
      return next;
    });
  };

  // "3 parts picked" / "2 parts short" for a collapsed figure whose parts have been touched
  const figSummary = (fig) => {
    const parts = partsOf(fig);
    const touched = haveMode
      ? parts.filter((p) => (selected[inventoryRowKey(p)] ?? p.qty) < p.qty)
      : parts.filter((p) => inventoryRowKey(p) in selected);
    return touched.length ? `${touched.length} part${touched.length === 1 ? "" : "s"} ${haveMode ? "short" : "picked"}` : "";
  };

  // The row Space checks next: the first unchecked one as listed (a figure's parts follow the figure).
  const displayRows = useMemo(
    () => rows.flatMap((i) => (i.type === "M" && openFigs[i.item_no] === "open" ? [i, ...partsShown(i)] : [i])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, openFigs, state.inventory, selected, onlyMissing]
  );
  const currentKey = canVerify ? displayRows.map(inventoryRowKey).find((k) => !verified?.[k]) : undefined;
  const keyRef = useRef({});
  keyRef.current = { currentKey, zoomOpen: !!zoom };
  const historyRef = useRef([]); // rows checked with Space, newest last, for Backspace
  const scrollNextRef = useRef(false);
  const rootRef = useRef(null);

  // Space checks the highlighted row and the highlight moves to the next one; Backspace takes the last one back.
  // Space does nothing else while this list is showing: buttons and checkboxes in the modal don't react to it, so a
  // stray press can't toggle them. Only typing in a text field (filter, notes, ...) is left alone; the count boxes
  // don't count as typing, so Space works from them.
  useEffect(() => {
    if (!canVerify) return;
    const inScope = (t) => {
      const scope = rootRef.current?.closest(".card") || rootRef.current;
      return t === document.body || !!scope?.contains(t);
    };
    const isTextField = (t) =>
      (t.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "reset"].includes(t.type)) ||
      t.tagName === "TEXTAREA" ||
      t.tagName === "SELECT" ||
      t.isContentEditable;
    const isSpace = (e) => e.key === " " && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !keyRef.current.zoomOpen;
    let swallowKeyUp = false;
    const onKey = (e) => {
      const backspace = e.key === "Backspace" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !keyRef.current.zoomOpen;
      if (!isSpace(e) && !backspace) return;
      const t = e.target;
      if (!inScope(t)) return;
      const typing = isTextField(t) && !(e.key === " " && t.closest?.("[data-parts-counter]"));
      if (typing) return;
      if (e.key === " ") {
        const key = keyRef.current.currentKey;
        e.preventDefault(); // even with nothing left to check, Space must not press a focused button
        if (!key) return;
        historyRef.current.push(key);
        setVerifiedRef.current?.((v) => ({ ...v, [key]: true }));
      } else {
        const key = historyRef.current.pop();
        if (!key) return;
        e.preventDefault();
        setVerifiedRef.current?.((v) => ({ ...v, [key]: false }));
      }
      swallowKeyUp = e.key === " ";
      if (t !== document.body && !isTextField(t)) t.blur(); // browsers press a focused button/checkbox on key-up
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
  }, [canVerify]);

  useEffect(() => {
    if (!scrollNextRef.current) return;
    scrollNextRef.current = false;
    rootRef.current?.querySelector("[data-current-row]")?.scrollIntoView({ block: "nearest" });
  }, [currentKey]);

  if (!setId) return <p className="text-xs text-slate-500">Enter a set number to see its parts.</p>;

  if (state.loading) {
    return <p className="text-xs text-slate-400 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading parts list for {setId}…</p>;
  }

  if (state.needsKey) return <RebrickableKeyForm message={state.error} onSaved={() => setReloadTick((t) => t + 1)} />;

  if (state.error) {
    return (
      <div className="text-xs text-red-300 flex items-center gap-3 flex-wrap">
        <span>{state.error}</span>
        <button onClick={() => setReloadTick((t) => t + 1)} className="underline">Retry</button>
      </div>
    );
  }

  if (!state.inventory) return null;

  const renderRow = (item) => {
    const key = inventoryRowKey(item);
    const isTracked = tracked.has(itemKey(item));
    const child = !!item.fig;
    const fig = item.type === "M";
    const summary = fig && openFigs[item.item_no] !== "open" ? figSummary(item) : "";
    return (
      <tr
        key={key}
        data-current-row={canVerify && key === currentKey ? "" : undefined}
        onClick={canVerify ? () => toggleVerified(item) : undefined}
        className={`border-t border-white/5 ${isTracked ? "opacity-50" : ""} ${child ? "bg-black/10" : ""} ${
          canVerify ? `cursor-pointer select-none hover:bg-white/5 ${verified?.[key] ? "bg-green-500/10" : ""}` : ""
        } ${canVerify && key === currentKey ? "outline outline-2 -outline-offset-2 outline-lego-blue/70" : ""}`}
      >
        {canVerify && (
          <td className="py-1.5 pr-1 w-6 text-center" title={verified?.[key] ? "Checked: tap the row to undo" : "Tap the row to mark as checked"}>
            <span className={`text-base font-black ${verified?.[key] ? "text-green-400" : "text-white/15"}`}>✓</span>
          </td>
        )}
        <td className={`py-1.5 pr-2 w-32 ${child ? "pl-6" : ""}`} data-parts-counter onClick={(e) => e.stopPropagation()}>
          <IntField
            min={0}
            max={item.qty}
            disabled={!selectable(item)}
            value={selected[key] ?? (haveMode ? item.qty : 0)}
            onChange={(n) => setNeeded(item, n)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            inputClassName={
              haveMode
                ? (selected[key] ?? item.qty) >= item.qty
                  ? "ring-1 ring-green-500 text-green-300"
                  : "ring-1 ring-red-500 text-red-300"
                : key in selected ? "ring-1 ring-green-500 text-green-300" : "text-slate-400"
            }
            title={haveMode ? "How many you actually have" : "How many you're missing"}
          />
        </td>
        <td className="py-1.5 pr-2">
          <div className="flex items-center gap-2">
            {fig && <span onClick={(e) => e.stopPropagation()}><FigToggle open={openFigs[item.item_no] === "open" || openFigs[item.item_no] === "loading"} onClick={() => toggleFig(item)} /></span>}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setZoom(item);
              }}
              title="Click to enlarge"
              className="shrink-0 cursor-zoom-in rounded-lg hover:ring-2 hover:ring-lego-blue transition"
            >
              <Thumb src={item.img || itemImageUrl(item)} className={child ? "w-11 h-11" : "w-14 h-14"} />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-white truncate max-w-[260px]">{item.name || item.item_no}</p>
              <p className="text-[11px] text-slate-400">
                <span className="font-mono">{item.item_no}</span>
                {item.type === "P" ? ` · ${item.colorUnmapped ? "color not on BrickLink" : colorName(item.color_id) || item.color_name}` : " · Minifig"}
                {item.spare ? " · spare" : ""}
                {summary && <span className="text-green-300"> · {summary}</span>}
              </p>
            </div>
          </div>
        </td>
        <td className="py-1.5 pr-2 text-xs text-slate-400 whitespace-nowrap">{child ? "in figure" : "in set"} ×{item.qty}</td>
        <td className="py-1.5 pr-2 whitespace-nowrap">
          {isTracked ? (
            <span className="text-[10px] text-slate-400">already in missing parts</span>
          ) : (
            <WantedBadge wanted={wantedLookup(wantedIndex, item, setId)} />
          )}
          {haveMode && !isTracked && selectable(item) && (selected[key] ?? item.qty) < item.qty && (
            <div>
              <ShortStock item={item} short={item.qty - (selected[key] ?? item.qty)} loose={loose} onTake={onTakeLoose} />
            </div>
          )}
          {haveMode && taken?.[key] && (
            <div className="text-[11px] font-bold text-green-300 leading-tight">
              Used {taken[key].reduce((n, l) => n + l.qty, 0)} from loose parts ·{" "}
              <button type="button" onClick={(e) => { e.stopPropagation(); onUndoTake(item); }} className="underline hover:text-green-100">Undo</button>
            </div>
          )}
        </td>
      </tr>
    );
  };

  const countable = state.inventory.items.filter((i) => !i.fig && !i.spare);
  const verifiedCount = canVerify ? countable.filter((i) => verified?.[inventoryRowKey(i)]).length : 0;

  return (
    <div ref={rootRef} className="flex flex-col gap-2">
      {zoom && <ZoomedImage item={zoom} onClose={() => setZoom(null)} />}
      {!!state.inventory.minifigNotes?.length && (
        <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2 flex items-start justify-between gap-3">
          <span>Minifigures are missing from this list: {state.inventory.minifigNotes.join("; ")}.</span>
          <button type="button" onClick={() => setReloadTick((t) => t + 1)} className="shrink-0 font-bold underline">Retry</button>
        </div>
      )}
      {canVerify && (
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <span className={`font-bold ${verifiedCount === countable.length && countable.length ? "text-green-300" : "text-slate-300"}`}>
            Checked {verifiedCount} / {countable.length}
          </span>
          <div className="flex-1 min-w-[80px] h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-green-500 transition-all" style={{ width: `${countable.length ? (verifiedCount / countable.length) * 100 : 0}%` }} />
          </div>
          <label className={`flex items-center gap-1.5 text-slate-300 ${onlyMissing ? "opacity-40" : ""}`} title={onlyMissing ? "Only missing shows every missing part, checked or not" : undefined}>
            <input type="checkbox" checked={hideVerified} disabled={onlyMissing} onChange={(e) => setHideVerified(e.target.checked)} /> Hide checked
          </label>
          <label className="flex items-center gap-1.5 text-slate-300">
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Only missing
          </label>
          <button
            type="button"
            onClick={() => setVerified((v) => ({ ...v, ...Object.fromEntries(rows.filter((i) => !i.spare).map((i) => [inventoryRowKey(i), true])) }))}
            className="text-slate-300 hover:text-white underline"
          >
            Check all shown
          </button>
          <span className="basis-full text-[11px] text-slate-500">Press Space to check the outlined row and move to the next. Backspace undoes the last one.</span>
        </div>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <input
          className={`${inputCls} flex-1 min-w-[160px]`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          placeholder="Filter by name, part # or color…"
        />
        <label className="flex items-center gap-1.5 text-xs text-slate-300">
          <input type="checkbox" checked={showSpares} onChange={(e) => setShowSpares(e.target.checked)} /> Spares
        </label>
        {haveMode ? (
          <button type="button" onClick={() => { setSelected(allPresent(state.inventory.items)); setVerified?.({}); }} className="text-xs text-slate-300 hover:text-white underline">
            Reset all to full
          </button>
        ) : (
          <>
            <button
              onClick={() => setSelected(Object.fromEntries(rows.filter(selectable).map((i) => [inventoryRowKey(i), i.qty])))}
              className="text-xs text-slate-300 hover:text-white underline"
            >
              Need all shown
            </button>
            <button onClick={() => setSelected({})} className="text-xs text-slate-300 hover:text-white underline">Clear</button>
          </>
        )}
      </div>

      <div className="max-h-[38vh] overflow-y-auto overflow-x-auto">
        <table className="w-full text-sm min-w-[480px]">
          <tbody>
            {rows.map((item) => {
              const fig = item.type === "M";
              const figOpen = openFigs[item.item_no];
              return (
                <Fragment key={inventoryRowKey(item)}>
                  {renderRow(item)}
                  {fig && figOpen === "loading" && (
                    <tr className="bg-black/10"><td colSpan={5} className="py-1.5 pl-10 text-xs text-slate-400"><span className="flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading parts…</span></td></tr>
                  )}
                  {fig && figOpen && figOpen !== "loading" && figOpen !== "open" && (
                    <tr className="bg-black/10"><td colSpan={5} className="py-1.5 pl-10 text-xs text-red-300">{figOpen}</td></tr>
                  )}
                  {fig && figOpen === "open" && partsShown(item).map(renderRow)}
                </Fragment>
              );
            })}
            {rows.length === 0 && (
              <tr><td className="py-6 text-center text-xs text-slate-500">No parts match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
