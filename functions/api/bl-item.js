import { json } from "../_lib/env.js";
import { hasBrickLinkCreds, lookupItemInfo } from "../_lib/bricklink.js";

// GET /api/bl-item?type=P|M&item_no=3001 → { name } from the BrickLink catalog; 404 when there is no such item.
// Used to confirm a part or minifigure number typed by hand. Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const q = new URL(request.url).searchParams;
  const type = q.get("type") === "M" ? "M" : "P";
  const itemNo = (q.get("item_no") || "").trim();
  if (!/^[A-Za-z0-9.\-]{1,40}$/.test(itemNo)) return json({ error: "That doesn't look like a part number." }, 400);
  try {
    const info = await lookupItemInfo(env, { type, item_no: itemNo });
    return info ? json({ name: info.name }) : json({ error: `BrickLink has no ${type === "M" ? "minifigure" : "part"} ${itemNo}.` }, 404);
  } catch (e) {
    return json({ error: e.message || "BrickLink lookup failed." }, 502);
  }
};
