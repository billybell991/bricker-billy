// Used-set parts tracker: data model, BrickLink helpers, and GitHub persistence.
//
// public/used_parts.json is an array of used sets:
//   { id, set_id, name, theme, from_lot, instructions, box, notes, parts: [...] }
// and each part (a line item to buy from BrickLink) looks like:
//   { id, type, item_no, color_id, qty, condition, note, status }

export const USED_PARTS_FILE = "public/used_parts.json";
export const USED_PARTS_LOCAL_KEY = "used_parts";
export const USED_PARTS_DIRTY_KEY = "used_parts_dirty";

const GH_OWNER = import.meta.env.VITE_REPO_OWNER;
const GH_REPO = import.meta.env.VITE_REPO_NAME;

export const ITEM_TYPES = [
  { value: "P", label: "Part" },
  { value: "M", label: "Minifig" },
  { value: "I", label: "Instructions" },
  { value: "O", label: "Box" },
  { value: "S", label: "Set" },
];

export const STATUSES = ["needed", "ordered", "received"];

export const CONDITIONS = [
  { value: "", label: "Any" },
  { value: "U", label: "Used" },
  { value: "N", label: "New" },
];

// BrickLink color IDs (https://www.bricklink.com/catalogColors.asp), solid → transparent → metallic/special.
const COLOR_DATA =
  "1=White;49=Very Light Gray;99=Very Light Bluish Gray;9=Light Gray;86=Light Bluish Gray;10=Dark Gray;85=Dark Bluish Gray;11=Black;" +
  "59=Dark Red;5=Red;167=Reddish Orange;231=Dark Salmon;25=Salmon;220=Coral;26=Light Salmon;58=Sand Red;120=Dark Brown;168=Umber;8=Brown;" +
  "88=Reddish Brown;91=Light Brown;240=Medium Brown;106=Fabuland Brown;69=Dark Tan;2=Tan;90=Light Nougat;241=Medium Tan;28=Nougat;" +
  "150=Medium Nougat;225=Dark Nougat;169=Sienna;160=Fabuland Orange;29=Earth Orange;68=Dark Orange;27=Rust;165=Neon Orange;4=Orange;" +
  "31=Medium Orange;32=Light Orange;110=Bright Light Orange;172=Warm Yellowish Orange;96=Very Light Orange;161=Dark Yellow;173=Ochre Yellow;" +
  "3=Yellow;33=Light Yellow;103=Bright Light Yellow;236=Neon Yellow;171=Lemon;166=Neon Green;35=Light Lime;158=Yellowish Green;76=Medium Lime;" +
  "34=Lime;248=Fabuland Lime;155=Olive Green;242=Dark Olive Green;80=Dark Green;6=Green;36=Bright Green;37=Medium Green;38=Light Green;" +
  "48=Sand Green;39=Dark Turquoise;40=Light Turquoise;41=Aqua;152=Light Aqua;63=Dark Blue;7=Blue;153=Dark Azure;247=Little Robots Blue;" +
  "72=Maersk Blue;156=Medium Azure;87=Sky Blue;42=Medium Blue;105=Bright Light Blue;62=Light Blue;55=Sand Blue;109=Dark Royal Blue;43=Violet;" +
  "97=Royal Blue;73=Medium Violet;245=Lilac;174=Blue Violet;246=Light Lilac;44=Light Violet;89=Dark Purple;24=Purple;93=Light Purple;71=Magenta;" +
  "157=Medium Lavender;154=Lavender;227=Clikits Lavender;54=Sand Purple;47=Dark Pink;104=Bright Pink;23=Pink;56=Rose Pink;175=Warm Pink;" +
  "94=Medium Dark Pink;12=Trans-Clear;13=Trans-Brown;251=Trans-Black;17=Trans-Red;18=Trans-Neon Orange;98=Trans-Orange;164=Trans-Light Orange;" +
  "121=Trans-Neon Yellow;19=Trans-Yellow;16=Trans-Neon Green;108=Trans-Bright Green;221=Trans-Light Green;226=Trans-Light Bright Green;" +
  "20=Trans-Green;14=Trans-Dark Blue;74=Trans-Medium Blue;15=Trans-Light Blue;113=Trans-Aqua;114=Trans-Light Purple;234=Trans-Medium Purple;" +
  "51=Trans-Purple;50=Trans-Dark Pink;107=Trans-Pink;21=Chrome Gold;22=Chrome Silver;57=Chrome Antique Brass;122=Chrome Black;52=Chrome Blue;" +
  "64=Chrome Green;82=Chrome Pink;83=Pearl White;119=Pearl Very Light Gray;66=Pearl Light Gray;95=Flat Silver;239=Bionicle Silver;" +
  "77=Pearl Dark Gray;244=Pearl Black;61=Pearl Light Gold;115=Pearl Gold;235=Reddish Gold;238=Bionicle Gold;81=Flat Dark Gold;" +
  "249=Reddish Copper;84=Copper;237=Bionicle Copper;255=Pearl Brown;252=Pearl Red;253=Pearl Green;254=Pearl Blue;78=Pearl Sand Blue;" +
  "243=Pearl Sand Purple;228=Satin Trans-Clear;229=Satin Trans-Brown;170=Satin Trans-Yellow;233=Satin Trans-Bright Green;" +
  "223=Satin Trans-Light Blue;232=Satin Trans-Dark Blue;230=Satin Trans-Purple;224=Satin Trans-Dark Pink;67=Metallic Silver;70=Metallic Green;" +
  "65=Metallic Gold;250=Metallic Copper;60=Milky White;159=Glow In Dark White;46=Glow In Dark Opaque;118=Glow In Dark Trans;" +
  "101=Glitter Trans-Clear;222=Glitter Trans-Orange;163=Glitter Trans-Neon Green;162=Glitter Trans-Light Blue;102=Glitter Trans-Purple;" +
  "100=Glitter Trans-Dark Pink;111=Speckle Silver;151=Speckle Gold;116=Speckle Copper";

