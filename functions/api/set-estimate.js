import { json } from "../_lib/env.js";
import { hasBrickLinkCreds } from "../_lib/bricklink.js";
import { estimateFromInput } from "../_lib/estimator.js";

// GET /api/set-estimate?q=30637 (a set number) or ?q=0673419371766 (a box barcode) → BrickLink new, 6-month sold
// average for that set. Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  const q = new URL(request.url).searchParams.get("q") || "";
  if (!q.trim() || q.length > 30) return json({ error: "Enter a set number or scan a barcode." }, 400);
  try {
    const { estimate, error, status } = await estimateFromInput(env, q);
    return estimate ? json(estimate) : json({ error }, status);
  } catch (e) {
    return json({ error: e.message || "BrickLink lookup failed." }, 502);
  }
};
