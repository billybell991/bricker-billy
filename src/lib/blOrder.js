// BrickLink's inventory order, worked out from real inventories (sets 75300, 75192, 71040, 21318, 42115, 10294, 76178, 75313, 10276):
//   1. Regular parts first, then minifigures, spares last.
//   2. Parts by color: "(Not Applicable)", then the solid colors A-Z (Black, Blue, Bright Green, ...), then Trans-, Chrome,
//      Pearl (Flat Silver is one), Satin, Metallic, Milky, Glitter and Speckle colors, each group A-Z.
//   3. Within a color, by part name A-Z, ignoring case, with numbers in order (Plate 1 x 6, Plate 1 x 10, Plate 2 x 2).
//      Characters sort by their code, so "Plate 2 x 2" comes before "Plate, Modified".
//   4. Tie: part number.
// Quirk reproduced: BrickLink lists "Bar 3L" style parts before "Bar 1 x 3" style ones.
import { COLORS } from "./usedParts.js";

// COLORS is already in BrickLink's color-guide blocks; each type starts at one of these ids.
const TYPE_START_IDS = new Set([12, 21, 83, 228, 67, 60, 101, 111]); // Trans, Chrome, Pearl, Satin, Metallic, Milky, Glitter, Speckle

const COLOR_TYPE = new Map();
{
  let type = 0;
  for (const c of COLORS) {
    if (TYPE_START_IDS.has(c.id)) type++;
    COLOR_TYPE.set(c.id, type);
  }
}
const UNKNOWN_TYPE = 99;

/** Colors A-Z by name, for pick lists. */
export const COLORS_A_Z = [...COLORS].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

/** Sort rank of a color: 0 for "(Not Applicable)", then by BrickLink's color type. */
export function colorType(colorId) {
  const id = Number(colorId) || 0;
  if (!id) return -1;
  return COLOR_TYPE.get(id) ?? UNKNOWN_TYPE;
}

const isDigit = (c) => c >= "0" && c <= "9";

/** Case-insensitive, character by character, with runs of digits compared as numbers. */
export function compareNames(a, b) {
  const x = String(a ?? "");
  const y = String(b ?? "");
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (isDigit(x[i]) && isDigit(y[j])) {
      let ei = i;
      let ej = j;
      while (ei < x.length && isDigit(x[ei])) ei++;
      while (ej < y.length && isDigit(y[ej])) ej++;
      const diff = Number(x.slice(i, ei)) - Number(y.slice(j, ej));
      if (diff) return diff;
      i = ei;
      j = ej;
      continue;
    }
    const p = x[i].toLowerCase();
    const q = y[j].toLowerCase();
    if (p !== q) return p < q ? -1 : 1;
    i++;
    j++;
  }
  return x.length - i - (y.length - j);
}

const colorNameById = new Map(COLORS.map((c) => [c.id, c.name]));
const colorLabel = (item) => colorNameById.get(Number(item.color_id)) || item.color_name || "";

const BAR_LENGTH = /^Bar \d+(\.\d+)?L\b/;
const BAR_DIMENSIONS = /^Bar \d+ x /;

/** BrickLink lists "Bar 3L" style parts before "Bar 1 x 3" style ones (seen in every inventory checked), unlike the number order. */
function compareBars(a, b) {
  const x = String(a ?? "");
  const y = String(b ?? "");
  if (BAR_LENGTH.test(x) && BAR_DIMENSIONS.test(y)) return -1;
  if (BAR_DIMENSIONS.test(x) && BAR_LENGTH.test(y)) return 1;
  return 0;
}

/**
 * Compare two inventory entries ({ type, item_no, name, color_id, color_name?, colorUnmapped?, spare? }) the way BrickLink lists them.
 * Pass the entries from a set inventory or from the loose parts stock.
 */
export function compareInventory(a, b) {
  const aFig = a.type === "M";
  const bFig = b.type === "M";
  return (
    Number(!!a.spare) - Number(!!b.spare) ||
    Number(aFig) - Number(bFig) ||
    (aFig
      ? 0
      : Number(!!a.colorUnmapped) - Number(!!b.colorUnmapped) ||
        colorType(a.color_id) - colorType(b.color_id) ||
        compareNames(colorLabel(a), colorLabel(b))) ||
    compareBars(a.name, b.name) ||
    compareNames(a.name, b.name) ||
    compareNames(a.item_no, b.item_no)
  );
}
