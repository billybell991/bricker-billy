import { json } from "../_lib/env.js";
import { isAdmin } from "../_lib/metrics.js";
import { hasBrickLinkCreds, repriceLot } from "../_lib/bricklink.js";
import { recordTx } from "../_lib/txlog.js";

// POST /api/bl-reprice { inventory_id, unit_price, was? } → changes the price of one lot in your BrickLink store. Admins only.
// `was` is the price the browser showed, kept in the log so the change can be undone.
export const onRequestPost = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can change prices in the BrickLink store." }, 403);
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const body = await request.json().catch(() => null);
  const entry = { action: "bricklink.reprice", by: data.email, request: { inventory_id: body?.inventory_id, unit_price: body?.unit_price, was: body?.was } };
  try {
    const price = await repriceLot(env, body?.inventory_id, body?.unit_price);
    await recordTx(env, { ...entry, outcome: "ok", result: { unit_price: price }, undo: `PUT inventories/${body.inventory_id} unit_price=${body.was ?? "?"}` });
    return json({ inventory_id: body.inventory_id, unit_price: price });
  } catch (e) {
    await recordTx(env, { ...entry, outcome: "error", error: e.message });
    return json({ error: `BrickLink didn't accept it: ${e.message}` }, 502);
  }
};
