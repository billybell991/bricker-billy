// BrickLink API price guide, called from the server with the BL_* secrets (copied from the GitHub Actions secrets on
// every deploy). CAD, North America, 6-month sold average (the same basis as the set values), falling back to the average
// of current store listings. Results are cached in KV so the same part isn't looked up again for a week.

const API = "https://api.bricklink.com/api/store/v1";
const CURRENCY = "CAD";
const REGION = "north_america";
const ITEM_TYPES = { P: "part", M: "minifig", S: "set", G: "gear" };
const CACHE_TTL = 7 * 24 * 3600;
const EMPTY_CACHE_TTL = 24 * 3600;

const rfc3986 = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** OAuth 1.0a HMAC-SHA1 Authorization header for one request. nonce/timestamp are injectable for tests. */
export async function oauthHeader(method, url, creds, nonce = crypto.randomUUID().replace(/-/g, ""), timestamp = Math.floor(Date.now() / 1000)) {
  const u = new URL(url);
  const oauth = {
    oauth_consumer_key: creds.consumerKey,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(timestamp),
    oauth_token: creds.token,
    oauth_version: "1.0",
  };
  const params = [...u.searchParams.entries(), ...Object.entries(oauth)]
    .map(([k, v]) => [rfc3986(k), rfc3986(v)])
    .sort(([ak, av], [bk, bv]) => (ak === bk ? (av < bv ? -1 : 1) : ak < bk ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const base = [method.toUpperCase(), rfc3986(`${u.origin}${u.pathname}`), rfc3986(params)].join("&");
  const signingKey = `${rfc3986(creds.consumerSecret)}&${rfc3986(creds.tokenSecret)}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(signingKey), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(base)))));
  const fields = { ...oauth, oauth_signature: sig };
  return `OAuth realm="", ${Object.entries(fields).map(([k, v]) => `${rfc3986(k)}="${rfc3986(v)}"`).join(", ")}`;
}

export const hasBrickLinkCreds = (env) => !!(env.BL_CONSUMER_KEY && env.BL_CONSUMER_SECRET && env.BL_TOKEN && env.BL_TOKEN_SECRET);

const credsFrom = (env) => ({
  consumerKey: env.BL_CONSUMER_KEY,
  consumerSecret: env.BL_CONSUMER_SECRET,
  token: env.BL_TOKEN,
  tokenSecret: env.BL_TOKEN_SECRET,
});

/** Same key as priceKey() in src/lib/looseParts.js. */
export const priceKey = ({ type, item_no, color_id, condition }) => `${type}|${item_no}|${type === "P" ? Number(color_id) || 0 : 0}|${condition}`;

function guideUrl(item, guideType) {
  let url =
    `${API}/items/${ITEM_TYPES[item.type]}/${encodeURIComponent(item.item_no)}/price` +
    `?guide_type=${guideType}&new_or_used=${item.condition}&currency_code=${CURRENCY}&region=${REGION}`;
  if (item.type === "P" && Number(item.color_id)) url += `&color_id=${Number(item.color_id)}`;
  return url;
}

/** Summary figures from a price-guide response, or null when BrickLink reports nothing usable. */
export function parseGuide(payload) {
  if (payload?.meta?.code !== 200) return null;
  const d = payload.data || {};
  const avg = Number(d.avg_price) || 0;
  if (avg <= 0) return null;
  const round = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
  return { avg: round(avg), min: round(d.min_price), max: round(d.max_price), qty_sold: parseInt(d.unit_quantity, 10) || 0 };
}

async function getGuide(item, guideType, creds, fetchImpl) {
  const url = guideUrl(item, guideType);
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, creds), Accept: "application/json" } });
  if (resp.status === 404) return null; // no such item/color
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || (payload?.meta?.code && payload.meta.code !== 200 && payload.meta.code !== 404)) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  return parseGuide(payload);
}

/** { avg, min, max, qty_sold, source: "sold" | "stock" | "none", updated }. Throws on API/auth errors. */
export async function lookupPrice(env, item, fetchImpl = fetch) {
  const cacheKey = `price:${priceKey(item)}`;
  const cached = await env.DASHBOARD_KV.get(cacheKey, "json");
  if (cached) return cached;

  const creds = credsFrom(env);
  const updated = new Date().toISOString();
  let entry;
  const sold = await getGuide(item, "sold", creds, fetchImpl);
  if (sold) entry = { ...sold, source: "sold", updated };
  else {
    const stock = await getGuide(item, "stock", creds, fetchImpl);
    entry = stock ? { ...stock, qty_sold: 0, source: "stock", updated } : { avg: 0, min: 0, max: 0, qty_sold: 0, source: "none", updated };
  }
  await env.DASHBOARD_KV.put(cacheKey, JSON.stringify(entry), { expirationTtl: entry.source === "none" ? EMPTY_CACHE_TTL : CACHE_TTL });
  return entry;
}

const ITEM_INFO_TTL = 30 * 24 * 3600;

// BrickLink returns names with HTML entities ("Minifigure, Head &#40;Plain&#41;").
const decodeName = (s) =>
  String(s ?? "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

/** { name, image_url } for a set/gear/part, or null when BrickLink has no such item. Throws on API/auth errors. */
export async function lookupItemInfo(env, item, fetchImpl = fetch) {
  const cacheKey = `item:${item.type}|${item.item_no}`;
  const cached = await env.DASHBOARD_KV.get(cacheKey, "json");
  if (cached) return cached.missing ? null : cached;

  const url = `${API}/items/${ITEM_TYPES[item.type]}/${encodeURIComponent(item.item_no)}`;
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
  const payload = await resp.json().catch(() => null);
  if (resp.status === 404 || payload?.meta?.code === 404) {
    await env.DASHBOARD_KV.put(cacheKey, JSON.stringify({ missing: true }), { expirationTtl: EMPTY_CACHE_TTL });
    return null;
  }
  if (!resp.ok || payload?.meta?.code !== 200) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  const image = payload.data?.image_url || "";
  const info = { name: decodeName(payload.data?.name), image_url: image.startsWith("//") ? `https:${image}` : image };
  await env.DASHBOARD_KV.put(cacheKey, JSON.stringify(info), { expirationTtl: ITEM_INFO_TTL });
  return info;
}

const WEIGHT_TTL = 90 * 24 * 3600;

/** The catalog weight in grams for a part, minifigure or set, or null when BrickLink has none. Cached for 90 days. Throws on API/auth errors. */
export async function lookupItemWeight(env, item, fetchImpl = fetch) {
  const cacheKey = `weight:${item.type}|${item.item_no}`;
  const cached = await env.DASHBOARD_KV.get(cacheKey, "json");
  if (cached) return cached.grams > 0 ? cached.grams : null;

  const url = `${API}/items/${ITEM_TYPES[item.type]}/${encodeURIComponent(item.item_no)}`;
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
  const payload = await resp.json().catch(() => null);
  const missing = resp.status === 404 || payload?.meta?.code === 404;
  if (!missing && (!resp.ok || payload?.meta?.code !== 200)) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  const grams = missing ? 0 : Number(payload.data?.weight) || 0;
  await env.DASHBOARD_KV.put(cacheKey, JSON.stringify({ grams }), { expirationTtl: grams > 0 ? WEIGHT_TTL : EMPTY_CACHE_TTL });
  return grams > 0 ? grams : null;
}

/** Parts of a minifigure from a BrickLink "subsets" response: one { item_no, color_id, name, qty } per part and color. */
export function parseSubsets(payload) {
  const merged = new Map();
  addSubsets(merged, payload, 1);
  return [...merged.values()];
}

function addSubsets(merged, payload, times) {
  for (const group of payload?.data || []) {
    for (const e of group?.entries || []) {
      if (e?.item?.type !== "PART" || !e.item.no || e.is_alternate || e.is_counterpart) continue;
      const qty = (Number(e.quantity) || 0) * times;
      if (qty < 1) continue;
      const color_id = Number(e.color_id) || 0;
      const key = `${e.item.no}|${color_id}`;
      const existing = merged.get(key);
      if (existing) existing.qty += qty;
      else merged.set(key, { item_no: String(e.item.no), color_id, name: decodeName(e.item.name), qty });
    }
  }
}

// BrickLink lists a figure's torso (with its arms and hands) and its hips and legs as single assemblies such as
// 973pb0002c01 or 970c02; their numbers end in "c" and two digits.
const ASSEMBLY = /c\d{2}[a-z]?$/i;

/** One assembly's loose parts from the API, or { parts: null } when BrickLink has no breakdown (retryable when it couldn't be asked right now). */
async function lookupAssemblyParts(env, part, fetchImpl) {
  // The item's own color is tried first; if that comes back empty, the plain request
  const urls = [`${API}/items/part/${encodeURIComponent(part.item_no)}/subsets`];
  if (part.color_id) urls.unshift(`${urls[0]}?color_id=${part.color_id}`);
  let retryable = false;
  for (const url of urls) {
    try {
      const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
      const payload = await resp.json().catch(() => null);
      if (!resp.ok || payload?.meta?.code !== 200) {
        retryable ||= resp.status !== 404 && payload?.meta?.code !== 404;
        continue;
      }
      const merged = new Map();
      addSubsets(merged, payload, part.qty);
      if (merged.size > 1) return { parts: [...merged.values()] };
    } catch {
      retryable = true;
    }
  }
  return { parts: null, retryable };
}

/** Replaces torso/leg assemblies with their loose parts so a missing hand or arm can be told apart. */
async function breakDownAssemblies(env, parts, fetchImpl) {
  const merged = new Map();
  let complete = true;
  for (const part of parts) {
    const result = ASSEMBLY.test(part.item_no) ? await lookupAssemblyParts(env, part, fetchImpl) : { parts: null };
    if (result.retryable) complete = false;
    const assembly = result.parts ? { item_no: part.item_no, color_id: part.color_id, name: part.name, qty: part.qty } : null;
    for (const p of result.parts || [part]) {
      const key = `${p.item_no}|${p.color_id}`;
      const existing = merged.get(key);
      if (existing) existing.qty += p.qty;
      else merged.set(key, assembly ? { ...p, of: assembly } : { ...p }); // `of` = the assembly BrickLink sells it as
    }
  }
  return { parts: [...merged.values()], complete };
}

/** The parts a minifigure is made of, or [] when BrickLink has no breakdown for it. Throws on API/auth errors. */
export async function lookupMinifigParts(env, itemNo, fetchImpl = fetch) {
  const cacheKey = `figparts3:${itemNo.toLowerCase()}`;
  const cached = await env.DASHBOARD_KV.get(cacheKey, "json");
  if (cached) return cached;

  const url = `${API}/items/minifig/${encodeURIComponent(itemNo)}/subsets`;
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
  const payload = await resp.json().catch(() => null);
  const missing = resp.status === 404 || payload?.meta?.code === 404;
  if (!missing && (!resp.ok || payload?.meta?.code !== 200)) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  const { parts, complete } = missing ? { parts: [], complete: true } : await breakDownAssemblies(env, parseSubsets(payload), fetchImpl);
  // An assembly we couldn't ask about (rate limit, hiccup) is retried within a day instead of being cached for a month
  await env.DASHBOARD_KV.put(cacheKey, JSON.stringify(parts), { expirationTtl: parts.length && complete ? ITEM_INFO_TTL : EMPTY_CACHE_TTL });
  return parts;
}

/** Minifigures in a BrickLink "subsets" response for a set: one { item_no, name, qty } per figure. */
export function parseSetMinifigs(payload) {
  const merged = new Map();
  for (const group of payload?.data || []) {
    for (const e of group?.entries || []) {
      if (e?.item?.type !== "MINIFIG" || !e.item.no || e.is_alternate || e.is_counterpart) continue;
      const qty = Number(e.quantity) || 0;
      if (qty < 1) continue;
      const existing = merged.get(e.item.no);
      if (existing) existing.qty += qty;
      else merged.set(e.item.no, { item_no: String(e.item.no), name: decodeName(e.item.name), qty });
    }
  }
  return [...merged.values()];
}

/** The minifigures a set comes with, by BrickLink number (Rebrickable doesn't map newer figures). [] if none. */
export async function lookupSetMinifigs(env, setNo, fetchImpl = fetch) {
  const cacheKey = `setfigs:${setNo.toLowerCase()}`;
  const cached = await env.DASHBOARD_KV.get(cacheKey, "json");
  if (cached) return cached;

  const url = `${API}/items/set/${encodeURIComponent(setNo)}/subsets`;
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
  const payload = await resp.json().catch(() => null);
  const missing = resp.status === 404 || payload?.meta?.code === 404;
  if (!missing && (!resp.ok || payload?.meta?.code !== 200)) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  const figs = missing ? [] : parseSetMinifigs(payload);
  await env.DASHBOARD_KV.put(cacheKey, JSON.stringify(figs), { expirationTtl: figs.length ? ITEM_INFO_TTL : EMPTY_CACHE_TTL });
  return figs;
}

const INVENTORY_KV = "inventory:summary";
const INVENTORY_TTL = 600;
const INVENTORY_TYPES = { PART: "P", MINIFIG: "M", SET: "S" };
const MAX_IDS = 5;

/** Key for "the same item and color" in the store, regardless of condition. */
export const stockKey = ({ type, item_no, color_id }) => `${type}|${item_no}|${type === "P" ? Number(color_id) || 0 : 0}`;

/** Collapses BrickLink inventory lots into { "<stockKey>": { N, U, lots } } (all statuses, stockrooms included). */
export function summarizeInventory(lots) {
  const items = {};
  for (const lot of lots || []) {
    const type = INVENTORY_TYPES[lot?.item?.type];
    if (!type || !lot.item.no) continue;
    const key = stockKey({ type, item_no: lot.item.no, color_id: lot.color_id });
    const entry = (items[key] ??= { N: 0, U: 0, lots: 0 });
    entry[lot.new_or_used === "N" ? "N" : "U"] += Number(lot.quantity) || 0;
    entry.lots += 1;
    if (type === "S" && lot.inventory_id && (entry.ids ??= []).length < MAX_IDS) entry.ids.push(lot.inventory_id);
    const cond = lot.new_or_used === "N" ? "N" : "U";
    if (lot.remarks && !entry.remarks) entry.remarks = String(lot.remarks).slice(0, 120);
    if (lot.inventory_id && !entry.lot?.[cond]) entry.lot = { ...entry.lot, [cond]: lot.inventory_id };
  }
  return items;
}

/** Your BrickLink store's parts, minifigs and sets, summarized (sets also keep a few lot ids to link to). Cached for 10 minutes unless fresh is set. */
export async function storeInventory(env, { fresh = false } = {}, fetchImpl = fetch) {
  if (!fresh) {
    const cached = await env.DASHBOARD_KV.get(INVENTORY_KV, "json");
    if (cached) return cached;
  }
  const url = `${API}/inventories?item_type=part,minifig,set`;
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || payload?.meta?.code !== 200) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  const summary = { updated: new Date().toISOString(), items: summarizeInventory(payload.data) };
  await env.DASHBOARD_KV.put(INVENTORY_KV, JSON.stringify(summary), { expirationTtl: INVENTORY_TTL });
  return summary;
}

/** One row per store lot with the fields needed to work out where it is kept (remarks and description hold your bin tags). */
export function slimLots(lots) {
  return (lots || []).map((lot) => ({
    inventory_id: lot.inventory_id,
    type: lot.item?.type,
    item_no: lot.item?.no,
    name: lot.item?.name,
    category_id: lot.item?.category_id,
    color_id: lot.color_id,
    color_name: lot.color_name,
    qty: Number(lot.quantity) || 0,
    condition: lot.new_or_used,
    completeness: lot.completeness,
    price: lot.unit_price,
    remarks: lot.remarks || "",
    description: lot.description || "",
    stock_room: lot.is_stock_room ? lot.stock_room_id || true : false,
    created: lot.date_created || "",
  }));
}

/** Changes the price of one existing store lot. Returns the new unit price string; throws with BrickLink's message on failure. */
export async function repriceLot(env, inventoryId, unitPrice, fetchImpl = fetch) {
  const price = Number(unitPrice);
  if (!/^\d{1,12}$/.test(String(inventoryId))) throw new Error("Unknown lot.");
  if (!(price > 0 && price < 100000)) throw new Error("Enter a price above $0.");
  await blWrite(env, "PUT", `${API}/inventories/${inventoryId}`, { unit_price: price.toFixed(4) }, fetchImpl);
  return price.toFixed(4);
}

/** Every lot in your BrickLink store (read-only, never cached), slimmed down with slimLots. */
export async function storeLots(env, fetchImpl = fetch) {
  const url = `${API}/inventories?item_type=part,minifig,set`;
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || payload?.meta?.code !== 200) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  return slimLots(payload.data);
}

export const OPEN_ORDER_STATUSES = ["PENDING", "UPDATED", "PROCESSING", "READY", "PAID", "PACKED"];
const MAX_OPEN_ORDERS = 60;
const ORDERS_TTL = 120;
const ORDERS_KV = "orders:open";

/** One order with only what filling it needs (no buyer email or address). */
export function slimOrder(order, items) {
  return {
    order_id: order.order_id,
    date_ordered: order.date_ordered,
    status: String(order.status || "").toUpperCase(),
    buyer_name: order.buyer_name || "",
    total_count: Number(order.total_count) || 0,
    unique_count: Number(order.unique_count) || 0,
    grand_total: order.cost?.grand_total ?? null,
    currency: order.cost?.currency_code || "",
    items: (items || []).map((it) => ({
      inventory_id: it.inventory_id,
      type: it.item?.type,
      item_no: it.item?.no,
      name: it.item?.name,
      category_id: it.item?.category_id,
      color_id: it.color_id,
      color_name: it.color_name,
      qty: Number(it.quantity) || 0,
      condition: it.new_or_used,
      completeness: it.completeness,
      remarks: it.remarks || "",
    })),
  };
}

async function blGet(env, url, fetchImpl) {
  const resp = await fetchImpl(url, { headers: { Authorization: await oauthHeader("GET", url, credsFrom(env)), Accept: "application/json" } });
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || payload?.meta?.code !== 200) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  return payload.data;
}

/**
 * Orders you still have to deal with (received, not yet shipped, not archived), newest first, each with its items.
 * Read-only. Cached for two minutes unless fresh is set; items come from one request per order, a few at a time.
 */
export async function openOrders(env, { fresh = false } = {}, fetchImpl = fetch) {
  if (!fresh) {
    const cached = await env.DASHBOARD_KV.get(ORDERS_KV, "json");
    if (cached) return cached;
  }
  const status = OPEN_ORDER_STATUSES.map((s) => s.toLowerCase()).join(",");
  const list = (await blGet(env, `${API}/orders?direction=in&status=${status}&filed=false`, fetchImpl)) || [];
  const orders = list.sort((a, b) => String(b.date_ordered).localeCompare(String(a.date_ordered))).slice(0, MAX_OPEN_ORDERS);
  const out = new Array(orders.length);
  let next = 0;
  const worker = async () => {
    while (next < orders.length) {
      const i = next++;
      const batches = await blGet(env, `${API}/orders/${orders[i].order_id}/items`, fetchImpl);
      out[i] = slimOrder(orders[i], (batches || []).flat());
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, orders.length) }, worker));
  const result = { updated: new Date().toISOString(), truncated: list.length > MAX_OPEN_ORDERS, orders: out };
  await env.DASHBOARD_KV.put(ORDERS_KV, JSON.stringify(result), { expirationTtl: ORDERS_TTL });
  return result;
}

const COMPLETENESS = new Set(["S", "C", "B"]);

/** The buyer's messages on one order, oldest first. Text only, trimmed. Read-only: BrickLink's API can't send replies. */
export function slimMessages(list) {
  return (list || [])
    .map((m) => ({ from: String(m.from ?? ""), to: String(m.to ?? ""), subject: String(m.subject ?? "").slice(0, 200), body: String(m.body ?? "").slice(0, 3000), date: m.dateSent || "" }))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

export async function orderMessages(env, orderId, fetchImpl = fetch) {
  if (!/^\d{1,12}$/.test(String(orderId))) throw new Error("Unknown order.");
  return slimMessages(await blGet(env, `${API}/orders/${orderId}/messages`, fetchImpl));
}

export const SALE_STATUSES = ["SHIPPED", "RECEIVED", "COMPLETED"];
const SALES_TTL = 3600;
const SALES_KV = "orders:sales";

/** One finished order with its money figures only (no buyer details). Uses the store-currency display amounts when BrickLink gives them. */
export function slimSale(order) {
  const cost = order.disp_cost || order.cost || {};
  const n = (v) => Number(v) || 0;
  return {
    order_id: order.order_id,
    date: order.date_ordered,
    status: String(order.status || "").toUpperCase(),
    items: n(order.total_count),
    lots: n(order.unique_count),
    subtotal: n(cost.subtotal),
    shipping: n(cost.shipping),
    total: n(cost.final_total || cost.grand_total),
    currency: cost.currency_code || "",
  };
}

/**
 * Shipped, received and completed orders (all time), money figures only. BrickLink doesn't say whether the default
 * list includes filed orders, so both are asked for and merged. Cached for an hour unless fresh is set.
 */
export async function salesOrders(env, { fresh = false } = {}, fetchImpl = fetch) {
  if (!fresh) {
    const cached = await env.DASHBOARD_KV.get(SALES_KV, "json");
    if (cached) return cached;
  }
  const status = SALE_STATUSES.map((s) => s.toLowerCase()).join(",");
  const seen = new Map();
  for (const filed of ["false", "true"]) {
    for (const order of (await blGet(env, `${API}/orders?direction=in&status=${status}&filed=${filed}`, fetchImpl)) || []) {
      seen.set(order.order_id, slimSale(order));
    }
  }
  const result = { updated: new Date().toISOString(), orders: [...seen.values()].sort((a, b) => String(b.date).localeCompare(String(a.date))) };
  await env.DASHBOARD_KV.put(SALES_KV, JSON.stringify(result), { expirationTtl: SALES_TTL });
  return result;
}
const clip = (s, n) => String(s ?? "").trim().slice(0, n);

/** Checks and normalizes a "list this set" request. Returns { lot } or { error }. */
export function setLotFromRequest(body) {
  const setNo = clip(body?.set_no, 30);
  if (!/^[A-Za-z0-9]+(-\d+)?$/.test(setNo)) return { error: "That doesn't look like a set number." };
  const quantity = parseInt(body.quantity, 10);
  if (!(quantity >= 1 && quantity <= 99)) return { error: "Quantity must be 1 to 99." };
  const price = Number(body.unit_price);
  if (!(price > 0 && price < 100000)) return { error: "Enter a price above $0." };
  const condition = body.condition === "U" ? "U" : body.condition === "N" ? "N" : null;
  if (!condition) return { error: "Pick New or Used." };
  const completeness = COMPLETENESS.has(body.completeness) ? body.completeness : null;
  if (!completeness || (completeness === "S" && condition === "U")) return { error: "Pick how complete the set is (sealed only applies to new)." };
  const stockRoom = body.stock_room === true;
  return {
    lot: {
      item: { no: /-\d+$/.test(setNo) ? setNo : `${setNo}-1`, type: "SET" },
      color_id: 0,
      quantity,
      unit_price: price.toFixed(4),
      new_or_used: condition,
      completeness,
      description: clip(body.description, 255),
      remarks: clip(body.remarks, 255),
      is_retain: false,
      is_stock_room: stockRoom,
      ...(stockRoom ? { stock_room_id: "A" } : {}),
    },
  };
}

/** Creates one lot in your BrickLink store. Returns the new inventory_id; throws with BrickLink's message on failure. */
export async function addInventoryLot(env, lot, fetchImpl = fetch) {
  const url = `${API}/inventories`;
  const resp = await fetchImpl(url, {
    method: "POST",
    headers: { Authorization: await oauthHeader("POST", url, credsFrom(env)), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(lot),
  });
  const payload = await resp.json().catch(() => null);
  const code = payload?.meta?.code;
  if (!resp.ok || (code !== 200 && code !== 201) || !payload?.data?.inventory_id) {
    throw new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`);
  }
  await env.DASHBOARD_KV.delete?.(INVENTORY_KV); // the next store check must include the new lot
  return payload.data.inventory_id;
}

