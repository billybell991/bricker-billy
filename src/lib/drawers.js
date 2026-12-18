// The parts cabinet (top left) and its big bins: which drawer holds a part, found by part number and, for the drawers
// that are sorted by color, by the color sticker on the drawer. Add the next cabinet as another table like this one.
//
// drawerFor(item_no, colorName) → { zone: "cabinets", spot } or null when the part isn't in a mapped drawer.

export const CABINET_TL = "Parts cabinet (top left)";
export const CABINET_TR = "Parts cabinet (top right)";
export const BIG_BINS = "Big bins";

const has = (re) => (name) => re.test(name);
const TRANS = /^(trans|glitter trans|satin trans)/i;
const METAL = /^(metallic|pearl|flat silver|chrome)/i;

// A color word on a sticker means every shade of it (grey = light, dark, bluish...), but not the trans or metallic versions.
const shades = (re) => (n) => !TRANS.test(n) && !METAL.test(n) && re.test(n);
const GREY = /gr[ae]y/i;
const RED = /(^|\s)red$/i; // Red, Dark Red (not Reddish Brown)
const BROWN = /brown|(^|\s)tan$|nougat/i;
const YELLOW = /^(?!yellowish green).*yellow/i;
const ORANGE = /orange/i;

// Color stickers. Names are BrickLink color names.
const COLOR_GROUPS = {
  "White/Greys/Black": shades(/^(white|black)$|gr[ae]y/i),
  Metallic: has(METAL),
  "Red/Clear": (n) => n === "Trans-Clear" || shades(RED)(n),
  "Misc. Clear": (n) => TRANS.test(n),
  "Yellow/Orange": shades(new RegExp(`${YELLOW.source}|${ORANGE.source}`, "i")),
  Blues: shades(/blue|azure/i),
  "Red/Brown/Tan": shades(new RegExp(`${RED.source}|${BROWN.source}`, "i")),
  Greens: shades(/green|lime|olive/i),
  "Black/White/Lt Grey/Clear": (n) => n === "Trans-Clear" || shades(/^(black|white)$|^light .*gr[ae]y/i)(n),
  "Yellow/Red/Orange": shades(new RegExp(`${YELLOW.source}|${RED.source}|${ORANGE.source}`, "i")),
  "Red/Blue": shades(new RegExp(`${RED.source}|blue|azure`, "i")),
  "Black/White/Greys": shades(/^(white|black)$|gr[ae]y/i),
  "White/Black/Greys": shades(/^(white|black)$|gr[ae]y/i),
  "Greys/White/Black/Tans": shades(new RegExp(`^(white|black)$|gr[ae]y|(^|\\s)tan$`, "i")),
  "Yellow/Misc.": shades(YELLOW),
  "White/Brown": shades(/^white$|brown|(^|\s)tan$|nougat/i),
  "White/Black": shades(/^(white|black)$/i),
  "Black/Greys": shades(/^black$|gr[ae]y/i),
  Red: shades(RED),
  Greys: shades(/gr[ae]y/i),
  Black: shades(/^black$/i),
};

// A drawer: the part numbers it holds, and (for color-sorted parts) its sticker. A "Misc." sticker takes any color
// the part's other drawers don't.
const colored = (parts, stickers, cabinet = CABINET_TL) => ({ parts, stickers, cabinet });
const single = (parts, label, cabinet = CABINET_TL) => ({ parts, label, cabinet });

const CABINET_BL = "Parts cabinet (bottom left)";
const CABINET_BR = "Parts cabinet (bottom right)";
const CABINET_BLUE = "Blue cabinet (on the white shelf)";

function blueCabinet() {
  const s = (parts, label) => single(parts, label, CABINET_BLUE);
  return [
    s(["64567", "577"], "Lightsaber handle"),
    s(["48729"], "Bar with clip"),
    s(["4599"], "Tap 1x1"),
    s(["93609", "93061"], "Skeleton arm, bent"),
    s(["59230"], "Droid arm, straight"),
    s(["30377"], "Droid arm, bent"),
    s(["30153"], "Diamond with stick"),
    s(["92691", "93160"], "Bone"),
    s(["57899"], "Blaster, long"),
    s(["92738"], "Blaster, small"),
    s(["58247"], "Blaster, short"),
    s(["13564"], "Horn, cattle"),
    s(["11089"], "Large claw, flexible 4L"),
    s(["87747"], "Barb, medium"),
    s(["53451"], "Barb, small"),
    s(["11212"], "Wedge plate 3x3 corner"),
    s(["88646", "17836"], "Plate 3x4 with studs center"),
    s(["30357"], "Corner plate 3x3"),
    s(["51739"], "Wedge plate 2x4"),
    s(["26601", "2450", "30503"], "Corner plates 2x2, 3x3, 4x4"),
    s(["48183", "4859", "43719"], "Wedges 72° 3x4 / 76° 4x4"),
    s(["30565"], "Corner plate 4x4"),
    s(["43723", "43722"], "Wedge plates 3x2 L/R (bin)"),
    s(["41770", "41769"], "Wedge plates 4x2 L/R (bin)"),
    s(["2419", "32059"], "Wedge plates 3x6 / 4x6 (bin)"),
    s(["6179", "6180"], "Plates with studs edge 4x4 / 4x6 (bin)"),
    s(["3032"], "Plate 4x6 (bin)"),
    s(["54384", "54383"], "Wedge plates 6x3 L/R (bin)"),
    s(["3031"], "Plate 4x4 (bin)"),
  ];
}

