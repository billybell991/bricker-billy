import { json } from "../_lib/env.js";
import { diffLots, recordTx } from "../_lib/txlog.js";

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
  const entry = { action: "loose-parts.save", by: data.email, baseVersion: Number(body.baseVersion), fromVersion: current.version };
  if (Number(body.baseVersion) !== current.version) {
    await recordTx(env, { ...entry, outcome: "conflict" });
    return json({ error: "Changed on another device.", ...current }, 409);
  }
  const version = current.version + 1;
  try {
    await env.DASHBOARD_KV.put(KEY, JSON.stringify({ version, list, updated: new Date().toISOString(), by: data.email }));
  } catch (e) {
    await recordTx(env, { ...entry, outcome: "error", error: e.message });
    throw e;
  }
  // The before-image is the whole previous list: restoring it (as a new version) undoes this save.
  const summary = diffLots(current.list, list);
  if (summary.added || summary.removed || summary.changed || current.list === null) {
    await recordTx(env, { ...entry, outcome: "ok", version, summary, before: current.list ?? null });
  }
  return json({ version });
};
