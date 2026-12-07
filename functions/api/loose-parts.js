import { json } from "../_lib/env.js";

// The loose parts stock, shared by every device. Stored in KV as { version, list, updated, by }.
// PUT sends the version it started from; if another device saved in between, the answer is 409 with the current copy
// so the browser can merge and try again.
const KEY = "data:loose_parts";
const MAX_LOTS = 5000;

const read = async (env) => (await env.DASHBOARD_KV.get(KEY, "json")) ?? { version: 0, list: null };

export const onRequestGet = async ({ env }) => {
  const { version, list } = await read(env);
  return json({ version, list });
};

export const onRequestPut = async ({ request, env, data }) => {
  const body = await request.json().catch(() => null);
  const list = body?.list;
  if (!Array.isArray(list) || list.length > MAX_LOTS || !list.every((l) => l && typeof l === "object" && l.id && l.item_no)) {
    return json({ error: "Expected a list of lots." }, 400);
  }
  const current = await read(env);
  if (Number(body.baseVersion) !== current.version) return json({ error: "Changed on another device.", ...current }, 409);
  const version = current.version + 1;
  await env.DASHBOARD_KV.put(KEY, JSON.stringify({ version, list, updated: new Date().toISOString(), by: data.email }));
  return json({ version });
};
