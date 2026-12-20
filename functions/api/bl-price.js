import { json } from "../_lib/env.js";
import { hasBrickLinkCreds, lookupPrice } from "../_lib/bricklink.js";

// GET /api/bl-price?type=P&item_no=3001&color_id=5&condition=U → BrickLink price-guide summary. Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const q = new URL(request.url).searchParams;
  const item = {
    type: q.get("type") === "M" ? "M" : q.get("type") === "S" ? "S" : "P",
    item_no: (q.get("item_no") || "").trim(),
    color_id: parseInt(q.get("color_id"), 10) || 0,
    condition: q.get("condition") === "N" ? "N" : "U",
  };
  if (!item.item_no || item.item_no.length > 40) return json({ error: "Missing item number." }, 400);
  try {
    return json(await lookupPrice(env, item));
  } catch (e) {
    return json({ error: e.message || "BrickLink lookup failed." }, 502);
  }
};