export const COLORS = COLOR_DATA.split(";").map((pair) => {
  const [id, name] = pair.split("=");
  return { id: Number(id), name };
});

const COLOR_NAMES = new Map(COLORS.map((c) => [c.id, c.name]));

export function colorName(colorId) {
  return COLOR_NAMES.get(Number(colorId)) || (Number(colorId) ? `Color ${colorId}` : "");
}

// Accepts a BrickLink color name (case-insensitive) or a numeric color ID; 0 means "no color".
export function parseColor(input) {
  const text = String(input ?? "").trim();
  if (!text) return 0;
  if (/^\d+$/.test(text)) return Number(text);
  const match = COLORS.find((c) => c.name.toLowerCase() === text.toLowerCase());
  return match ? match.id : 0;
}

export function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

// "9493" → "9493-1"; BrickLink set item numbers always carry the -N variant suffix.
export function normalizeSetId(input) {
  const text = String(input ?? "").trim();
  if (!text) return "";
  return /-\d+$/.test(text) ? text : `${text}-1`;
}

export function setImageUrl(setId) {
  return `https://img.bricklink.com/ItemImage/SN/0/${setId}.png`;
}

// "6210", "75877-1" are sets. Anything else a wanted-list remark can hold (minifig numbers like "agt021") is not.
export const isSetNumber = (id) => /^\d+(-\d+)?$/.test(String(id ?? "").trim());

/** BrickLink catalog page for a tracked "set", which for imported wanted-list entries may be a minifig number. */
export function setCatalogUrl(id) {
  if (!id) return null;
  return `https://www.bricklink.com/v2/catalog/catalogitem.page?${isCatalogSet(id) ? "S" : "M"}=${encodeURIComponent(id)}`;
}

export function setThumbUrl(id) {
  if (!id) return "";
  return isCatalogSet(id) ? setImageUrl(id) : `https://img.bricklink.com/ItemImage/MN/0/${encodeURIComponent(id)}.png`;
}

// Collectible minifigure series figures (col08-4) are catalogued under Sets on BrickLink, other minifig numbers are not.
const isCatalogSet = (id) => isSetNumber(id) || /^col\d+-\d+$/i.test(String(id ?? "").trim());

