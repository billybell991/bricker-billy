// Photo → loose parts, in two steps:
//  1. Gemini finds each separate object in the photo and returns its bounding box. It's good at "where is each piece",
//     and bad at exact LEGO part numbers, so it isn't asked for them.
//  2. Each object is cropped and sent to Brickognize, a recognizer trained only on LEGO, which returns BrickLink item
//     numbers and colors with similarity scores. The user confirms every row against the cropped picture.

import { COLORS, parseColor, colorName } from "./usedParts.js";
import { generateContent } from "./gemini.js";

const MAX_EDGE = 1600;
const BRICKOGNIZE = "https://api.brickognize.com/predict";
const MAX_OBJECTS = 40;
const CONCURRENCY = 3;
const DETECT_CONCURRENCY = 3; // photos sent to Gemini at once: faster than one by one, gentle on the free-tier rate limit

const DETECT_PROMPT = `The photo shows loose LEGO pieces on a surface. Find every separate LEGO object.
- A complete minifigure is one object (kind "minifig"). A loose head, torso or legs is a "part".
- Pieces snapped or clipped together (e.g. a wheel in its tire) are one object. Pieces that merely touch are separate objects.
- Give each object its own tight box, even when several look identical.
Ignore anything that isn't LEGO. For each object return box_2d as [ymin, xmin, ymax, xmax] normalized to 0-1000,
a short label, and kind. Return a JSON array only.`;

const DETECT_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      box_2d: { type: "ARRAY", items: { type: "INTEGER" } },
      label: { type: "STRING" },
      kind: { type: "STRING", enum: ["part", "minifig"] },
    },
    required: ["box_2d", "kind"],
  },
};

/** Shrinks a photo so it uploads fast and stays well inside the request size limit. Returns base64 JPEG (no prefix). */
export async function prepareImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { base64: dataUrl.split(",")[1], preview: dataUrl };
}

/** Pulls the detected objects out of Gemini's reply. Boxes become 0-1 fractions; unusable boxes are dropped. */
export function parseDetections(text) {
  const cleaned = String(text ?? "").replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error("Gemini didn't find any pieces. Try a clearer photo.");
  let rows;
  try {
    rows = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error("Gemini's answer couldn't be read. Try again.");
  }
  if (!Array.isArray(rows)) throw new Error("Gemini didn't return a list of pieces.");
  const clamp = (v) => Math.min(1, Math.max(0, Number(v) / 1000));
  return rows
    .filter((r) => Array.isArray(r?.box_2d) && r.box_2d.length === 4 && r.box_2d.every((v) => Number.isFinite(Number(v))))
    .map((r) => {
      const [y1, x1, y2, x2] = r.box_2d.map(clamp);
      return {
        box: { top: Math.min(y1, y2), left: Math.min(x1, x2), bottom: Math.max(y1, y2), right: Math.max(x1, x2) },
        label: String(r.label ?? "").trim(),
        isMinifig: r.kind === "minifig",
      };
    })
    .filter((d) => d.box.right - d.box.left > 0.005 && d.box.bottom - d.box.top > 0.005)
    .slice(0, MAX_OBJECTS);
}

export async function detectPieces(base64) {
  const text = await generateContent({
    contents: [{ parts: [{ text: DETECT_PROMPT }, { inline_data: { mime_type: "image/jpeg", data: base64 } }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: DETECT_SCHEMA, temperature: 0.2, thinkingConfig: { thinkingBudget: 0 } }, // finding boxes needs no reasoning, and thinking is what makes it slow
  });
  return parseDetections(text);
}

const FIGURE_STATUSES = ["present", "missing", "unsure"];

const FIGURE_SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      n: { type: "INTEGER" },
      status: { type: "STRING", enum: FIGURE_STATUSES },
      reason: { type: "STRING" },
    },
    required: ["n", "status"],
  },
};

