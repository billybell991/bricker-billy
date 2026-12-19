// What goes on a set's bag label, worked out from the dashboard's own data. Nothing is guessed: a fact that isn't known
// (pieces not looked up yet, no parts list for the set) is left off the label instead of filled in.

import { describeLocation, locate, zoneName } from "./locations.js";
import { bareSetNo } from "./usedParts.js";

/** The Used Parts entry for a set, if its parts list has been started. */
export const usedEntryFor = (usedSets, set) => {
  const bare = bareSetNo(set.set_id || set.set_number);
  return (usedSets || []).find((u) => bareSetNo(u.set_id) === bare) || null;
};

/** "Missing 3 parts", "Complete", or null when there is no parts list to say either way. */
export function completeness(entry) {
  if (!entry || !entry.parts?.length) return null;
  const missing = entry.parts.filter((p) => p.status !== "received").reduce((n, p) => n + (Number(p.qty) || 1), 0);
  if (missing === 0) return "Complete";
  return `Missing ${missing} ${missing === 1 ? "part" : "parts"}`;
}

const positive = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : null);

/**
 * set: { set_id, set_number, name, theme, condition } (a dashboard set, or just the number typed in). entry: its Used Parts
 * entry or null. info: { name, theme, year, pieces, minifigs } looked up online or {}.
 * edit: hand-typed overrides { name, theme, year, pieces, minifigs, note } (empty string = not overridden).
 */
export function buildSetLabel({ set, entry = null, info = {}, edit = {} }) {
  const number = String(set.set_number || set.set_id || "").replace(/-\d+$/, "");
  const typed = (v) => (v === undefined || v === null || String(v).trim() === "" ? null : positive(v));
  const text = (v) => String(v ?? "").trim();
  const loc = locate(
    { type: "SET", item_no: set.set_id || set.set_number, condition: set.condition === "used" ? "U" : "N" },
    { themes: { [number]: set.theme } }
  );
  // Sets added by number alone are saved as "Set 41776" until a real name is known.
  const placeholderName = !set.name || /^Set\s+\S+$/i.test(set.name);
  return {
    number,
    name: text(edit.name) || (placeholderName ? info.name || set.name || "" : set.name),
    theme: text(edit.theme) || set.theme || info.theme || "",
    year: typed(edit.year) ?? positive(info.year),
    pieces: typed(edit.pieces) ?? positive(info.pieces),
    minifigs: typed(edit.minifigs) ?? positive(info.minifigs),
    used: set.condition === "used",
    box: !!entry?.box,
    instructions: !!entry?.instructions,
    status: completeness(entry),
    location: loc.source === "unmapped" && !loc.spot ? "" : describeLocation(loc),
    zone: zoneName(loc.zone),
    note: text(edit.note),
  };
}