export function itemImageUrl(part) {
  const no = encodeURIComponent(part.item_no);
  switch (part.type) {
    case "M": return `https://img.bricklink.com/ItemImage/MN/0/${no}.png`;
    case "S": return `https://img.bricklink.com/ItemImage/SN/0/${no}.png`;
    case "I": return `https://img.bricklink.com/ItemImage/IN/0/${no}.png`;
    case "O": return `https://img.bricklink.com/ItemImage/ON/0/${no}.png`;
    default: return `https://img.bricklink.com/ItemImage/PN/${Number(part.color_id) || 0}/${no}.png`;
  }
}

export function itemCatalogUrl(part) {
  const color = part.type === "P" && Number(part.color_id) ? `&C=${part.color_id}` : "";
  return `https://www.bricklink.com/v2/catalog/catalogitem.page?${part.type}=${encodeURIComponent(part.item_no)}${color}`;
}

export function createUsedSet(fields = {}) {
  return {
    id: newId(),
    set_id: normalizeSetId(fields.set_id),
    name: (fields.name || "").trim(),
    theme: (fields.theme || "").trim(),
    from_lot: (fields.from_lot || "").trim(),
    instructions: !!fields.instructions,
    box: !!fields.box,
    notes: (fields.notes || "").trim(),
    value: Math.max(0, Number(fields.value) || 0), // what it is worth once complete (0 = not set)
    parts: [],
  };
}

export function createPart(fields = {}) {
  return {
    id: newId(),
    type: fields.type || "P",
    item_no: String(fields.item_no || "").trim(),
    color_id: Number(fields.color_id) || 0,
    qty: Math.max(1, parseInt(fields.qty, 10) || 1),
    condition: fields.condition ?? "",
    note: (fields.note || "").trim(),
    status: STATUSES.includes(fields.status) ? fields.status : "needed",
  };
}

// Tolerates hand-edited or older files: anything that isn't a well-formed set or part is dropped.
export function sanitizeUsedSets(data) {
  if (!Array.isArray(data)) return [];
  return data
    .filter((s) => s && typeof s === "object" && s.id)
    .map((s) => ({
      ...createUsedSet(s),
      id: String(s.id),
      // keep the stored number as is: imported wanted-list entries can be minifig numbers, not sets
      set_id: String(s.set_id ?? "").trim(),
      parts: Array.isArray(s.parts)
        ? s.parts
            .filter((p) => p && typeof p === "object" && p.id && p.item_no)
            .map((p) => ({ ...createPart(p), id: String(p.id) }))
        : [],
    }));
}

export function countOutstanding(sets) {
  return sets.reduce((n, s) => n + s.parts.filter((p) => p.status !== "received").length, 0);
}

/**
 * Replaces a tracked minifigure line with some of its parts (only what's actually still needed).
 * A part already tracked with the same item, color and condition gets the quantity added instead of a duplicate line.
 */
export function swapMinifigForParts(parts, figPartId, newParts) {
  const next = parts.map((p) => ({ ...p }));
  const at = next.findIndex((p) => p.id === figPartId);
  if (at < 0) return parts;
  const fresh = [];
  for (const np of newParts) {
    const existing = next.find((p) => p.id !== figPartId && p.status !== "received" && p.condition === np.condition && itemKey(p) === itemKey(np));
    if (existing) existing.qty += np.qty;
    else fresh.push(np);
  }
  next.splice(at, 1, ...fresh);
  return next;
}

const groupKey = (p) => [itemKey(p), p.condition].join("|");

export function itemKey(p) {
  return [p.type, String(p.item_no).toLowerCase(), p.type === "P" ? Number(p.color_id) || 0 : 0].join("|");
}

/**
 * Files the parts a minifigure is missing under that figure's number, creating the entry when there isn't one.
 * A part already tracked for the figure (and not yet received) is skipped. Returns { sets, added, skipped }.
 */
