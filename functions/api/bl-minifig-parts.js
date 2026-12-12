import { json } from "../_lib/env.js";
import { hasBrickLinkCreds, lookupMinifigParts } from "../_lib/bricklink.js";

// GET /api/bl-minifig-parts?item_no=sw0001 → { parts: [{ item_no, color_id, name, qty }] } for one minifigure (per
// figure). An empty list means BrickLink has no breakdown for it. Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const itemNo = (new URL(request.url).searchParams.get("item_no") || "").trim();
  if (!/^[A-Za-z0-9.\-]{1,40}$/.test(itemNo)) return json({ error: "That doesn't look like a minifigure number." }, 400);
  try {
    return json({ parts: await lookupMinifigParts(env, itemNo) });
  } catch (e) {
    return json({ error: e.message || "BrickLink lookup failed." }, 502);
  }
};
