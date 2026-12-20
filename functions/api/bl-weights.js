import { json } from "../_lib/env.js";
import { hasBrickLinkCreds, lookupItemWeight } from "../_lib/bricklink.js";

const MAX_ITEMS = 80;

// POST /api/bl-weights { items: [{ type: "P"|"M"|"S", item_no }] } → { weights: { "P|3001": 2.35 } } (grams; items BrickLink
// has no weight for are left out). Catalog weights are cached for 90 days. Signed-in users only (middleware).
export const onRequestPost = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const body = await request.json().catch(() => null);
  const wanted = new Map();
  for (const it of Array.isArray(body?.items) ? body.items : []) {
    const type = ["P", "M", "S"].includes(it?.type) ? it.type : null;
    const itemNo = String(it?.item_no ?? "").trim();
    if (type && /^[A-Za-z0-9.\-]{1,40}$/.test(itemNo)) wanted.set(`${type}|${itemNo}`, { type, item_no: itemNo });
  }
  if (wanted.size === 0) return json({ weights: {} });
  if (wanted.size > MAX_ITEMS) return json({ error: `Ask for at most ${MAX_ITEMS} items at a time.` }, 400);

  const list = [...wanted.entries()];
  const weights = {};
  let next = 0;
  let failure = "";
  const worker = async () => {
    while (next < list.length && !failure) {
      const [key, item] = list[next++];
      try {
        const grams = await lookupItemWeight(env, item);
        if (grams) weights[key] = grams;
      } catch (e) {
        failure = e.message || "BrickLink lookup failed.";
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return failure ? json({ error: failure }, 502) : json({ weights });
};