/** Gemini's per-part verdicts → { [index]: { status, reason } }. Anything it skipped or garbled is "unsure". */
export function parseFigureCheck(text, count) {
  const cleaned = String(text ?? "").replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  let rows = [];
  try {
    rows = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error("Gemini's answer couldn't be read. Try again.");
  }
  const out = {};
  for (let i = 0; i < count; i++) out[i] = { status: "unsure", reason: "" };
  for (const r of Array.isArray(rows) ? rows : []) {
    const i = Number(r?.n) - 1; // the prompt numbers parts from 1
    if (Number.isInteger(i) && i >= 0 && i < count && FIGURE_STATUSES.includes(r.status)) {
      out[i] = { status: r.status, reason: String(r.reason ?? "").trim() };
    }
  }
  return out;
}

/**
 * Asks Gemini which of a minifigure's catalog parts it can see in the picture of the figure.
 * `parts` is the BrickLink breakdown ([{ item_no, color_id, name, qty }]); `imageDataUrl` is the cropped photo.
 */
export async function checkFigureParts(imageDataUrl, parts) {
  const list = parts.map((p, i) => `${i + 1}. ${p.name || p.item_no} (${colorName(p.color_id) || "no color"}${p.qty > 1 ? `, x${p.qty}` : ""})`).join("\n");
  const prompt = `The photo shows one LEGO minifigure. It may be complete or it may be missing pieces.
This is the parts list of the complete figure:
${list}
For every numbered part, say whether it is "present" on the figure in the photo, "missing" (clearly not there, e.g. a bare head with no hair or hat, no accessory in the hand, torso with no legs), or "unsure" (hidden, too small, or you can't tell).
Judge by what each part is and its color. Do not guess: use "unsure" when you can't see enough. Look closely at the ends of the arms: a hand is a small C-shaped claw, and an arm ending in a bare hollow tube means the hand is missing. Add a few words of reason. Return a JSON array of {n, status, reason}, one per part.`;
  const text = await generateContent({
    contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: imageDataUrl.split(",")[1] } }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: FIGURE_SCHEMA, temperature: 0.1 },
  });
  return parseFigureCheck(text, parts.length);
}

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't read that photo."));
    img.src = src;
  });

/** Cuts one object out of the photo with a margin around it. Returns a JPEG blob and a preview data URL. */
async function cropObject(img, box) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const pad = 0.12 * Math.max((box.right - box.left) * w, (box.bottom - box.top) * h);
  const left = Math.max(0, box.left * w - pad);
  const top = Math.max(0, box.top * h - pad);
  const width = Math.min(w, box.right * w + pad) - left;
  const height = Math.min(h, box.bottom * h + pad) - top;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  canvas.getContext("2d").drawImage(img, left, top, width, height, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  return { blob, preview: canvas.toDataURL("image/jpeg", 0.8) };
}

async function recognize(blob, isMinifig) {
  const form = new FormData();
  form.append("query_image", blob, "piece.jpg");
  const url = isMinifig ? `${BRICKOGNIZE}/figs/?top_k_items=5` : `${BRICKOGNIZE}/parts/?top_k_items=5&predict_color=true`;
  const resp = await fetch(url, { method: "POST", body: form, signal: AbortSignal.timeout(30000) }).catch((e) => {
    throw new Error(e?.name === "TimeoutError" ? "Brickognize didn't answer in time." : "Couldn't reach Brickognize.");
  });
  if (resp.status === 429) throw new Error("Brickognize is rate limiting requests. Wait a minute and try again.");
  if (!resp.ok) throw new Error(`Brickognize responded ${resp.status}.`);
  return resp.json();
}

const brickLinkColor = (c) => {
  const id = Number(c?.id);
  return COLORS.some((x) => x.id === id) ? id : parseColor(c?.name);
};

/** Turns one Brickognize answer into a row for the review list (or null when nothing matched). */
export function toRow(result, { isMinifig, label, crop }, key) {
  const candidates = (result?.items || [])
    .filter((i) => i?.id)
    .map((i) => ({ item_no: String(i.id), name: i.name || "", img: i.img_url || "", score: Number(i.score) || 0, type: i.type === "fig" ? "M" : "P" }));
  if (!candidates.length) return null;
  const best = candidates[0];
  const colors = (result.colors || []).map((c) => ({ id: brickLinkColor(c), score: Number(c.score) || 0 })).filter((c) => c.id);
  return {
    key,
    type: isMinifig || best.type === "M" ? "M" : "P",
    item_no: best.item_no,
    name: best.name,
    img: best.img,
    crop,
    label,
    color_id: colors[0]?.id || 0,
    qty: 1,
    condition: "U",
    score: best.score,
    alternatives: candidates.slice(1),
  };
}

