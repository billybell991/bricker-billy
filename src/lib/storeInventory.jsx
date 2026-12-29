// How many of a part you already have listed in your BrickLink store (any status, including stockrooms).

import { useCallback, useEffect, useState } from "react";
import { LocationTag } from "../components/LocationTag.jsx";
import { colorName } from "./usedParts.js";
import { locate } from "./locations.js";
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

const moldBase = (no) => String(no).trim().toLowerCase().replace(/^(.*\d)[a-z]$/, "$1");

/** Same part and color listed under a neighbouring mold letter (4589 vs 4589b). Returns [{ item_no, N, U }]. */
export function moldSiblings(items, { type, item_no, color_id }) {
  if (type !== "P" || !item_no) return [];
  const self = String(item_no).trim().toLowerCase();
  const base = moldBase(self);
  const color = Number(color_id) || 0;
  const found = [];
  for (const [key, entry] of Object.entries(items || {})) {
    const [t, no, c] = key.split("|");
    if (t !== "P" || Number(c) !== color || no.toLowerCase() === self || moldBase(no) !== base) continue;
    if (entry.N || entry.U) found.push({ item_no: no, N: entry.N || 0, U: entry.U || 0 });
  }
  return found;
}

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

/** Bin tag from a lot of the same part in another color, for colors you don't stock yet (bins are by part, not color). */
function otherColorRemark(items, { type, item_no }) {
  if (type !== "P") return "";
  const no = String(item_no).trim().toLowerCase();
  for (const [key, entry] of Object.entries(items || {})) {
    const [t, n] = key.split("|");
    if (t !== "P" || n.toLowerCase() !== no || !entry.remarks) continue;
    const zone = locate({ type: "PART", item_no, remarks: entry.remarks }).zone;
    if (zone === "craft" || zone === "cabinets") return entry.remarks;
  }
  return "";
}

/** "In your store: 3 used, 1 new" / "Not in your store", for one row. */
export function StoreCount({ item, store, className = "" }) {
  if (!item.item_no?.trim() || (item.type === "P" && !item.color_id)) return null;
  if (store.loading && !store.inventory) return <span className={`text-[11px] text-slate-500 ${className}`}>Checking your store…</span>;
  if (!store.inventory) return null;
  const have = store.inventory.items?.[stockKey(item)];
  const where = <LocationTag item={{ ...item, remarks: have ? have.remarks : otherColorRemark(store.inventory.items, item), color_name: item.color_name || colorName(item.color_id) }} className="block" />;
  if (!have) {
    const alt = moldSiblings(store.inventory.items, item);
    if (alt.length) {
      const text = alt.map((a) => `${a.item_no}: ${[a.U && `${a.U} used`, a.N && `${a.N} new`].filter(Boolean).join(", ")}`).join("; ");
      return <><span className={`text-[11px] font-bold text-amber-300 ${className}`} title="Your store lists this part under a different mold letter, which is usually the same piece">Not as {item.item_no}, but listed as {text}</span>{where}</>;
    }
    return <><span className={`text-[11px] text-slate-500 ${className}`}>Not in your store</span>{where}</>;
  }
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
