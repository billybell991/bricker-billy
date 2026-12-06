import { useState, useMemo, useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";
import { colorName, itemKey, itemImageUrl, wantedLookup } from "../lib/usedParts.js";
import { fetchSetInventory } from "../lib/rebrickable.js";
import { inputCls, Thumb, WantedBadge, RebrickableKeyForm } from "./usedPartsShared.jsx";

export const inventoryRowKey = (item) => `${itemKey(item)}|${item.spare}`;

const NO_TRACKED = new Set();

// Loads a set's full parts list (Rebrickable → BrickLink IDs) and lets the user tick the missing ones.
// Selection is owned by the parent as { rowKey: qty } so it can decide what "add" means.
export function PartsPicker({ setId, wantedIndex, tracked = NO_TRACKED, selected, setSelected, onInventory }) {
  const [state, setState] = useState({ loading: false, error: "", needsKey: false, inventory: null });
  const [filter, setFilter] = useState("");
  const [showSpares, setShowSpares] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const requestRef = useRef(0);
  const onInventoryRef = useRef(onInventory);
  const setSelectedRef = useRef(setSelected);
  onInventoryRef.current = onInventory;
  setSelectedRef.current = setSelected;

  useEffect(() => {
    const request = ++requestRef.current;
    setSelectedRef.current({});
    if (!setId) {
      setState({ loading: false, error: "", needsKey: false, inventory: null });
      return;
    }
    setState({ loading: true, error: "", needsKey: false, inventory: null });
    fetchSetInventory(setId)
      .then((inventory) => {
        if (request !== requestRef.current) return;
        setState({ loading: false, error: "", needsKey: false, inventory });
        onInventoryRef.current?.(inventory);
      })
      .catch((e) => {
        if (request !== requestRef.current) return;
        setState({ loading: false, error: e.message || "Could not load the parts list.", needsKey: !!e.needsKey, inventory: null });
      });
  }, [setId, reloadTick]);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (state.inventory?.items || []).filter(
      (i) =>
        (showSpares || !i.spare) &&
        (!q || [i.item_no, i.name, i.color_name].some((v) => String(v).toLowerCase().includes(q)))
    );
  }, [state.inventory, filter, showSpares]);

  const selectable = (item) => !item.colorUnmapped && !tracked.has(itemKey(item));

  const setNeeded = (item, value) => {
    const key = inventoryRowKey(item);
    const qty = Math.min(item.qty, Math.max(0, parseInt(value, 10) || 0));
    setSelected((s) => {
      const { [key]: _removed, ...rest } = s;
      return qty > 0 ? { ...rest, [key]: qty } : rest;
    });
  };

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

  return (
    <div className="flex flex-col gap-2">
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
        <button
          onClick={() => setSelected(Object.fromEntries(rows.filter(selectable).map((i) => [inventoryRowKey(i), i.qty])))}
          className="text-xs text-slate-300 hover:text-white underline"
        >
          Need all shown
        </button>
        <button onClick={() => setSelected({})} className="text-xs text-slate-300 hover:text-white underline">Clear</button>
      </div>

      <div className="max-h-[38vh] overflow-y-auto overflow-x-auto">
        <table className="w-full text-sm min-w-[480px]">
          <tbody>
            {rows.map((item) => {
              const key = inventoryRowKey(item);
              const isTracked = tracked.has(itemKey(item));
              return (
                <tr key={key} className={`border-t border-white/5 ${isTracked ? "opacity-50" : ""}`}>
                  <td className="py-1.5 pr-2 w-20">
                    <input
                      type="number"
                      min="0"
                      max={item.qty}
                      disabled={!selectable(item)}
                      value={selected[key] ?? 0}
                      onChange={(e) => setNeeded(item, e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                      className={`${inputCls} w-16 text-center ${key in selected ? "ring-1 ring-green-500 text-green-300 font-bold" : "text-slate-400"}`}
                      title="How many you're missing"
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <div className="flex items-center gap-2">
                      <Thumb src={item.img || itemImageUrl(item)} className="w-9 h-9" />
                      <div className="min-w-0">
                        <p className="text-xs text-white truncate max-w-[260px]">{item.name || item.item_no}</p>
                        <p className="text-[11px] text-slate-400">
                          <span className="font-mono">{item.item_no}</span>
                          {item.type === "P" ? ` · ${item.colorUnmapped ? "color not on BrickLink" : colorName(item.color_id) || item.color_name}` : " · Minifig"}
                          {item.spare ? " · spare" : ""}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-1.5 pr-2 text-xs text-slate-400 whitespace-nowrap">in set ×{item.qty}</td>
                  <td className="py-1.5 pr-2 whitespace-nowrap">
                    {isTracked ? (
                      <span className="text-[10px] text-slate-400">already in missing parts</span>
                    ) : (
                      <WantedBadge wanted={wantedLookup(wantedIndex, item, setId)} />
                    )}
                  </td>
                </tr>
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
