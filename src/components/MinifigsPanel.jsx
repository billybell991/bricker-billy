import { useMemo } from "react";
import { ExternalLink } from "lucide-react";
import { colorName, itemCatalogUrl, itemImageUrl, setCatalogUrl, setThumbUrl } from "../lib/usedParts.js";
import { Thumb } from "./usedPartsShared.jsx";

/** Minifigures that are missing a part, from the Used Parts list (any entry whose number isn't a set number). */
export function MinifigsPanel({ figs, onOpenWanted }) {
  const rows = useMemo(
    () =>
      figs
        .map((f) => ({ ...f, missing: f.parts.filter((p) => p.status !== "received") }))
        .filter((f) => f.missing.length > 0)
        .sort((a, b) => (b.value || 0) - (a.value || 0)),
    [figs]
  );
  const worth = rows.reduce((n, f) => n + (f.value || 0), 0);

  if (rows.length === 0) {
    return (
      <div className="text-center py-16 text-slate-500">
        <div className="text-5xl mb-3">🧍</div>
        <p className="font-semibold">No minifigures waiting on a part.</p>
      </div>
    );
  }

  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div>
          <h3 className="text-sm font-black text-white uppercase tracking-wider">To complete</h3>
          <p className="text-xs text-slate-400">
            {rows.length} minifigure{rows.length === 1 ? "" : "s"} missing a part
            {worth > 0 && <> · worth <span className="text-emerald-300 font-bold">${worth}</span> once complete</>}
          </p>
        </div>
        <button
          onClick={onOpenWanted}
          className="text-xs font-bold text-sky-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 px-3 py-2 rounded-xl transition-colors"
        >
          Order the parts →
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {rows.map((f) => (
          <div key={f.id} className="flex items-start gap-3 bg-white/5 border border-white/10 rounded-xl p-3">
            <Thumb src={setThumbUrl(f.set_id)} className="w-14 h-14" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-white truncate">{f.name || f.set_id}</span>
                <a
                  href={setCatalogUrl(f.set_id)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-sky-300 hover:underline font-mono inline-flex items-center gap-1"
                >
                  {f.set_id}
                  <ExternalLink size={10} />
                </a>
                {f.value > 0 && (
                  <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/10 rounded-full px-2 py-0.5">${f.value} complete</span>
                )}
              </div>
              <ul className="mt-1.5 flex flex-col gap-1">
                {f.missing.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 text-xs text-slate-300">
                    <Thumb src={itemImageUrl(p)} className="w-7 h-7" />
                    <a href={itemCatalogUrl(p)} target="_blank" rel="noreferrer" className="font-mono text-sky-300 hover:underline">
                      {p.item_no}
                    </a>
                    <span className="text-slate-400">
                      {[colorName(p.color_id), p.qty > 1 ? `×${p.qty}` : "", p.note].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
              {f.notes && <p className="text-[11px] text-slate-500 mt-1.5">{f.notes}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
