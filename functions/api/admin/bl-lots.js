import { json } from "../../_lib/env.js";
import { isAdmin } from "../../_lib/metrics.js";
import { hasBrickLinkCreds, storeLots } from "../../_lib/bricklink.js";

// GET /api/admin/bl-lots → every lot in your BrickLink store with its remarks and description (read-only). Admins only.
// Add ?download=1 to save it as bl-lots.json.
export const onRequestGet = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Forbidden" }, 403);
  if (!hasBrickLinkCreds(env)) return json({ error: "BrickLink isn't set up on the server." }, 503);
  try {
    const lots = await storeLots(env);
    const res = json({ generatedAt: new Date().toISOString(), count: lots.length, lots });
    if (new URL(request.url).searchParams.get("download") === "1") {
      res.headers.set("Content-Disposition", 'attachment; filename="bl-lots.json"');
    }
    return res;
  } catch (e) {
    return json({ error: `Couldn't read your BrickLink store: ${e.message}` }, 502);
  }
};
