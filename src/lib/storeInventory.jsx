// How many of a part you already have listed in your BrickLink store (any status, including stockrooms).

import { useCallback, useEffect, useState } from "react";

let shared = null; // one request per page load, shared by every screen

function load(fresh) {
  if (fresh || !shared) {
    shared = fetch(`/api/bl-inventory${fresh ? "?fresh=1" : ""}`, { cache: "no-store" }).then(async (resp) => {
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(body.error || `Store lookup failed (${resp.status}).`);
      return body;
    });
    shared.catch(() => {
      shared = null;
    });
  }
  return shared;
}

/** Same item and color, either condition. Must match stockKey() in functions/_lib/bricklink.js. */
export const stockKey = ({ type, item_no, color_id }) => `${type}|${String(item_no).trim()}|${type === "P" ? Number(color_id) || 0 : 0}`;

/** { inventory: { items } | null, error, loading, refresh } */
export function useStoreInventory() {
  const [state, setState] = useState({ inventory: null, error: "", loading: true });
  const run = useCallback((fresh) => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    load(fresh)
      .then((inventory) => setState({ inventory, error: "", loading: false }))
      .catch((e) => setState({ inventory: null, error: e.message, loading: false }));
  }, []);
  useEffect(() => run(false), [run]);
  return { ...state, refresh: () => run(true) };
}

/** "In your store: 3 used, 1 new" / "Not in your store", for one row. */
export function StoreCount({ item, store, className = "" }) {
  if (!item.item_no?.trim() || (item.type === "P" && !item.color_id)) return null;
  if (store.loading && !store.inventory) return <span className={`text-[11px] text-slate-500 ${className}`}>Checking your store…</span>;
  if (!store.inventory) return null;
  const have = store.inventory.items?.[stockKey(item)];
  if (!have) return <span className={`text-[11px] text-slate-500 ${className}`}>Not in your store</span>;
  const parts = [have.U && `${have.U} used`, have.N && `${have.N} new`].filter(Boolean).join(", ");
  return (
    <span className={`text-[11px] font-bold text-sky-300 ${className}`} title={`${have.lots} lot${have.lots === 1 ? "" : "s"} in your BrickLink store, this color`}>
      In your store: {parts || "0"}
    </span>
  );
}
