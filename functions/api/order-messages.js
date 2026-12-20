import { json } from "../_lib/env.js";
import { isAdmin } from "../_lib/metrics.js";
import { hasBrickLinkCreds, orderMessages } from "../_lib/bricklink.js";

// GET /api/order-messages?id=1234 → { messages: [{ from, to, subject, body, date }] } (read-only). Admins only:
// buyers sometimes put their address in a message.
export const onRequestGet = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can read buyer messages." }, 403);
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  try {
    return json({ messages: await orderMessages(env, new URL(request.url).searchParams.get("id")) });
  } catch (e) {
    return json({ error: `Couldn't read the messages: ${e.message}` }, 502);
  }
};