const rowId = (row) => `${row.type}|${row.item_no}|${row.type === "M" ? 0 : row.color_id}`;

/**
 * By default every photo shows the same handful of pieces from a different angle. Counts add up within a photo, but across
 * photos only the highest count is kept (a part seen 3 times in one photo and 3 times in another is 3, not 6), and the
 * best-scoring match across the angles represents the row. With { separate: true } each photo shows different pieces, so
 * counts add up across photos too.
 */
export function mergeRows(rows, { separate = false } = {}) {
  const groups = new Map(); // rowId → { best, perPhoto: Map<photo, qty> }
  for (const row of rows) {
    const g = groups.get(rowId(row)) || { best: row, perPhoto: new Map() };
    if ((row.score || 0) > (g.best.score || 0)) g.best = row;
    g.perPhoto.set(row.photo ?? 0, (g.perPhoto.get(row.photo ?? 0) || 0) + row.qty);
    groups.set(rowId(row), g);
  }
  const total = separate ? (qtys) => qtys.reduce((a, b) => a + b, 0) : (qtys) => Math.max(...qtys);
  return [...groups.values()].map(({ best, perPhoto }) => ({ ...best, qty: total([...perPhoto.values()]) }));
}

/**
 * Photos → review rows. onProgress(message) reports each step. Pieces Brickognize can't match are returned in `unmatched`
 * (with their crops) so the user can add them by hand. `separate`: the photos show different pieces (see mergeRows).
 */
export async function identifyPhotos(photos, onProgress = () => {}, { separate = false } = {}) {
  const skipped = []; // photos that couldn't be read, by number; the rest still get identified
  let detectError = null;
  const found = photos.map(() => []); // per photo, so the review list keeps photo order however the calls finish
  const photoQueue = photos.map((_, p) => p);
  let looked = 0;
  const detectWorker = async () => {
    for (let p = photoQueue.shift(); p !== undefined; p = photoQueue.shift()) {
      try {
        const detections = await detectPieces(photos[p].base64);
        const img = await loadImage(photos[p].preview);
        for (const d of detections) found[p].push({ ...d, photo: p, ...(await cropObject(img, d.box)) });
      } catch (e) {
        detectError ??= e;
        skipped.push(p + 1);
      }
      onProgress(photos.length > 1 ? `Found pieces in ${++looked} of ${photos.length} photos…` : "Finding pieces in your photo…");
    }
  };
  onProgress(photos.length > 1 ? `Finding pieces in ${photos.length} photos…` : "Finding pieces in your photo…");
  await Promise.all(Array.from({ length: Math.min(DETECT_CONCURRENCY, photos.length) }, detectWorker));
  skipped.sort((a, b) => a - b);
  const objects = found.flat();
  if (!objects.length && detectError) throw detectError;
  if (!objects.length) throw new Error("No LEGO pieces were found. Try a closer, brighter photo with the pieces spread out.");

  const rows = [];
  const unmatched = [];
  let done = 0;
  let firstError = null;
  const queue = objects.map((o, i) => ({ ...o, i }));
  const worker = async () => {
    for (let o = queue.shift(); o; o = queue.shift()) {
      try {
        const row = toRow(await recognize(o.blob, o.isMinifig), { isMinifig: o.isMinifig, label: o.label, crop: o.preview }, `${Date.now().toString(36)}${o.i}`);
        if (row) rows.push({ ...row, order: o.i, photo: o.photo });
        else unmatched.push({ label: o.label, crop: o.preview });
      } catch (e) {
        firstError ??= e;
        unmatched.push({ label: o.label, crop: o.preview });
      }
      onProgress(`Identifying piece ${++done} of ${objects.length}…`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, objects.length) }, worker));
  if (!rows.length && firstError) throw firstError;
  rows.sort((a, b) => a.order - b.order);
  const merged = mergeRows(rows.map(({ order: _order, ...r }) => r), { separate });
  return { rows: merged.map(({ photo: _photo, ...r }) => r), unmatched, skipped };
}
