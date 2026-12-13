import { json } from "../_lib/env.js";
import { isAdmin } from "../_lib/metrics.js";
import { addPartLot, hasBrickLinkCreds, partLotFromRequest } from "../_lib/bricklink.js";
import { recordTx } from "../_lib/txlog.js";

// POST /api/bl-add-lot { type, item_no, color_id, condition, quantity, unit_price, description?, remarks?, merge? }
// Puts one loose-parts lot in your BrickLink store (topping up a matching lot when merge is on). Admins only; the browser
// sends the lots one at a time after a review screen.
export const onRequestPost = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can add to the BrickLink store." }, 403);
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const body = await request.json().catch(() => null);
  const parsed = partLotFromRequest(body);
  if (parsed.error) return json({ error: parsed.error }, 400);
  const merge = body.merge !== false;
  const entry = { action: "bricklink.add-lot", by: data.email, request: { key: parsed.key, condition: parsed.condition, quantity: parsed.quantity, unit_price: parsed.lot.unit_price, merge } };
  try {
    const result = await addPartLot(env, parsed, { merge });
    // To undo: a merge raised an existing lot's quantity; a create made a new lot.
    const undo = result.action === "merged" ? `PUT inventories/${result.inventory_id} quantity -${parsed.quantity}` : `DELETE inventories/${result.inventory_id}`;
    await recordTx(env, { ...entry, outcome: "ok", result, undo });
    return json(result);
  } catch (e) {
    // Rate limiting is temporary: a distinct status lets the browser wait and retry instead of giving up.
    if (e.code === 429 || /too many requests|rate limit/i.test(e.message)) {
      await recordTx(env, { ...entry, outcome: "rate_limited", error: e.message });
      return json({ error: "BrickLink is rate limiting requests.", retry: true }, 429);
    }
    await recordTx(env, { ...entry, outcome: "error", error: e.message });
    return json({ error: `BrickLink didn't accept it: ${e.message}` }, 502);
  }
};
