// Where an item is kept in the lego room. The type of item decides the zone; your BrickLink lot remarks (the bin tags)
// decide the spot and always win over a rule. Nothing here guesses: an item with no tag and no rule says so.
//
// locate(item, ctx) → { zone, spot, source: "remark" | "rule" | "unmapped", note? }
//   item: { type: "PART" | "MINIFIG" | "SET", item_no, name?, condition ("N" | "U"), completeness, remarks }
//   (name is BrickLink's, used to place minifig parts that have no tag)
//   ctx:  { themes: { "<set number without -1>": "<theme>" } }  (the sheet's theme, used for sealed sets)

import { CABINET_TL, drawerFor } from "./drawers.js";
import { colorName } from "./usedParts.js";

/** Zones in the order you'd walk the room, starting at the desk and working right. */
export const ZONES = [
  { id: "minifigs", name: "Desk · upper drawers (minifigs)" },
  { id: "setparts", name: "Desk · lower drawers (set-parts bags)" },
  { id: "cabinets", name: "Part bins & drawer cabinets" },
  { id: "partedout", name: "Parted-out sets bin (purple, under the cabinets)" },
  { id: "cart", name: "White wheelie shelf" },
  { id: "smalltub", name: "Small used sets tub" },
  { id: "craft", name: "Wooden bookshelf · top shelf (craft boxes)" },
  { id: "bookshelf", name: "Wooden bookshelf · middle & bottom shelves" },
  { id: "sealed", name: "Sealed sets (shelving, columns 1-8)" },
  { id: "usedsets", name: "Used sets (black pull-out drawers, columns 7-8)" },
  { id: "other", name: "Other (see note)" },
];
export const zoneName = (id) => ZONES.find((z) => z.id === id)?.name || id;
export const zoneOrder = (id) => {
  const i = ZONES.findIndex((z) => z.id === id);
  return i < 0 ? ZONES.length : i;
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** BrickLink hands remarks back HTML-escaped ("Set#1 &#40;Name&#41;"). */
export const cleanRemark = (text) =>
  String(text ?? "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();

// Craft boxes on the shelf: the remark is the box label. Variants are folded onto the label that is on the box.
const CRAFT_BOXES = {
  accessories: "Accessories",
  "special pieces": "Special Pieces",
  weapons: "Weapons",
  headgear: "Headgear",
  "head gear": "Headgear",
  "dots 1": "Dots 1",
  heads: "Heads",
  legs: "Legs",
  torsos: "Torsos",
  "torsos 2": "Torsos 2",
  "face gear": "Face Gear",
  "back gear": "Back Gear",
  hair: "Hair",
  plants: "Plants",
};

// Labelled drawers in the cabinets.
const CABINET_DRAWERS = {
  animals: `${CABINET_TL} · Animals`,
  "misc. slopes": `${CABINET_TL} · Misc. Slopes`,
  "misc slopes": `${CABINET_TL} · Misc. Slopes`,
  "misc. connectors": "Misc. Connectors",
  "misc connectors": "Misc. Connectors",
  "misc 1x4 connectors": "Misc 1x4 Connectors",
  "socket-click": "SOCKET-click",
  "socket-ball": "SOCKET-ball",
};

// Minifig parts with no tag go in the craft box for their kind. BrickLink names them by kind, and the tags already in the store
// follow the same split for nearly every lot (torsos are in two boxes, so the newer one is used).
const CRAFT_BY_NAME = [
  [/^Minifigure,? Head\b/i, "Heads"],
  [/^Minifigure,? Headgear\b/i, "Headgear"],
  [/^Minifigure,? Hair\b/i, "Hair"],
  [/^Minifigure,? (?:Visor|Beard)\b/i, "Face Gear"],
  [/^Minifigure,? (?:Armor|Wing|Epaulettes|Backpack|Air Tanks|Utility Belt|Vest)\b/i, "Back Gear"],
  [/^Minifigure,? Weapon\b/i, "Weapons"],
  [/^Minifigure,? (?:Utensil|Footgear)\b/i, "Accessories"],
  [/^Torso\b/i, "Torsos 2"],
  [/^(?:Hips|Legs)\b/i, "Legs"],
];
const craftBoxByName = (name) => {
  const clean = cleanRemark(name);
  return CRAFT_BY_NAME.find(([re]) => re.test(clean))?.[1] || "";
};

const MINIFIGURES_TAG = "Minifigures";
const SPARE = /^spare parts$/i;
const SET_NO = /\b(\d{4,7})[A-Za-z]?\b/;
const SET_SOURCE = /^(?:from\s+set\s*#?\s*|set\s*#?\s*)\d|^\d{4,7}[A-Za-z]?\s*[-(\s]|\(\d{4,7}[A-Za-z]?\)/i;

/**
 * Where sealed sets sit, by sheet theme, as columns 1-8 left to right across the shelving (rows are top to bottom).
 * Themes not listed here are shown by theme name only.
 */
const BOOKCASES = [
  [/star wars/i, "columns 1-2, top rows"],
  [/^architecture$/i, "column 2, bottom slot"],
  [/harry potter/i, "columns 3-4, top"],
  [/marvel|super ?heroes|^dc\b|batman/i, "columns 3-4, bottom (Marvel/DC)"],
  [/disney/i, "columns 5-6, top"],
  [/animal crossing|mario|nintendo|sonic|fortnite/i, "columns 5-6, middle (video games)"],
  [/speed champions/i, "columns 5-6, lower"],
  [/^(vip|gwp)$/i, "column 7, top slot (VIP/GWP)"],
  [/^(creator|city)$/i, "column 7, second slot (Creator/City)"],
];

export const setBase = (itemNo) => String(itemNo || "").replace(/-\d+$/, "");

// Part-out sets kept in a box on the wooden bookshelf's middle shelf rather than in a desk-drawer bag.
const PART_OUT_ON_BOOKSHELF = new Set(["3409"]);

// Bigger parted-out sets live in the purple bin under the cabinets; the rest are bags in the lower desk drawers, split by
// set number: drawer 3 is 2254-9491, drawer 4 is 31005-79007.
const PARTED_OUT_BIN = new Set(["4433", "6867", "6979", "7264", "7317", "7327", "7641", "9446", "9467", "9490", "9496", "60316", "70012", "70909", "70226", "70724", "75174", "75917", "76000", "76001", "76004", "76034", "76037", "76047", "76055"]);
const deskDrawer = (no) => {
  const n = parseInt(no, 10);
  return n >= 2254 && n <= 9491 ? "drawer 3" : n >= 31005 && n <= 79007 ? "drawer 4" : "drawer 3 or 4";
};

// Bigger plates for sale, in the black tray on the bookshelf's bottom shelf (4x8 and up; 4x6 and smaller live in the cabinets).
const BIG_PLATES = ["3035", "3030", "3029", "3958", "3036", "3033", "3028", "3027", "41539", "92438", "91405"];
const matchesPart = (itemNo, listed) => String(itemNo).toLowerCase() === listed;

// White wheelie shelf: drawer 1 holds complete collectible minifigs for sale, drawer 2 incomplete ones to finish, drawers 3-5
// sealed polybags in set-number order. Drawer 3 is up to 30691, drawer 4 is 30692-30726, drawer 5 is 30727 and up.
const CMF_FOR_SALE = "drawer 1 (complete CMFs)";
const polybagDrawer = (n) => (n <= 30691 ? "drawer 3 (polybags up to 30691)" : n <= 30726 ? "drawer 4 (polybags 30692-30726)" : "drawer 5 (polybags 30727+)");

const unmapped = (zone, spot, note) => ({ zone, spot, source: "unmapped", ...(note ? { note } : {}) });

// Complete small used sets in the tub left of the wooden bookshelf (bags marked with the set number, no order). Only sets
// read from photos are listed; any other used set is assumed to be in the black fabric bins.
const SMALL_TUB_SETS = new Set(["30343", "40468", "41060", "42117", "42132", "60117", "71201", "71202", "71205", "71206", "71221", "75036", "75321", "76141", "76908"]);

function setLocation(item, ctx, remark) {
  const base = setBase(item.item_no);
  if (item.condition === "U") {
    if (/^hp minifigs$/i.test(remark)) return { zone: "minifigs", spot: "HP", source: "remark" };
    if (SMALL_TUB_SETS.has(base)) return { zone: "smalltub", spot: `bag ${base}`, source: "rule" };
    return { zone: "usedsets", spot: `bag ${base}`, source: "rule" };
  }
  if (/^30\d{3}$/.test(base)) return { zone: "cart", spot: polybagDrawer(Number(base)), source: "rule" };
  const theme = ctx?.themes?.[base] || "";
  const case_ = BOOKCASES.find(([re]) => re.test(theme));
  return { zone: "sealed", spot: case_ ? `${case_[1]} · ${theme}` : theme ? `${theme} (location not set)` : "theme unknown", source: "rule" };
}

export function locate(item, ctx = {}) {
  const remark = cleanRemark(item.remarks);
  const key = remark.toLowerCase();

  if (item.type === "SET") {
    if (/^col/i.test(item.item_no)) return { zone: "cart", spot: CMF_FOR_SALE, source: "rule" };
    if (remark && !/^(new sets|sets for sale|hp minifigs)$/i.test(remark)) return { zone: "other", spot: remark, source: "remark", note: remark };
    return setLocation(item, ctx, remark);
  }

  if (item.type === "MINIFIG") {
    const prefix = (String(item.item_no).match(/^[a-z]+/i)?.[0] || "").toLowerCase();
    if (prefix.startsWith("col")) return { zone: "cart", spot: CMF_FOR_SALE, source: "rule" };
    return { zone: "minifigs", spot: prefix.toUpperCase(), source: remark ? "remark" : "rule" };
  }

  if (CRAFT_BOXES[key]) return { zone: "craft", spot: CRAFT_BOXES[key], source: "remark" };
  if (CABINET_DRAWERS[key]) return { zone: "cabinets", spot: CABINET_DRAWERS[key], source: "remark" };
  if (key === MINIFIGURES_TAG.toLowerCase()) return { zone: "minifigs", spot: "", source: "remark" };
  if (remark && !SPARE.test(remark) && SET_SOURCE.test(remark)) {
    const no = remark.match(SET_NO)?.[1];
    if (no && PART_OUT_ON_BOOKSHELF.has(no)) return { zone: "bookshelf", spot: `middle shelf · set ${no} part-out`, source: "remark", note: remark };
    if (no && PARTED_OUT_BIN.has(no)) return { zone: "partedout", spot: `bag ${no}`, source: "remark", note: remark };
    return { zone: "setparts", spot: no ? `${deskDrawer(no)} · bag ${no}` : remark, source: "remark", note: remark };
  }
  if (remark && !SPARE.test(remark)) return { zone: "other", spot: remark, source: "remark", note: remark };
  // No tag: bricks, plates and the like live in the bins and cabinets, found by part number and color sticker.
  const drawer = drawerFor(item.item_no, item.color_name || colorName(item.color_id));
  if (drawer) return { ...drawer, source: "rule" };
  if (BIG_PLATES.some((p) => matchesPart(item.item_no, p))) return { zone: "bookshelf", spot: "bottom shelf · big plates (black tray)", source: "rule" };
  const box = craftBoxByName(item.name);
  if (box) return { zone: "craft", spot: box, source: "rule" };
  return unmapped("cabinets", "", "find by part number");
}

/** A remark that says where something is kept: a craft box label, a labelled cabinet drawer or "Minifigures". */
export const isBinTag = (remark) => {
  const key = cleanRemark(remark).toLowerCase();
  return !!(CRAFT_BOXES[key] || CABINET_DRAWERS[key] || key === MINIFIGURES_TAG.toLowerCase());
};

/**
 * The bin tag to put in a new lot's private remark: the craft box or labelled drawer the part goes in, or "Minifigures" for a
 * whole figure. "" when there is no tag for it (parts found by number in the cabinets, sets, collectible figures for sale).
 */
export function binTag(item) {
  if (item.type === "MINIFIG") return locate(item).zone === "minifigs" ? MINIFIGURES_TAG : "";
  if (item.type !== "PART") return "";
  const loc = locate(item);
  if (loc.zone === "craft") return loc.spot;
  return isBinTag(item.remarks) ? cleanRemark(item.remarks) : "";
}

/** Bin tag from a lot of the same part in another color, for colors you don't stock yet (bins are by part, not color). */
export function siblingColorRemark(items, { type, item_no }) {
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

/** "Craft-box shelf › Weapons", or just the zone when there's no spot. */
export const describeLocation = (loc) => (loc.spot ? `${zoneName(loc.zone)} › ${loc.spot}` : zoneName(loc.zone));
