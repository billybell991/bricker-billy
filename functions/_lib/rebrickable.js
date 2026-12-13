import { isAdmin } from "./metrics.js";
import { json } from "./env.js";

export const RB_API = "https://rebrickable.com/api/v3/lego";
export const RB_KEY_KV = "config:rebrickable_key";

/** The Rebrickable key: a REBRICKABLE_API_KEY Pages secret if one is set, otherwise the one saved from the app. */
export async function rebrickableKey(env) {
  return env.REBRICKABLE_API_KEY || (await env.DASHBOARD_KV.get(RB_KEY_KV)) || "";
}

/** Checks a key against Rebrickable, then keeps it server-side so every browser and device can use it. Admins only. */
export async function saveRebrickableKey({ request, env, data }) {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can set the Rebrickable key." }, 403);
  const key = String((await request.json().catch(() => ({})))?.key ?? "").trim();
  if (!key) return json({ error: "Missing key." }, 400);
  const check = await fetch(`${RB_API}/colors/?page_size=1`, { headers: { Authorization: `key ${key}`, Accept: "application/json", "User-Agent": "bricker-billy-dashboard" } });
  if (check.status === 401) return json({ error: "Rebrickable rejected that key." }, 400);
  // A 403 is Rebrickable's firewall turning this server away, not a verdict on the key; browsers can still use it.
  if (!check.ok && check.status !== 403) return json({ error: `Rebrickable responded ${check.status}. Try again.` }, 502);
  await env.DASHBOARD_KV.put(RB_KEY_KV, key);
  return json({ ok: true });
}
