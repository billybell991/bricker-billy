import { json } from "../_lib/env.js";
import { hasBrickLinkCreds, storeInventory } from "../_lib/bricklink.js";

// GET /api/bl-inventory[?fresh=1] → { updated, items: { "P|3001|5": { N, U, lots } } } for your BrickLink store.
// Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  try {
    return json(await storeInventory(env, { fresh }));
  } catch (e) {
    return json({ error: `Couldn't read your BrickLink store: ${e.message}` }, 502);
  }
};