export function addFigureParts(sets, { item_no, name = "", parts }) {
  const figNo = String(item_no || "").trim();
  const next = sets.map((s) => ({ ...s, parts: [...s.parts] }));
  let target = next.find((s) => s.set_id.toLowerCase() === figNo.toLowerCase());
  if (!target) {
    target = { ...createUsedSet({ name, from_lot: "Identified from photo" }), set_id: figNo }; // createUsedSet would add "-1"
    next.unshift(target);
  } else if (!target.name && name) {
    target.name = name;
  }
  let added = 0;
  let skipped = 0;
  for (const p of parts) {
    const key = itemKey({ ...p, type: "P" });
    if (target.parts.some((t) => t.status !== "received" && itemKey(t) === key)) {
      skipped++;
      continue;
    }
    target.parts.push(createPart({ type: "P", item_no: p.item_no, color_id: p.color_id, qty: p.qty, note: p.note }));
    added++;
  }
  return { sets: next, added, skipped };
}

// Combines identical items across sets so one BrickLink order covers every set that needs them.
// Received lines are dropped; a group is "ordered" only once every contributing line is ordered.
export function buildOrderList(sets) {
  const groups = new Map();
  for (const s of sets) {
    for (const p of s.parts) {
      if (p.status === "received") continue;
      const key = groupKey(p);
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          type: p.type,
          item_no: p.item_no,
          color_id: p.type === "P" ? p.color_id : 0,
          condition: p.condition,
          qty: 0,
          sources: [],
          notes: [],
          lines: [],
        };
        groups.set(key, g);
      }
      g.qty += p.qty;
      g.sources.push({ set_id: s.set_id, name: s.name, qty: p.qty });
      if (p.note) g.notes.push(p.note);
      g.lines.push({ setId: s.id, partId: p.id, status: p.status });
    }
  }
  return [...groups.values()]
    .map((g) => ({ ...g, ordered: g.lines.every((l) => l.status === "ordered") }))
    .sort(
      (a, b) =>
        a.type.localeCompare(b.type) ||
        a.item_no.localeCompare(b.item_no, undefined, { numeric: true }) ||
        a.color_id - b.color_id
    );
}

// Applies a status to every line contributing to the given order-list groups.
export function setGroupStatus(sets, groups, status) {
  const wanted = new Set(groups.flatMap((g) => g.lines.map((l) => `${l.setId}:${l.partId}`)));
  return sets.map((s) => ({
    ...s,
    parts: s.parts.map((p) => (wanted.has(`${s.id}:${p.id}`) ? { ...p, status } : p)),
  }));
}

// BrickLink writes the bare set number in REMARKS ("41176"), so match with or without the "-1" suffix.
export const bareSetNo = (s) => String(s || "").trim().toLowerCase().replace(/-1$/, "");

// ── BrickLink wanted list (downloaded from BrickLink as XML, kept on this device) ──

export const WANTED_LOCAL_KEY = "bl_wanted_list";

