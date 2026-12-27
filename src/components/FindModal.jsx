import { useMemo, useState } from "react";
import { X, Search, RefreshCw, Loader2 } from "lucide-react";
import { useStoreInventory } from "../lib/storeInventory.jsx";
import { LocationTag } from "./LocationTag.jsx";
import { drawersForPart } from "../lib/drawers.js";
import { colorName } from "../lib/usedParts.js";
import { imageUrl } from "../lib/orders.js";
import { LinkChips, catalogUrl, rebrickableSetUrl, storeLotLinks } from "../lib/links.jsx";

const KIND = { P: "PART", M: "MINIFIG", S: "SET" };
const MAX_ROWS = 40;

/** Type a part, minifig or set number: where it's kept and how many your BrickLink store holds. */
export function FindModal({ onClose, themes }) {
  const [query, setQuery] = useState("");
  const store = useStoreInventory();
  const q = query.trim().toLowerCase().replace(/^#/, "");

  const rows = useMemo(() => {
    if (!q || !store.inventory) return [];
    return Object.entries(store.inventory.items || {})
      .map(([key, v]) => {
        const [t, no, color] = key.split("|");
        return { key, type: KIND[t], t, item_no: no, color_id: Number(color) || 0, ...v };
      })
      .filter((r) => r.type && r.item_no.toLowerCase().split("-")[0] === q.split("-")[0] && (!q.includes("-") || r.item_no.toLowerCase() === q))
      .sort((a, b) => b.U + b.N - (a.U + a.N));
  }, [q, store.inventory]);

  const drawers = useMemo(() => (q && /^[a-z0-9]+$/i.test(q) ? drawersForPart(q) : []), [q]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-2xl max-h-full flex flex-col animate-fade-in">
        <div className="flex items-center justify-between p-4 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Find</h2>
            <p className="text-xs text-slate-400 mt-0.5">Type a part, minifigure or set number: where is it, and how many do I have?</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={store.refresh} disabled={store.loading} aria-label="Refresh store stock" title="Refresh store stock" className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5 disabled:opacity-50">
              {store.loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            </button>
            <button onClick={onClose} aria-label="Close" className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="p-4 flex flex-col gap-3 overflow-y-auto">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              placeholder="e.g. 3005, sh0742, 75300"
              className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600"
            />
          </div>
          {store.error && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{store.error}</p>}
          {q && !store.loading && !rows.length && !drawers.length && <p className="text-sm text-slate-400 text-center py-4">Nothing in your store with that number.</p>}

          {rows.slice(0, MAX_ROWS).map((r) => (
            <div key={r.key} className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl p-2.5">
              <img src={imageUrl(r)} alt="" referrerPolicy="no-referrer" className="w-12 h-12 object-contain bg-black/20 rounded-lg shrink-0" onError={(e) => (e.target.style.visibility = "hidden")} />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-white font-bold">
                  {r.item_no}
                  {r.type === "PART" ? ` · ${colorName(r.color_id) || "no color"}` : ""}
                </p>
                <p className="text-xs text-sky-300 font-bold">{[r.U && `${r.U} used`, r.N && `${r.N} new`].filter(Boolean).join(", ") || "0 in stock"}</p>
                <LocationTag
                  item={{ type: r.type, item_no: r.item_no, color_id: r.color_id, color_name: colorName(r.color_id), condition: r.U ? "U" : "N", remarks: r.remarks }}
                  themes={themes}
                  className="block"
                />
                <LinkChips
                  className="mt-1.5"
                  links={[...storeLotLinks(r), { label: "Catalog", href: catalogUrl(r) }, { label: "Rebrickable", href: r.type === "SET" ? rebrickableSetUrl(r.item_no) : null }]}
                />
              </div>
            </div>
          ))}
          {rows.length > MAX_ROWS && <p className="text-xs text-slate-500">Showing the first {MAX_ROWS} of {rows.length}.</p>}

          {drawers.length > 0 && (
            <div className="bg-white/5 border border-white/10 rounded-xl p-3">
              <p className="text-xs font-bold text-slate-300 mb-1">Where this part goes (by color)</p>
              <ul className="text-[11px] text-amber-300 space-y-0.5">
                {drawers.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
