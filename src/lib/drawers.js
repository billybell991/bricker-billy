// The parts cabinet (top left) and its big bins: which drawer holds a part, found by part number and, for the drawers
// that are sorted by color, by the color sticker on the drawer. Add the next cabinet as another table like this one.
//
// drawerFor(item_no, colorName) → { zone: "cabinets", spot } or null when the part isn't in a mapped drawer.

export const CABINET_TL = "Parts cabinet (top left)";
export const BIG_BINS = "Big bins";

const has = (re) => (name) => re.test(name);
const TRANS = /^(trans|glitter trans|satin trans)/i;

// Color stickers. Names are BrickLink color names.
const COLOR_GROUPS = {
  "White/Greys/Black": has(/^(white|black|(light|dark)( bluish)? gr[ae]y)$/i),
  Metallic: has(/^(metallic|pearl|flat silver|chrome)/i),
  "Red/Clear": has(/^(red|dark red|trans-clear)$/i),
  "Misc. Clear": (n) => TRANS.test(n),
  "Yellow/Orange": has(/^(yellow|orange|dark orange|bright light (yellow|orange)|medium orange|light orange)$/i),
  Blues: has(/^((dark|medium|light|bright light|sand) )?(blue|azure)$/i),
  "Red/Brown/Tan": has(/^(red|dark red|(reddish |dark )?brown|(dark )?tan)$/i),
  Greens: (n) => !TRANS.test(n) && /(green|lime|olive)/i.test(n),
  "Black/White/Lt Grey/Clear": has(/^(black|white|light (bluish )?gr[ae]y|trans-clear)$/i),
  "Yellow/Red/Orange": has(/^(yellow|red|dark red|orange|dark orange)$/i),
};

// A drawer: the part numbers it holds, and (for color-sorted parts) its sticker. A "Misc." sticker takes any color
// the part's other drawers don't.
const colored = (parts, stickers) => ({ parts, stickers });
const single = (parts, label) => ({ parts, label });

const DRAWERS = [
  colored(["4073"], ["Metallic", "White/Greys/Black", "Red/Clear", "Misc. Clear", "Misc."]),
  colored(["3005"], ["Yellow/Orange", "Blues", "Red/Brown/Tan", "Black/White/Lt Grey/Clear", "Greens"]),
  colored(["3622"], ["Yellow/Red/Orange", "Misc."]),
  single(["4589"], "Cone 1x1"),
  single(["3062"], "Round brick 1x1"),
  single(["85861"], "Round plate 1x1 with hole"),
  single(["33291", "29573"], "Flower 1x1"),
  single(["98138"], "Round tile 1x1"),
  single(["3070"], "Tile 1x1"),
  single(["3024"], "Plate 1x1"),
  single(["32002"], "Pin 3/4"),
  single(["4274"], "Pin 1/2"),
  single(["2736", "6628"], "Towball axle / pin"),
  single(["32062", "3704"], "Axle 2"),
  single(["3065"], "Brick 1x2 without bottom tube"),
  single(["15070"], "Tooth 1x1"),
  single(["61184"], "Pin, flick missile"),
  single(["3749", "43093"], "Pin axle"),
  single(["3673"], "Pin, smooth"),
  single(["32556", "6558"], "Long pin"),
  single(["32054"], "Long pin, bush"),
  single(["2877"], "Grille brick 1x2"),
  single(["98283", "30136"], "Masonry / log 1x2"),
  single(["4216"], "Brick 1x2 with groove"),
  single(["2780", "4459"], "Pin, friction"),
  single(["54200", "50746"], "Cheese slope 30° 1x1"),
  single(["3660"], "Inverted slope 45° 2x2"),
  single(["87079"], "Tile 2x4"),
  single(["2456"], "Brick 2x6"),
  single(["3666"], "Plate 1x6"),
  single(["3023"], "Plate 1x2"),
  single(["2412b"], "Grille tile 1x2"),
  single(["4282"], "Plate 2x16"),
];

const BIG_BIN_PARTS = ["3001", "3002", "3003", "3004", "3020", "3021", "3022", "3710", "3795"];

// A BrickLink number may carry a mold letter the sticker leaves off (3070 on the sticker, 3070b in the store).
const base = (no) => String(no || "").trim().toLowerCase();
const matches = (itemNo, listed) => {
  const a = base(itemNo);
  const b = base(listed);
  return a === b || (a.startsWith(b) && /^[a-z]$/.test(a.slice(b.length)));
};

export function drawerFor(itemNo, color) {
  if (BIG_BIN_PARTS.some((p) => matches(itemNo, p))) return { zone: "cabinets", spot: BIG_BINS };
  const drawer = DRAWERS.find((d) => d.parts.some((p) => matches(itemNo, p)));
  if (!drawer) return null;
  const partNo = drawer.parts[0];
  if (drawer.label) return { zone: "cabinets", spot: `${CABINET_TL} · ${partNo} ${drawer.label}` };
  const name = String(color || "");
  const sticker = drawer.stickers.find((s) => COLOR_GROUPS[s]?.(name)) || (drawer.stickers.includes("Misc.") ? "Misc." : null);
  return { zone: "cabinets", spot: `${CABINET_TL} · ${partNo}${sticker ? ` ${sticker}` : ""}` };
}
