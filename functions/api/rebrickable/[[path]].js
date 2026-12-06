import { json } from "../../_lib/env.js";
import { RB_API, rebrickableKey } from "../../_lib/rebrickable.js";

const PREFIX = "/api/rebrickable";

// Read-only pass-through to Rebrickable's LEGO catalog with the server's key. Signed-in users only (middleware).
export const onRequestGet = async ({ request, env }) => {
  const url = new URL(request.url);
  const path = url.pathname.slice(PREFIX.length);
  if (!path.startsWith("/") || path.includes("..")) return json({ error: "Bad path." }, 400);

  const key = await rebrickableKey(env);
  if (!key) return json({ error: "The Rebrickable key isn't set up yet.", needsKey: true }, 503);

  const resp = await fetch(`${RB_API}${path}${url.search}`, { headers: { Authorization: `key ${key}`, Accept: "application/json" } });
  return new Response(resp.body, {
    status: resp.status,
    headers: { "Content-Type": resp.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
  });
};
