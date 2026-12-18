// How many of a part you already have listed in your BrickLink store (any status, including stockrooms).

import { useCallback, useEffect, useState } from "react";
import { LocationTag } from "../components/LocationTag.jsx";
import { colorName } from "./usedParts.js";
import { inventoryLotUrl } from "./blListing.js";

let shared = null; // one request per page load, shared by every screen

// A dropped connection (common on phones) rejects fetch with a bare TypeError; try once more before giving up.
async function fetchInventory(url) {
  try {
    return await fetch(url, { cache: "no-store" });
  } catch {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      return await fetch(url, { cache: "no-store" });
    } catch {
      throw new Error("Couldn't reach the server to check your store. Check your connection, then tap Recheck store.");
    }
  }
}

function load(fresh) {
  if (fresh || !shared) {
    shared = fetchInventory(`/api/bl-inventory${fresh ? "?fresh=1" : ""}`).then(async (resp) => {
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
  const where = <LocationTag item={{ ...item, remarks: have?.remarks, color_name: item.color_name || colorName(item.color_id) }} className="block" />;
  if (!have) return <><span className={`text-[11px] text-slate-500 ${className}`}>Not in your store</span>{where}</>;
  const links = [["U", "used"], ["N", "new"]].filter(([c]) => have[c]);
  const lotLink = (cond, label, children) =>
    have.lot?.[cond] ? (
      // stopPropagation: inside a clickable row, opening the lot must not also check the row
      <a href={inventoryLotUrl(have.lot[cond])} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="underline decoration-dotted hover:text-sky-100" title={`Open this lot in your BrickLink store (${label})`}>
        {children}
      </a>
    ) : (
      children
    );
  return (
    <>
    <span className={`text-[11px] font-bold text-sky-300 ${className}`} title={`${have.lots} lot${have.lots === 1 ? "" : "s"} in your BrickLink store, this color`}>
      {links.length === 1
        ? lotLink(links[0][0], links[0][1], `In your store: ${have[links[0][0]]} ${links[0][1]}`)
        : links.length
        ? (
          <>
            In your store:{" "}
            {links.map(([c, label], i) => (
              <span key={c}>
                {i > 0 && ", "}
                {lotLink(c, label, `${have[c]} ${label}`)}
              </span>
            ))}
          </>
        )
        : "In your store: 0"}
    </span>
    {where}
    </>
  );
}