function bottomRight() {
  const c = (parts, stickers) => colored(parts, stickers, CABINET_BR);
  const s = (parts, label) => single(parts, label, CABINET_BR);
  return [
    c(["3941"], ["White/Brown", "Misc."]),
    c(["4032"], ["White/Black/Greys", "Misc."]),
    s(["4740"], "Dish 2x2"),
    s(["92947"], "Round 2x2 with grille"),
    s(["553", "30367"], "Dome 2x2"),
    s(["3942"], "Cone 2x2x2"),
    c(["3039"], ["White/Black", "Greys", "Blues", "Misc."]),
    c(["3298"], ["White/Greys/Black", "Red", "Misc."]),
    c(["3037"], ["Black", "Misc."]),
    c(["3040"], ["Black/Greys", "Misc."]),
    c(["3747"], ["Black", "Misc."]),
    s(["2654"], "Round 2x2 (boat stud)"),
    s(["4150", "14769"], "Round tile 2x2"),
    s(["43898"], "Dish 3x3"),
    s(["3960"], "Dish 4x4"),
    s(["44375"], "Dish 6x6 (light grey)"),
    s(["4285"], "Dish 6x6 radar"),
    s(["4286", "60477"], "Slope 33° 3x1 / 18° 4x1"),
    s(["4445"], "Slope 45° 2x8"),
    s(["15535"], "Round 2x2 with hole"),
    s(["6233", "3943", "4742"], "Cones 3x3x2, 4x4x2, hollow"),
    s(["60474"], "Round 4x4"),
    s(["87081", "6222"], "Round 4x4 with hole / pins"),
    s(["3038"], "Slope 45° 2x3"),
    s(["30363"], "Slope 18° 4x2"),
    s(["11477"], "Curved 2x1"),
    s(["6081"], "Curved 4x2x1 1/3"),
    s(["3665"], "Inverted slope 45° 2x1"),
    s(["15571", "3048"], "Triple slope 45° 2x1"),
    s(["3300", "3299", "3041"], "Double slopes 33° / 45°"),
    s(["47457"], "Curved end 2x2x2/3"),
    s(["30602", "44675"], "Curved 2x2 lip / sides recessed"),
    s(["15068"], "Curved 2x2"),
    s(["93606"], "Curved 4x2"),
    s(["4287"], "Inverted slope 33° 3x1"),
    s(["3676"], "Inverted slope corner 45° 2x2"),
    s(["6215", "44126"], "Curved 2x3 / 6x2"),
    s(["92946", "30165"], "Cutout 45° 2x1 / curved 2x2"),
    s(["6005"], "Curved 1x3x2"),
    s(["50950"], "Curved 3x1"),
    s(["61678"], "Curved 4x1"),
    s(["60481", "4460", "2449"], "Slopes 65° 2x1x2, 75° 2x1x3, inverted 75°"),
    s(["3678"], "Slope 65° 2x2x2"),
    s(["6091"], "Curved 1x2x1 1/3"),
    s(["93273"], "Curved 4x1 double"),
    s(["42023"], "Curved inverted 6x1"),
    s(["43713"], "Wedge curve inverted 6x4"),
    s(["3684"], "Slope 75° 2x2x3"),
    s(["6565", "6564", "41768", "41767"], "Wedges 3x2 and 4x2, left / right"),
  ];
}

