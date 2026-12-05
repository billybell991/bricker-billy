import { json } from "../../_lib/env.js";
import { isAdmin } from "../../_lib/metrics.js";

const RECENT_EVENTS = 50;

async function listAll(kv, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    keys.push(...page.keys.map((k) => k.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

/** Who has signed in, when, and from where. Admins only. */
export const onRequestGet = async ({ env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Forbidden" }, 403);

  const readAll = async (prefix) =>
    (await Promise.all((await listAll(env.DASHBOARD_KV, prefix)).map((key) => env.DASHBOARD_KV.get(key, "json")))).filter(Boolean);

  const users = (await readAll("user:")).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  // Event keys start with an ISO timestamp, so they list oldest-first; show the newest first.
  const events = (await readAll("event:")).sort((a, b) => b.at.localeCompare(a.at)).slice(0, RECENT_EVENTS);
  const denied = events.filter((e) => e.type === "denied").length;

  return json({ generatedAt: new Date().toISOString(), users, events, deniedRecent: denied });
};
