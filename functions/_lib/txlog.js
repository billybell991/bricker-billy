// Transaction log: one KV record per change to data we can't get back from git (the shared loose-parts list and
// anything written to the BrickLink store), including failures. Records keep what's needed to undo the change:
// a before-image for KV data, or the BrickLink inventory_id and how to reverse it. Kept for 180 days.
const TX_PREFIX = "tx:";
const TX_TTL_SECONDS = 180 * 24 * 3600;

/** Best-effort: logging must never break or block the change it describes. Returns the record id, or null. */
export async function recordTx(env, entry) {
  try {
    const at = new Date().toISOString();
    const id = `${TX_PREFIX}${at}:${Math.random().toString(36).slice(2, 8)}`;
    await env.DASHBOARD_KV.put(id, JSON.stringify({ id, at, ...entry }), { expirationTtl: TX_TTL_SECONDS });
    return id;
  } catch (err) {
    console.error("recordTx failed", err);
    return null;
  }
}

// The "checked" tick is a picking aid saved on every tick, so it doesn't count as a change worth logging.
const lotText = ({ checked, ...rest }) => JSON.stringify(rest);

/** What changed between two lot lists, by lot id (ignoring the checked tick). */
export function diffLots(before, after) {
  const prev = new Map((before ?? []).map((l) => [l.id, lotText(l)]));
  const next = new Map((after ?? []).map((l) => [l.id, lotText(l)]));
  let added = 0;
  let changed = 0;
  for (const [id, text] of next) {
    if (!prev.has(id)) added++;
    else if (prev.get(id) !== text) changed++;
  }
  const removed = [...prev.keys()].filter((id) => !next.has(id)).length;
  return { before: prev.size, after: next.size, added, removed, changed };
}

/** The newest `limit` records, newest first, without their (large) before-images. */
export async function listTx(env, limit = 100) {
  const keys = [];
  let cursor;
  do {
    const page = await env.DASHBOARD_KV.list({ prefix: TX_PREFIX, cursor });
    keys.push(...page.keys.map((k) => k.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  // Keys start with an ISO timestamp, so they list oldest-first.
  const records = await Promise.all(keys.slice(-limit).reverse().map((k) => env.DASHBOARD_KV.get(k, "json")));
  return records.filter(Boolean).map(({ before, ...rest }) => ({ ...rest, hasBefore: before !== undefined }));
}

/** One full record, before-image included. Only ids in the tx: namespace can be read. */
export async function getTx(env, id) {
  if (!id?.startsWith(TX_PREFIX)) return null;
  return env.DASHBOARD_KV.get(id, "json");
}
