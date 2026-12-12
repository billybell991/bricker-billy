import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { colorName, itemImageUrl, itemCatalogUrl } from "../lib/usedParts.js";
import { fetchMinifigParts } from "../lib/minifigParts.js";
import { Thumb } from "./usedPartsShared.jsx";

/** Loads one minifigure's parts: { status: "loading" | "ready" | "empty" | "error", parts, error, retry }. */
export function useMinifigParts(itemNo) {
  const [state, setState] = useState({ status: "loading", parts: [], error: "" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ status: "loading", parts: [], error: "" });
    fetchMinifigParts(itemNo)
      .then((parts) => live && setState({ status: parts.length ? "ready" : "empty", parts, error: "" }))
      .catch((e) => live && setState({ status: "error", parts: [], error: e.message }));
    return () => {
      live = false;
    };
  }, [itemNo, tick]);
  return { ...state, retry: () => setTick((t) => t + 1) };
}

/** Chevron that shows or hides a minifigure's parts. */
export function FigToggle({ open, onClick, className = "" }) {
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      title={open ? "Hide this figure's parts" : "Show this figure's parts"}
      className={`shrink-0 text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 rounded p-0.5 ${className}`}
    >
      <Icon size={14} />
    </button>
  );
}

/** The one-line summary of a part in a breakdown: picture, number, name, color and quantity. */
export function FigPartLine({ part, qty }) {
  const item = { type: "P", item_no: part.item_no, color_id: part.color_id };
  return (
    <div className="flex items-center gap-2 min-w-0">
      <Thumb src={itemImageUrl(item)} className="w-7 h-7" />
      <div className="min-w-0">
        <p className="text-xs text-slate-200 truncate max-w-[260px]">{part.name || part.item_no}</p>
        <p className="text-[11px] text-slate-400">
          <a href={itemCatalogUrl(item)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono">{part.item_no}</a>
          {` · ${colorName(part.color_id) || "—"} · ×${qty ?? part.qty}`}
        </p>
      </div>
    </div>
  );
}

/** Div version of the breakdown for list items that aren't table rows. Fetches on mount, so render it only while expanded. */
export function FigPartsList({ itemNo, count = 1 }) {
  const { status, parts, error, retry } = useMinifigParts(itemNo);
  const wrap = "rounded-lg bg-black/20 px-2.5 py-1.5 flex flex-col gap-1";
  if (status === "loading") return <p className={`${wrap} text-xs text-slate-400 flex-row items-center gap-2`}><Loader2 size={12} className="animate-spin" /> Loading parts…</p>;
  if (status === "error") return <p className={`${wrap} text-xs text-red-300`}>{error} <button type="button" onClick={retry} className="underline">Retry</button></p>;
  if (status === "empty") return <p className={`${wrap} text-xs text-slate-400`}>BrickLink has no parts breakdown for this figure.</p>;
  return (
    <div className={wrap}>
      {parts.map((p) => <FigPartLine key={`${p.item_no}|${p.color_id}`} part={p} qty={p.qty * count} />)}
    </div>
  );
}

const noteRow = (colSpan, children) => (
  <tr className="bg-black/10">
    <td colSpan={colSpan} className="py-1.5 pl-8 pr-2 text-xs text-slate-400">{children}</td>
  </tr>
);

/**
 * Table rows listing a minifigure's parts (for `count` copies), to drop into a <tbody> under the figure's own row.
 * Fetches on mount, so render it only while expanded. renderRow(part, qty) replaces the plain read-only line.
 */
export function FigPartsRows({ itemNo, count = 1, colSpan, renderRow, footer }) {
  const { status, parts, error, retry } = useMinifigParts(itemNo);
  if (status === "loading") {
    return noteRow(colSpan, <span className="flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading parts…</span>);
  }
  if (status === "error") {
    return noteRow(colSpan, <span className="text-red-300">{error} <button type="button" onClick={retry} className="underline">Retry</button></span>);
  }
  if (status === "empty") return noteRow(colSpan, "BrickLink has no parts breakdown for this figure.");
  return (
    <>
      {parts.map((p) =>
        renderRow ? (
          renderRow(p, p.qty * count)
        ) : (
          <tr key={`${p.item_no}|${p.color_id}`} className="bg-black/10">
            <td colSpan={colSpan} className="py-1 pl-8 pr-2"><FigPartLine part={p} qty={p.qty * count} /></td>
          </tr>
        )
      )}
      {footer?.(parts)}
    </>
  );
}