const LOT_TYPES = { P: "PART", M: "MINIFIG" };

/** Checks and normalizes one loose-parts lot. Returns { lot, key, condition } or { error }. */
export function partLotFromRequest(body) {
  const type = body?.type === "M" ? "M" : body?.type === "P" ? "P" : null;
  if (!type) return { error: "Unknown item type." };
  const itemNo = clip(body.item_no, 40);
  if (!/^[A-Za-z0-9.\-]+$/.test(itemNo)) return { error: "That doesn't look like a part number." };
  const colorId = type === "P" ? parseInt(body.color_id, 10) || 0 : 0;
  if (type === "P" && !colorId) return { error: "Pick a color first." };
  const quantity = parseInt(body.quantity, 10);
  if (!(quantity >= 1 && quantity <= 9999)) return { error: "Quantity must be 1 to 9999." };
  const condition = body.condition === "N" ? "N" : body.condition === "U" ? "U" : null;
  if (!condition) return { error: "Pick New or Used." };
  const price = Number(body.unit_price);
  return {
    key: stockKey({ type, item_no: itemNo, color_id: colorId }),
    condition,
    quantity,
    lot: {
      item: { no: itemNo, type: LOT_TYPES[type] },
      color_id: colorId,
      quantity,
      unit_price: price > 0 && price < 100000 ? price.toFixed(4) : null,
      new_or_used: condition,
      description: clip(body.description, 255),
      remarks: clip(body.remarks, 255),
      is_retain: false,
      is_stock_room: false,
    },
  };
}

