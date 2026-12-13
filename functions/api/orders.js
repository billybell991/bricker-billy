import { json } from "../_lib/env.js";
import { hasBrickLinkCreds, openOrders } from "../_lib/bricklink.js";

// GET /api/orders[?fresh=1] → { updated, truncated, orders: [{ order_id, status, buyer_name, ..., items }] }
// Your unshipped BrickLink orders (Pending through Packed), read-only. Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  try {
    return json(await openOrders(env, { fresh }));
  } catch (e) {
    return json({ error: `Couldn't read your BrickLink orders: ${e.message}` }, 502);
  }
};
