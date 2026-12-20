import { json } from "../_lib/env.js";
import { isAdmin } from "../_lib/metrics.js";
import { hasBrickLinkCreds, salesOrders } from "../_lib/bricklink.js";

// GET /api/sales[?fresh=1] → { updated, orders: [{ order_id, date, status, items, lots, subtotal, shipping, total, currency }] }
// Your finished BrickLink orders, money figures only (read-only). Admins only.
export const onRequestGet = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can see sales figures." }, 403);
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  try {
    return json(await salesOrders(env, { fresh }));
  } catch (e) {
    return json({ error: `Couldn't read your BrickLink sales: ${e.message}` }, 502);
  }
};