async function blWrite(env, method, url, body, fetchImpl) {
  const resp = await fetchImpl(url, {
    method,
    headers: { Authorization: await oauthHeader(method, url, credsFrom(env)), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await resp.json().catch(() => null);
  const code = payload?.meta?.code;
  if (!resp.ok || (code !== 200 && code !== 201)) {
    throw Object.assign(new Error(payload?.meta?.description || payload?.meta?.message || `BrickLink responded ${resp.status}`), { code: code || resp.status });
  }
  return payload.data;
}

/** Keeps the cached store summary in step with a lot just added, so the next part in a batch sees it. */
async function rememberLot(env, key, condition, inventoryId, quantity) {
  const summary = await env.DASHBOARD_KV.get(INVENTORY_KV, "json");
  if (!summary) return;
  const entry = (summary.items[key] ??= { N: 0, U: 0, lots: 0 });
  entry[condition] += quantity;
  if (!entry.lot?.[condition]) {
    entry.lot = { ...entry.lot, [condition]: inventoryId };
    entry.lots += 1;
  }
  await env.DASHBOARD_KV.put(INVENTORY_KV, JSON.stringify(summary), { expirationTtl: INVENTORY_TTL });
}

/**
 * Puts one loose-parts lot in the store. With merge, an existing lot of the same part/color/condition gets its quantity
 * raised (its price is left alone); otherwise, or if that lot has gone, a new lot is created at unit_price.
 * Returns { action: "merged" | "created", inventory_id }.
 */
export async function addPartLot(env, { lot, key, condition, quantity }, { merge = true } = {}, fetchImpl = fetch) {
  if (merge) {
    const existing = (await storeInventory(env, {}, fetchImpl)).items?.[key]?.lot?.[condition];
    if (existing) {
      try {
        await blWrite(env, "PUT", `${API}/inventories/${existing}`, { quantity: `+${quantity}` }, fetchImpl);
        await rememberLot(env, key, condition, existing, quantity);
        return { action: "merged", inventory_id: existing };
      } catch (e) {
        if (e.code !== 404) throw e; // the lot sold out or was deleted since: create a new one below
      }
    }
  }
  if (!lot.unit_price) throw new Error("No price: type one in first.");
  const data = await blWrite(env, "POST", `${API}/inventories`, lot, fetchImpl);
  if (!data?.inventory_id) throw new Error("BrickLink didn't return the new lot.");
  await rememberLot(env, key, condition, data.inventory_id, quantity);
  return { action: "created", inventory_id: data.inventory_id };
}
