import { json } from "../_lib/env.js";
import { isAdmin } from "../_lib/metrics.js";
import { addPartLot, hasBrickLinkCreds, partLotFromRequest } from "../_lib/bricklink.js";

// POST /api/bl-add-lot { type, item_no, color_id, condition, quantity, unit_price, remarks?, merge? }
// Puts one loose-parts lot in your BrickLink store (topping up a matching lot when merge is on). Admins only; the browser
// sends the lots one at a time after a review screen.
export const onRequestPost = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can add to the BrickLink store." }, 403);
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const body = await request.json().catch(() => null);
  const parsed = partLotFromRequest(body);
  if (parsed.error) return json({ error: parsed.error }, 400);
  try {
    return json(await addPartLot(env, parsed, { merge: body.merge !== false }));
  } catch (e) {
    // Rate limiting is temporary: a distinct status lets the browser wait and retry instead of giving up.
    if (e.code === 429 || /too many requests|rate limit/i.test(e.message)) return json({ error: "BrickLink is rate limiting requests.", retry: true }, 429);
    return json({ error: `BrickLink didn't accept it: ${e.message}` }, 502);
  }
};
