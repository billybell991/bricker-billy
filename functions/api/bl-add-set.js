import { json } from "../_lib/env.js";
import { isAdmin } from "../_lib/metrics.js";
import { addInventoryLot, hasBrickLinkCreds, setLotFromRequest } from "../_lib/bricklink.js";
import { recordTx } from "../_lib/txlog.js";

// POST /api/bl-add-set { set_no, condition, completeness, quantity, unit_price, description?, remarks?, stock_room? }
// Lists one set in your BrickLink store. Admins only; the browser always shows a review screen first.
export const onRequestPost = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can add to the BrickLink store." }, 403);
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const { lot, error } = setLotFromRequest(await request.json().catch(() => null));
  if (error) return json({ error }, 400);
  const entry = { action: "bricklink.add-set", by: data.email, request: lot };
  try {
    const inventoryId = await addInventoryLot(env, lot);
    await recordTx(env, { ...entry, outcome: "ok", result: { inventory_id: inventoryId }, undo: `DELETE inventories/${inventoryId}` });
    return json({ inventory_id: inventoryId, item_no: lot.item.no });
  } catch (e) {
    await recordTx(env, { ...entry, outcome: "error", error: e.message });
    return json({ error: `BrickLink didn't accept it: ${e.message}` }, 502);
  }
};
