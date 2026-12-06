// Photo → loose parts. Gemini looks at the photos and proposes parts; every proposal is then checked against
// Rebrickable's catalog so the part number is a real BrickLink one. Gemini is good at "what is this" and bad at
// exact part numbers, so the number is treated as a hint and the user confirms every row.

import { COLORS, parseColor } from "./usedParts.js";
import { lookupPart, searchParts } from "./rebrickable.js";

export const GEMINI_KEY_STORAGE = "gemini_api_key"; // shared with the ad generator
const GEMINI_MODEL = "gemini-2.5-flash";
const MAX_EDGE = 1600;

const COLOR_NAMES = COLORS.map((c) => c.name);

const PROMPT = `You are cataloguing loose LEGO pieces for resale on BrickLink. The photo(s) show pieces scattered on a surface.
For each distinct piece type AND color, return one entry:
- part_number: the LEGO design ID / BrickLink part number ONLY if you are confident (e.g. "3001", "3023", "30374"). Otherwise "".
- name: a short BrickLink-style description, e.g. "Brick 2 x 4", "Plate 1 x 2", "Minifigure Head", "Wheel 14mm D. x 6mm".
- color: EXACTLY one of these BrickLink color names: ${COLOR_NAMES.join(", ")}.
- quantity: how many of that piece you can see (count carefully; if pieces overlap, give your best estimate).
- is_minifigure: true only for a complete minifigure (not loose heads, torsos or legs, which are parts).
- confidence: 0 to 1 for how sure you are of the part identity.
Combine identical pieces, including across photos. Ignore anything that is not a LEGO piece. Return a JSON array only.`;

const SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      part_number: { type: "STRING" },
      name: { type: "STRING" },
      color: { type: "STRING" },
      quantity: { type: "INTEGER" },
      is_minifigure: { type: "BOOLEAN" },
      confidence: { type: "NUMBER" },
    },
    required: ["name", "color", "quantity"],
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

/** Pulls the JSON array out of a Gemini reply, tolerating code fences and stray text. */
export function parseGeminiParts(text) {
  const cleaned = String(text ?? "").replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error("Gemini didn't return a parts list. Try a clearer photo.");
  let rows;
  try {
    rows = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new Error("Gemini's answer couldn't be read. Try again.");
  }
  if (!Array.isArray(rows)) throw new Error("Gemini didn't return a parts list.");
  return rows
    .filter((r) => r && typeof r === "object" && String(r.name || r.part_number || "").trim())
    .map((r) => ({
      part_number: String(r.part_number ?? "").trim(),
      name: String(r.name ?? "").trim(),
      color_id: parseColor(r.color),
      color_guess: String(r.color ?? "").trim(),
      qty: Math.max(1, parseInt(r.quantity, 10) || 1),
      isMinifig: r.is_minifigure === true,
      confidence: Math.min(1, Math.max(0, Number(r.confidence) || 0)),
    }));
}

export async function askGemini(images, apiKey) {
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, ...images.map((b64) => ({ inline_data: { mime_type: "image/jpeg", data: b64 } }))] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.2 },
      }),
    }
  );
  if (resp.status === 400 || resp.status === 403) throw new Error("Gemini rejected the request. Check the API key.");
  if (resp.status === 429) throw new Error("Gemini is rate limiting requests. Wait a minute and try again.");
  if (!resp.ok) throw new Error(`Gemini responded ${resp.status}.`);
  const json = await resp.json();
  const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ?? "";
  if (!text) throw new Error(json?.promptFeedback?.blockReason ? "Gemini declined to look at that photo." : "Gemini returned nothing.");
  return parseGeminiParts(text);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Attaches catalog matches to each guess. A number Rebrickable recognises is "verified"; otherwise the best text
 * matches are offered as alternatives and the row is flagged for a look. Sequential, to stay inside Rebrickable's rate limit.
 */
export async function verifyParts(guesses, rbKey, onProgress = () => {}) {
  const out = [];
  for (let i = 0; i < guesses.length; i++) {
    onProgress(i + 1, guesses.length);
    const g = guesses[i];
    let match = null;
    let alternatives = [];
    try {
      if (g.part_number) match = await lookupPart(g.part_number, rbKey);
      if (!match || g.isMinifig) {
        await sleep(200);
        alternatives = await searchParts(g.name, rbKey, 6);
      }
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw e; // bad key: stop, don't fail every row
      if (e.status === 429) {
        await sleep(1500);
      }
    }
    const best = match || alternatives[0] || null;
    out.push({
      key: `${Date.now().toString(36)}${i}`,
      type: g.isMinifig ? "M" : "P",
      item_no: best?.item_no || g.part_number,
      name: best?.name || g.name,
      img: best?.img || "",
      color_id: g.color_id,
      colorUnrecognised: !g.color_id,
      colorGuess: g.color_guess,
      qty: g.qty,
      condition: "U",
      verified: !!match,
      confidence: g.confidence,
      alternatives: alternatives.filter((a) => a.item_no !== best?.item_no),
    });
    await sleep(200);
  }
  return out;
}
