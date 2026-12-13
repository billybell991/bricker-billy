import { json } from "../_lib/env.js";
import { hasBrickLinkCreds, lookupSetMinifigs } from "../_lib/bricklink.js";

// GET /api/bl-set-minifigs?set_no=75336-1 → { minifigs: [{ item_no, name, qty }] }: the figures that come with a set,
// by BrickLink number. An empty list means BrickLink lists none. Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const setNo = (new URL(request.url).searchParams.get("set_no") || "").trim();
  if (!/^[A-Za-z0-9.\-]{1,40}$/.test(setNo)) return json({ error: "That doesn't look like a set number." }, 400);
  try {
    return json({ minifigs: await lookupSetMinifigs(env, setNo) });
  } catch (e) {
    return json({ error: e.message || "BrickLink lookup failed." }, 502);
  }
};