export function loadWantedItems() {
  try {
    const saved = JSON.parse(localStorage.getItem(WANTED_LOCAL_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function parseWantedListXml(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("That file isn't valid XML.");
  const items = [...doc.querySelectorAll("INVENTORY > ITEM")]
    .map((el) => {
      const get = (tag) => el.querySelector(tag)?.textContent?.trim() || "";
      return {
        type: get("ITEMTYPE") || "P",
        item_no: get("ITEMID"),
        color_id: Number(get("COLOR")) || 0,
        minqty: Number(get("MINQTY")) || 0,
        remarks: get("REMARKS"),
      };
    })
    .filter((i) => i.item_no);
  if (!items.length) throw new Error("No wanted-list items found in that file.");
  return items;
}

export function buildWantedIndex(items) {
  const index = new Map();
  for (const item of items) {
    const key = itemKey(item);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(item);
  }
  return index;
}

// How an item (and optionally a specific set) shows up on the uploaded wanted list; null if it doesn't.
// A set with no number ("") matches wanted-list entries that have no remarks, mirroring how they were imported.
export function wantedLookup(index, item, setId) {
  const entries = index.get(itemKey(item));
  if (!entries?.length) return null;
  const want = bareSetNo(setId);
  const forSet = entries.filter((e) =>
    want ? e.remarks.split(/[,;\s]+/).some((t) => bareSetNo(t) === want) : !e.remarks.trim()
  );
  return {
    qty: entries.reduce((n, e) => n + e.minqty, 0),
    forSet: forSet.length > 0,
    forSetQty: forSet.reduce((n, e) => n + e.minqty, 0),
  };
}

// True when every set that needs this item already has it on the wanted list under that set's number.
export function isOnWantedList(index, group) {
  return group.sources.length > 0 && group.sources.every((s) => wantedLookup(index, group, s.set_id)?.forSet);
}

/**
 * Brings the tracked parts in line with a freshly downloaded BrickLink wanted list. Pure.
 *  - Entries that were on the previous list but are gone now were taken off BrickLink on purpose: the matching needed
 *    parts are marked received (found).
 *  - Entries on BrickLink that aren't tracked yet are added as missing parts.
 * Returns { sets, added, created, found } where found lists the parts marked received.
 */
export function reconcileWanted(sets, oldItems, newItems) {
  const wantsKey = (w) => `${itemKey(w)}|${String(w.remarks || "").split(/[,;\s]+/).filter(Boolean).map(bareSetNo).sort().join(",")}`;
  const still = new Set(newItems.map(wantsKey));
  const gone = oldItems.filter((w) => !still.has(wantsKey(w)));
  const found = [];
  const marked = sets.map((s) => ({
    ...s,
    parts: s.parts.map((p) => {
      if (p.status === "received") return p;
      const hit = gone.some((w) => {
        if (itemKey(w) !== itemKey(p)) return false;
        const tokens = String(w.remarks || "").split(/[,;\s]+/).filter(Boolean).map(bareSetNo);
        return tokens.length ? tokens.includes(bareSetNo(s.set_id)) : !s.set_id.trim();
      });
      if (!hit) return p;
      found.push({ ...p, set_id: s.set_id, set_name: s.name });
      return { ...p, status: "received" };
    }),
  }));
  const imported = importWantedItems(marked, newItems);
  return { sets: imported.sets, added: imported.added, created: imported.created, found };
}

/**
 * Wanted-list entries you no longer need: the part was found (status received) for the set named in the entry's remark
 * and nothing else still needs that item. These are what to take off your BrickLink wanted list.
 */
export function wantedToRemove(sets, items) {
  const needed = new Set();
  for (const s of sets) for (const p of s.parts) if (p.status !== "received") needed.add(itemKey(p));
  return items.filter((w) => {
    const key = itemKey(w);
    if (needed.has(key)) return false;
    const tokens = String(w.remarks || "").split(/[,;\s]+/).filter(Boolean).map(bareSetNo);
    return sets.some(
      (s) =>
        (tokens.length ? tokens.includes(bareSetNo(s.set_id)) : !s.set_id.trim()) &&
        s.parts.some((p) => p.status === "received" && itemKey(p) === key)
    );
  });
}

/**
 * Turns uploaded wanted-list items into tracked missing parts, one used set per REMARKS value (the set or
 * minifig number written on BrickLink), merging into a set you already track when the number matches.
 * Items already tracked for that set are left alone, so re-importing a newer list only adds what's new and
 * never resets statuses. A remark naming several sets files the item under the first and notes the rest.
 * Pure: returns { sets, added, skipped, created } without touching the input.
 */
export function importWantedItems(sets, items) {
  const next = sets.map((s) => ({ ...s, parts: [...s.parts] }));
  let added = 0;
  let skipped = 0;
  let created = 0;

  for (const item of items) {
    const tokens = String(item.remarks || "").split(/[,;\s]+/).filter(Boolean);
    const first = tokens[0] || "";
    const setId = /^\d+$/.test(first) ? normalizeSetId(first) : first;

    let target = next.find((s) => s.set_id.toLowerCase() === setId.toLowerCase());
    if (!target) {
      target = createUsedSet({
        name: setId ? "" : "BrickLink wanted list (no remark)",
        from_lot: "From BrickLink wanted list",
      });
      target.set_id = setId; // createUsedSet would turn a minifig number like "agt021" into "agt021-1"
      next.push(target);
      created++;
    }

    if (target.parts.some((p) => itemKey(p) === itemKey(item))) {
      skipped++;
      continue;
    }
    target.parts.push(
      createPart({
        type: item.type,
        item_no: item.item_no,
        color_id: item.color_id,
        qty: item.minqty || 1,
        note: tokens.length > 1 ? `also for ${tokens.slice(1).join(", ")}` : "",
      })
    );
    added++;
  }
  return { sets: next, added, skipped, created };
}

const escapeXml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// What still needs adding to the BrickLink wanted list: groups not yet ordered and not already on the uploaded list.
export function wantedEntriesToSend(groups, wantedIndex = null) {
  return groups
    .filter((g) => !g.ordered && !(wantedIndex && isOnWantedList(wantedIndex, g)))
    .map((g) => ({
      type: g.type,
      item_no: g.item_no,
      color_id: g.type === "P" ? g.color_id : 0,
      minqty: g.qty,
      condition: g.condition,
      remarks: [...new Set(g.sources.map((s) => s.set_id.replace(/-1$/, "")).filter(Boolean))].join(", "),
    }));
}

// BrickLink Wanted List upload format (Wanted → Upload → paste XML). Groups already ordered are skipped,
// as are groups already on the uploaded wanted list when an index is supplied.
export function buildWantedListXml(groups, wantedIndex = null) {
  const items = wantedEntriesToSend(groups, wantedIndex).map((e) => {
    const lines = [
      `    <ITEMTYPE>${e.type}</ITEMTYPE>`,
      `    <ITEMID>${escapeXml(e.item_no)}</ITEMID>`,
    ];
    if (e.type === "P" && e.color_id) lines.push(`    <COLOR>${e.color_id}</COLOR>`);
    lines.push(`    <MINQTY>${e.minqty}</MINQTY>`);
    if (e.condition) lines.push(`    <CONDITION>${e.condition}</CONDITION>`);
    if (e.remarks) lines.push(`    <REMARKS>${escapeXml(e.remarks)}</REMARKS>`);
    return `  <ITEM>\n${lines.join("\n")}\n  </ITEM>`;
  });
  return `<INVENTORY>\n${items.join("\n")}\n</INVENTORY>\n`;
}

// ── Persistence ──────────────────────────────────────────────────────────────

const toBase64 = (str) =>
  btoa(new TextEncoder().encode(str).reduce((data, byte) => data + String.fromCharCode(byte), ""));

const contentsUrl = () => `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${USED_PARTS_FILE}`;
const authHeaders = (token) => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json" });

export async function fetchUsedPartsFile(token) {
  if (!token || !GH_OWNER || !GH_REPO) return null;
  try {
    const resp = await fetch(contentsUrl(), { cache: "no-store", headers: authHeaders(token) });
    if (resp.status === 401) return { unauthorized: true };
    if (resp.status === 404) return { sha: null, sets: [] };
    if (!resp.ok) return null;
    const file = await resp.json();
    const bytes = Uint8Array.from(atob(file.content.replace(/\n/g, "")), (c) => c.charCodeAt(0));
    return { sha: file.sha, sets: sanitizeUsedSets(JSON.parse(new TextDecoder().decode(bytes))) };
  } catch {
    return null;
  }
}

// Replaces the whole file; wrap with the app's queuedGhWrite so it can't race other commits (409).
export async function persistUsedPartsRaw(sets, token) {
  if (!token || !GH_OWNER || !GH_REPO) return { pushed: false, error: "No GitHub token configured." };
  const fileData = await fetchUsedPartsFile(token);
  if (!fileData) return { pushed: false, error: "Could not read used_parts.json from GitHub." };
  if (fileData.unauthorized) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };

  try {
    const resp = await fetch(contentsUrl(), {
      method: "PUT",
      headers: { ...authHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "chore: update used set parts",
        content: toBase64(JSON.stringify(sets, null, 2) + "\n"),
        ...(fileData.sha ? { sha: fileData.sha } : {}),
      }),
    });
    if (!resp.ok) {
      if (resp.status === 401) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    return { pushed: false, error: e.message || String(e) };
  }
}
