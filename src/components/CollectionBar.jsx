import { Pencil, Plus, Trash2 } from "lucide-react";
import { UNSORTED, collectionLabel } from "../lib/looseParts.js";

export const ALL = "__all__";

/**
 * The collections as big tappable chips. On the Stock tab "All" is one of them; on the Identify tab it is the "Adding to" choice.
 * `names` are every collection (with or without lots); `summary` has the lot counts.
 */
export function CollectionBar({ mode, names, summary, value, onChange, onNew, onRename, onDelete, totalLots, trailing }) {
  const count = (name) => summary.find((s) => s.name.toLowerCase() === name.toLowerCase())?.lots ?? 0;
  const chip = (active) =>
    `shrink-0 min-h-[44px] px-3.5 rounded-full border-2 text-sm font-bold transition-colors ${
      active ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-300 hover:text-white"
    }`;
  const canRename = value !== ALL && names.length > 0;
  return (
    <div className="flex flex-col gap-1">
      {mode === "identify" && <p className="text-xs text-slate-400">New pieces go into:</p>}
      <div className="flex items-center gap-2 flex-wrap">
        {mode === "stock" && (
          <button type="button" onClick={() => onChange(ALL)} className={chip(value === ALL)}>
            All ({totalLots})
          </button>
        )}
        {names.map((name) => (
          <button key={name || "unsorted"} type="button" onClick={() => onChange(name)} className={chip(value === name)}>
            {collectionLabel(name)} ({count(name)})
          </button>
        ))}
        <button type="button" onClick={onNew} className={`${chip(false)} flex items-center gap-1 border-dashed`}>
          <Plus size={16} /> New
        </button>
        {canRename && (
          <button type="button" onClick={() => onRename(value)} className="shrink-0 min-h-[44px] px-3 rounded-full text-slate-400 hover:text-white flex items-center gap-1 text-sm" aria-label={`Rename ${collectionLabel(value)}`}>
            <Pencil size={15} /> Rename
          </button>
        )}
        {canRename && onDelete && value !== "" && (
          <button type="button" onClick={() => onDelete(value)} className="shrink-0 min-h-[44px] px-3 rounded-full text-slate-400 hover:text-red-300 flex items-center gap-1 text-sm" aria-label={`Delete ${collectionLabel(value)}`}>
            <Trash2 size={15} /> Delete
          </button>
        )}
        {trailing && <div className="sm:ml-auto shrink-0">{trailing}</div>}
      </div>
      {mode === "identify" && value === "" && names.length > 1 && <p className="text-[11px] text-amber-300">{UNSORTED} has no name yet. Pick a collection or tap New.</p>}
    </div>
  );
}