function bottomLeft() {
  const c = (parts, stickers) => colored(parts, stickers, CABINET_BL);
  const s = (parts, label) => single(parts, label, CABINET_BL);
  return [
    c(["3010"], ["Greens", "Red/Blue", "Black/White/Greys", "Yellow/Misc."]),
    c(["3009"], ["Red/Blue", "Misc."]),
    c(["2357"], ["White/Black/Greys", "Misc."]),
    c(["3623"], ["Black/White/Greys", "Misc."]),
    c(["4477"], ["Black/White/Greys", "Misc."]),
    c(["3034"], ["Greys/White/Black/Tans", "Red", "Misc."]),
    c(["6157", "11002"], ["Black", "Misc."]),
    s(["30137"], "Brick 1x4 log (palisade)"),
    s(["3008"], "Brick 1x8"),
    s(["3007"], "Brick 2x8"),
    s(["3006"], "Brick 2x10"),
    s(["3245"], "Brick 1x2x2"),
    s(["6111"], "Brick 1x10"),
    s(["6112"], "Brick 1x12"),
    s(["2465"], "Brick 1x16"),
    s(["2453"], "Brick 1x1x5"),
    s(["2454"], "Brick 1x2x5"),
    s(["30145"], "Brick 2x2x3"),
    s(["85984"], "Cheese slope 30° 1x2"),
    s(["32028"], "Door rail plate 1x2"),
    s(["15573", "3794"], "Jumper 1x2"),
    s(["61409"], "Cheese grater slope 18° 2x1"),
    s(["92593", "41740"], "Plate 1x4 with 2 studs"),
    s(["3460"], "Plate 1x8"),
    s(["60479"], "Plate 1x12"),
    s(["87580"], "Jumper 2x2"),
    s(["3176"], "Plate 3x2 round with hole"),
    c(["3832"], ["Greys", "Misc."]),
    s(["2445"], "Plate 2x12"),
    s(["91988"], "Plate 2x14"),
    s(["2420"], "Corner plate 2x2"),
    s(["2639"], "Corner plate 4x4"),
    s(["32123", "4265c"], "Bush 1/2 smooth"),
    s(["3713", "6590"], "Bush"),
    s(["18654", "62462", "75535", "59443", "6538"], "Pin / axle connectors"),
    s(["6536", "42003"], "Axle & pin, 2L / 3L"),
    s(["60483", "32184"], "Liftarm 1x2 with axle / 3L axle & center pin"),
    s(["32056", "32249", "32250"], "Thin liftarm 3x3 L / D, 3x5 D"),
    s(["69819", "41678", "62907", "93571", "32174"], "Split axle / socket"),
    s(["32015", "32014", "10288"], "Angled connectors #5, #6, triple"),
    s(["32140", "32526"], "L-shape liftarm 2x4, 3x5"),
    s(["3647", "32270", "6589"], "Gears 8t, 12t"),
    s(["41677", "6632", "32449"], "Thin liftarm 1x2, 1x3, 1x4"),
    s(["43857", "32523", "32316"], "Liftarm 1x2, 1x3, 1x5"),
    s(["4488", "10313", "4600"], "Plate 2x2 with small pins"),
    s(["32530"], "Plate 1x2, 2 hole top"),
    s(["32039", "42135", "6553"], "Axle connector / pole reverser handle"),
    s(["32524"], "Liftarm 1x7"),
    s(["40490"], "Liftarm 1x9"),
    s(["2926", "30157"], "Plate with small pins 1x4, 2x4"),
    s(["32013", "32034", "32016", "32192"], "Angled connectors #1-#4"),
    s(["32525", "41239", "32278"], "Liftarm 1x11, 1x13, 1x15"),
  ];
}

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

  // Parts cabinet (top right): only drawers read in more than one photo so far.
  single(["63864"], "Tile 1x3", CABINET_TR),
  single(["2431"], "Tile 1x4", CABINET_TR),
  single(["6636"], "Tile 1x6", CABINET_TR),
  single(["4162"], "Tile 1x8", CABINET_TR),
  single(["3068"], "Tile 2x2", CABINET_TR),
  single(["11203"], "Tile 2x2 inverted", CABINET_TR),

  // Parts cabinet (bottom left): bricks, plates and Technic, read from close-up photos.
  ...bottomLeft(),

  // Parts cabinet (bottom right): slopes, curves, wedges, cones and dishes.
  ...bottomRight(),

  // Blue Mastercraft cabinet: specialty parts, wedges and corner plates.
  ...blueCabinet(),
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
  if (drawer.label) return { zone: "cabinets", spot: `${drawer.cabinet} · ${partNo} ${drawer.label}` };
  const name = String(color || "");
  const sticker = drawer.stickers.find((s) => COLOR_GROUPS[s]?.(name)) || drawer.stickers.find((s) => s === "Misc.") || drawer.stickers.find((s) => /misc/i.test(s) && !/clear/i.test(s)) || null;
  return { zone: "cabinets", spot: `${drawer.cabinet} · ${partNo}${sticker ? ` ${sticker}` : ""}` };
}

/** Every drawer (and sticker) that takes this part, for "where does this go?" when its color isn't known. */
export function drawersForPart(itemNo) {
  if (BIG_BIN_PARTS.some((p) => matches(itemNo, p))) return [BIG_BINS];
  const drawers = DRAWERS.filter((d) => d.parts.some((p) => matches(itemNo, p)));
  return drawers.flatMap((d) => {
    const partNo = d.parts[0];
    return d.label ? [`${d.cabinet} · ${partNo} ${d.label}`] : d.stickers.map((s) => `${d.cabinet} · ${partNo} ${s}`);
  });
}
