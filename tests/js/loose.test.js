import { afterEach, describe, expect, it, vi } from "vitest";
import { mergeRows, parseDetections, parseFigureCheck, toRow } from "../../src/lib/identify.js";
import { onRequestPost as geminiProxy } from "../../functions/api/gemini.js";
import { onRequestGet as rebrickableProxy } from "../../functions/api/rebrickable/[[path]].js";
import { onRequestGet as getRbKey, onRequestPost as saveRbKey } from "../../functions/api/settings/rebrickable-key.js";
import { addPartLot, lookupPrice, oauthHeader, partLotFromRequest, setLotFromRequest, storeInventory, summarizeInventory } from "../../functions/_lib/bricklink.js";
import { onRequestPost as addSet } from "../../functions/api/bl-add-set.js";
import { onRequestPost as addLot } from "../../functions/api/bl-add-lot.js";
import { onRequestGet as getLoose, onRequestPut as putLoose } from "../../functions/api/loose-parts.js";
import { onRequestGet as getItem } from "../../functions/api/bl-item.js";
import {
  addLots,
  binTagsFor,
  buildStoreXml,
  collectionSummary,
  createLot,
  looseCounts,
  looseKey,
  lotPrice,
  mergeLooseParts,
  moveLots,
  offerRemarks,
  partOutLots,
  priceKey,
  sanitizeLooseParts,
  stockTotals,
} from "../../src/lib/looseParts.js";
import { listPrice } from "../../src/lib/pricing.js";
import { fetchLivePrice } from "../../src/lib/blPrice.js";

const prices = {
  "P|3001|5|U": { avg: 0.2, source: "sold", qty_sold: 40 },
  "P|3023|11|U": { avg: 0.1, source: "stock", qty_sold: 0 },
  "P|3024|1|U": { avg: 0, source: "none" },
};

const lot = (over = {}) => createLot({ type: "P", item_no: "3001", color_id: 5, qty: 10, condition: "U", ...over });

describe("finding pieces (Gemini boxes)", () => {
  it("turns [ymin, xmin, ymax, xmax] on 0-1000 into fractions, fixing swapped corners and clamping", () => {
    const [d] = parseDetections('```json\n[{"box_2d":[600,900,200,1200],"label":"bar","kind":"part"}]\n```');
    expect(d).toEqual({ box: { top: 0.2, left: 0.9, bottom: 0.6, right: 1 }, label: "bar", isMinifig: false });
  });

  it("drops malformed and zero-size boxes, and rejects text with no list", () => {
    const text = JSON.stringify([{ box_2d: [1, 2, 3] }, { box_2d: [100, 100, 101, 400] }, { box_2d: [0, 0, 500, 500], kind: "minifig" }]);
    expect(parseDetections(text)).toMatchObject([{ isMinifig: true }]);
    expect(() => parseDetections("I can't see any pieces")).toThrow();
  });
});

describe("checking a minifigure's parts against the photo", () => {
  it("maps Gemini's 1-based verdicts onto parts and treats anything skipped or invalid as unsure", () => {
    const text = JSON.stringify([
      { n: 1, status: "present", reason: "black torso" },
      { n: 2, status: "missing" },
      { n: 3, status: "banana" },
      { n: 9, status: "present" },
    ]);
    expect(parseFigureCheck(text, 4)).toEqual({
      0: { status: "present", reason: "black torso" },
      1: { status: "missing", reason: "" },
      2: { status: "unsure", reason: "" },
      3: { status: "unsure", reason: "" },
    });
    expect(() => parseFigureCheck("no idea", 2)).toThrow();
  });
});

describe("Brickognize matches", () => {
  const result = {
    items: [
      { id: "63965", name: "Bar 6L with Stop Ring", img_url: "a.webp", type: "part", score: 0.89 },
      { id: "87994", name: "Bar 3L", img_url: "b.webp", type: "part", score: 0.6 },
    ],
    colors: [{ id: "86", name: "Light Bluish Gray", score: 0.7 }],
  };

  it("uses the best match and keeps the rest as alternatives, with its BrickLink color", () => {
    const row = toRow(result, { isMinifig: false, label: "bar", crop: "data:x" }, "k");
    expect(row).toMatchObject({ type: "P", item_no: "63965", color_id: 86, score: 0.89, crop: "data:x" });
    expect(row.alternatives.map((a) => a.item_no)).toEqual(["87994"]);
  });

  it("returns nothing when there's no match, and treats figures as minifigs", () => {
    expect(toRow({ items: [] }, { isMinifig: false }, "k")).toBeNull();
    expect(toRow({ items: [{ id: "sw0268", type: "fig", score: 0.8 }] }, { isMinifig: true }, "k").type).toBe("M");
  });

  it("merges the same item and color within a photo, and keeps the highest count and best match across angles", () => {
    const at = (key, photo, score, color_id = 5) => ({ ...toRow(result, { isMinifig: false }, key), photo, score, color_id });
    const rows = [at("a", 0, 0.7), at("b", 0, 0.7), at("c", 1, 0.9), at("d", 1, 0.9), at("e", 1, 0.9), at("f", 0, 0.8, 11)];
    const merged = mergeRows(rows);
    expect(merged.map((r) => r.qty)).toEqual([3, 1]);
    expect(merged[0]).toMatchObject({ score: 0.9, key: "c" });
  });

  it("adds counts across photos when each photo shows different pieces", () => {
    const at = (key, photo, score) => ({ ...toRow(result, { isMinifig: false }, key), photo, score, color_id: 5 });
    const merged = mergeRows([at("a", 0, 0.7), at("b", 0, 0.7), at("c", 1, 0.9), at("d", 1, 0.9), at("e", 1, 0.9)], { separate: true });
    expect(merged.map((r) => r.qty)).toEqual([5]);
    expect(merged[0]).toMatchObject({ score: 0.9, key: "c" });
  });
});

describe("loose parts stock", () => {
  it("merges lots with the same part, color and condition, but keeps conditions apart", () => {
    const stock = addLots([lot({ qty: 10 })], [lot({ qty: 5 }), lot({ qty: 2, condition: "N" })]);
    expect(stock).toHaveLength(2);
    expect(stock.find((l) => l.condition === "U").qty).toBe(15);
  });

  it("keeps a lot with its own buyer remark or price apart from plain stock of the same part", () => {
    const stock = addLots([lot({ qty: 10 })], [lot({ qty: 1, description: "Faint bite marks" }), lot({ qty: 1, price: 4 })]);
    expect(stock).toHaveLength(3);
    // identical remark and no price of its own still folds in
    expect(addLots(stock, [lot({ qty: 2, description: "Faint bite marks" })]).find((l) => l.description).qty).toBe(3);
    // a private note doesn't split lots; it is kept when the existing lot has none
    const noted = addLots([lot({ qty: 1 })], [lot({ qty: 1, note: "Special Pieces" })]);
    expect(noted).toHaveLength(1);
    expect(noted[0]).toMatchObject({ qty: 2, note: "Special Pieces" });
  });

  it("does not modify the stock passed in", () => {
    const original = [lot({ qty: 10 })];
    addLots(original, [lot({ qty: 5 })]);
    expect(original[0].qty).toBe(10);
  });

  it("builds the same price key the pricing script uses (minifigs ignore color)", () => {
    expect(priceKey(lot())).toBe("P|3001|5|U");
    expect(priceKey(createLot({ type: "M", item_no: "sw0083", color_id: 9, condition: "N" }))).toBe("M|sw0083|0|N");
  });

  it("survives save and reload, dropping malformed rows", () => {
    const saved = JSON.parse(JSON.stringify([lot({ note: "bag 1" }), { id: "x" }, null]));
    const loaded = sanitizeLooseParts(saved);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({ item_no: "3001", note: "bag 1" });
    expect(sanitizeLooseParts(JSON.parse(JSON.stringify([lot({ description: "Faint bite marks" })])))[0].description).toBe("Faint bite marks");
  });
});

describe("loose part pricing", () => {
  it("lists at 90% of the average sold price, or the stock average when nothing sold", () => {
    expect(lotPrice(lot(), prices)).toMatchObject({ price: 0.18, source: "sold" });
    expect(lotPrice(lot({ item_no: "3023", color_id: 11 }), prices)).toMatchObject({ price: 0.09, source: "stock" });
  });

  it("uses a manual price over the automatic one", () => {
    expect(lotPrice(lot({ price: 0.5 }), prices)).toEqual({ price: 0.5, source: "manual" });
  });

  it("flags parts that are still waiting for a price, or that BrickLink has no data for", () => {
    expect(lotPrice(lot({ item_no: "9999" }), prices).source).toBe("pending");
    expect(lotPrice(lot({ item_no: "3024", color_id: 1 }), prices)).toMatchObject({ price: 0, source: "none" });
  });

  it("never rounds a real price down to zero", () => {
    expect(listPrice(0.004)).toBe(0.01);
    expect(listPrice(0)).toBe(0);
    expect(listPrice(130.17)).toBe(117.15);
  });

  it("totals pieces and value, counting unpriced lots separately", () => {
    const stock = [lot({ qty: 10 }), lot({ item_no: "9999", qty: 4 })];
    expect(stockTotals(stock, prices)).toEqual({ lots: 2, pieces: 14, value: 1.8, unpriced: 1 });
  });
});

describe("BrickLink store upload XML", () => {
  it("lists priced lots with condition, quantity and price, and skips unpriced ones", () => {
    const stock = [lot({ note: "bag & box" }), lot({ item_no: "9999" }), createLot({ type: "M", item_no: "sw0083", condition: "N", qty: 1, price: 4.5 })];
    const { xml, count, skipped } = buildStoreXml(stock, prices);
    expect({ count, skipped }).toEqual({ count: 2, skipped: 1 });
    expect(xml).toContain("<ITEMTYPE>P</ITEMTYPE>");
    expect(xml).toContain("<COLOR>5</COLOR>");
    expect(xml).toContain("<CONDITION>U</CONDITION>");
    expect(xml).toContain("<QTY>10</QTY>");
    expect(xml).toContain("<PRICE>0.18</PRICE>");
    expect(xml).toContain("<REMARKS>bag &amp; box</REMARKS>");
    expect(xml).not.toContain("9999");
    // minifigs have no color element
    const fig = xml.split("<ITEM>").find((s) => s.includes("sw0083"));
    expect(fig).not.toContain("<COLOR>");
    expect(fig).toContain("<PRICE>4.50</PRICE>");
  });
});

describe("Gemini proxy", () => {
  afterEach(() => vi.unstubAllGlobals());
  const post = (body) => new Request("https://x/api/gemini", { method: "POST", body: JSON.stringify(body) });

  it("sends the server's key in a header, never the URL", async () => {
    const fetchMock = vi.fn(async () => new Response('{"candidates":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const resp = await geminiProxy({ request: post({ contents: [{ parts: [{ text: "hi" }] }] }), env: { GEMINI_API_KEY: "server-key" } });
    expect(resp.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain("server-key");
    expect(init.headers["x-goog-api-key"]).toBe("server-key");
    expect(JSON.parse(init.body).contents[0].parts[0].text).toBe("hi");
  });

  it("retries without thinkingConfig when the model refuses it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":{"message":"thinking budget not supported"}}', { status: 400 }))
      .mockResolvedValueOnce(new Response('{"candidates":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const generationConfig = { temperature: 0.2, thinkingConfig: { thinkingBudget: 0 } };
    const resp = await geminiProxy({ request: post({ contents: [{ parts: [] }], generationConfig }), env: { GEMINI_API_KEY: "k" } });
    expect(resp.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).generationConfig).toEqual({ temperature: 0.2 });
    expect(fetchMock.mock.calls[0][0]).toContain("gemini-3.8-flash");
  });

  it("falls back to the next model when the first is overloaded", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":{"message":"high demand"}}', { status: 503 }))
      .mockResolvedValueOnce(new Response('{"candidates":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const resp = await geminiProxy({ request: post({ contents: [{ parts: [] }] }), env: { GEMINI_API_KEY: "k" } });
    expect(resp.status).toBe(200);
    expect(fetchMock.mock.calls.map(([url]) => url.match(/models\/([^:]+):/)[1])).toEqual(["gemini-3.8-flash", "gemini-3.6-flash"]);
  });

  it("answers 503 when the key isn't configured, without calling Gemini", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const resp = await geminiProxy({ request: post({ contents: [] }), env: {} });
    expect(resp.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a body without contents", async () => {
    const resp = await geminiProxy({ request: post({ prompt: "x" }), env: { GEMINI_API_KEY: "k" } });
    expect(resp.status).toBe(400);
  });
});

describe("Rebrickable proxy", () => {
  afterEach(() => vi.unstubAllGlobals());
  const kv = (initial = {}) => {
    const store = new Map(Object.entries(initial));
    return { store, get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) };
  };
  const ok = () => new Response('{"results":[]}', { status: 200 });

  it("forwards the path and query with the key saved from the app", async () => {
    const fetchMock = vi.fn(async () => ok());
    vi.stubGlobal("fetch", fetchMock);
    const request = new Request("https://x/api/rebrickable/sets/10270-1/parts/?page=2&page_size=1000");
    const resp = await rebrickableProxy({ request, env: { DASHBOARD_KV: kv({ "config:rebrickable_key": "kv-key" }) } });
    expect(resp.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://rebrickable.com/api/v3/lego/sets/10270-1/parts/?page=2&page_size=1000");
    expect(init.headers.Authorization).toBe("key kv-key");
  });

  it("reports what Rebrickable answered when it refuses a request", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"detail":"Invalid token."}', { status: 401 })));
    const resp = await rebrickableProxy({ request: new Request("https://x/api/rebrickable/sets/1-1/"), env: { DASHBOARD_KV: kv({ "config:rebrickable_key": "k" }) } });
    expect(resp.status).toBe(401);
    expect((await resp.json()).detail).toContain("Invalid token.");
  });

  it("asks for a key when none is stored", async () => {
    const resp = await rebrickableProxy({ request: new Request("https://x/api/rebrickable/parts/3001/"), env: { DASHBOARD_KV: kv() } });
    expect(resp.status).toBe(503);
    expect((await resp.json()).needsKey).toBe(true);
  });

  const saveReq = (key) => new Request("https://x/api/settings/rebrickable-key", { method: "POST", body: JSON.stringify({ key }) });
  const adminEnv = (store) => ({ ADMIN_EMAILS: "owner@example.com", DASHBOARD_KV: store });

  it("saves a key Rebrickable accepts", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok()));
    const store = kv();
    const resp = await saveRbKey({ request: saveReq(" good "), env: adminEnv(store), data: { email: "owner@example.com" } });
    expect(resp.status).toBe(200);
    expect(store.store.get("config:rebrickable_key")).toBe("good");
  });

  it("hands the saved key to signed-in browsers, and saves a key even when Rebrickable's firewall blocks the server", async () => {
    const store = kv({ "config:rebrickable_key": "kv-key" });
    expect(await (await getRbKey({ env: { DASHBOARD_KV: store } })).json()).toEqual({ key: "kv-key" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html></html>", { status: 403 })));
    const resp = await saveRbKey({ request: saveReq("new"), env: adminEnv(store), data: { email: "owner@example.com" } });
    expect(resp.status).toBe(200);
    expect(store.store.get("config:rebrickable_key")).toBe("new");
  });

  it("refuses a key Rebrickable rejects, and non-admins", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    const store = kv();
    expect((await saveRbKey({ request: saveReq("bad"), env: adminEnv(store), data: { email: "owner@example.com" } })).status).toBe(400);
    expect((await saveRbKey({ request: saveReq("good"), env: adminEnv(store), data: { email: "guest@example.com" } })).status).toBe(403);
    expect(store.store.size).toBe(0);
  });
});

describe("BrickLink live prices", () => {
  it("signs requests per OAuth 1.0a (Twitter's published example)", async () => {
    const url = `https://api.twitter.com/1.1/statuses/update.json?include_entities=true&status=${encodeURIComponent("Hello Ladies + Gentlemen, a signed OAuth request!")}`;
    const header = await oauthHeader(
      "POST",
      url,
      {
        consumerKey: "xvz1evFS4wEEPTGEFPHBog",
        consumerSecret: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw",
        token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb",
        tokenSecret: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE",
      },
      "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
      1318622958
    );
    expect(header).toContain('oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"');
  });

  const env = () => {
    const store = new Map();
    return {
      BL_CONSUMER_KEY: "ck", BL_CONSUMER_SECRET: "cs", BL_TOKEN: "t", BL_TOKEN_SECRET: "ts",
      DASHBOARD_KV: { store, get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v) },
    };
  };
  const guide = (avg, qty = 0) => new Response(JSON.stringify({ meta: { code: 200 }, data: { avg_price: String(avg), min_price: "0", max_price: "0", unit_quantity: qty } }));

  it("uses the 6-month sold average (CAD, North America, color) and caches it", async () => {
    const e = env();
    const fetchMock = vi.fn(async () => guide(0.2, 40));
    const item = { type: "P", item_no: "3001", color_id: 5, condition: "U" };
    expect(await lookupPrice(e, item, fetchMock)).toMatchObject({ avg: 0.2, qty_sold: 40, source: "sold" });
    expect(fetchMock.mock.calls[0][0]).toMatch(/items\/part\/3001\/price\?guide_type=sold&new_or_used=U&currency_code=CAD&region=north_america&color_id=5$/);
    await lookupPrice(e, item, fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to current listings, then to 'none'", async () => {
    const stockFirst = vi.fn().mockResolvedValueOnce(guide(0)).mockResolvedValueOnce(guide(0.5));
    expect(await lookupPrice(env(), { type: "M", item_no: "sw0268", color_id: 0, condition: "U" }, stockFirst)).toMatchObject({ avg: 0.5, source: "stock" });
    const nothing = vi.fn(async () => new Response("{}", { status: 404 }));
    expect(await lookupPrice(env(), { type: "P", item_no: "x", color_id: 1, condition: "N" }, nothing)).toMatchObject({ avg: 0, source: "none" });
  });
});

describe("BrickLink store inventory", () => {
  const lot = (type, no, color, cond, qty) => ({ item: { no, type }, color_id: color, new_or_used: cond, quantity: qty });

  it("adds up lots per item and color, split by condition, ignoring color for minifigs, keeping set lot ids", () => {
    const items = summarizeInventory([
      lot("PART", "3001", 5, "U", 10), lot("PART", "3001", 5, "U", 4), lot("PART", "3001", 5, "N", 2),
      lot("PART", "3001", 11, "U", 1), lot("MINIFIG", "sw0268", 0, "U", 1),
      { ...lot("SET", "10270-1", 0, "N", 1), inventory_id: 77 }, lot("GEAR", "x", 0, "N", 1),
    ]);
    expect(items).toEqual({
      "P|3001|5": { N: 2, U: 14, lots: 3 },
      "P|3001|11": { N: 0, U: 1, lots: 1 },
      "M|sw0268|0": { N: 0, U: 1, lots: 1 },
      "S|10270-1|0": { N: 1, U: 0, lots: 1, ids: [77], lot: { N: 77 } },
    });
  });

  it("asks for parts, minifigs and sets, caches the summary, and refetches when asked", async () => {
    const store = new Map();
    const env = {
      BL_CONSUMER_KEY: "ck", BL_CONSUMER_SECRET: "cs", BL_TOKEN: "t", BL_TOKEN_SECRET: "ts",
      DASHBOARD_KV: { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v) },
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ meta: { code: 200 }, data: [lot("PART", "3001", 5, "U", 3)] })));
    expect((await storeInventory(env, {}, fetchMock)).items).toEqual({ "P|3001|5": { N: 0, U: 3, lots: 1 } });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/inventories\?item_type=part,minifig,set$/);
    await storeInventory(env, {}, fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await storeInventory(env, { fresh: true }, fetchMock);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("surfaces BrickLink's error message", async () => {
    const env = { DASHBOARD_KV: { get: async () => null, put: async () => {} } };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ meta: { code: 401, description: "INVALID_URI" } }), { status: 401 }));
    await expect(storeInventory(env, {}, fetchMock)).rejects.toThrow("INVALID_URI");
  });
});

describe("loose parts shared across devices", () => {
  const mk = (id, item_no, qty, color_id = 5) => ({ ...createLot({ type: "P", item_no, color_id, qty }), id });

  it("keeps this device's edits, adds the other device's lots, folds same part/color, and honours deletions", () => {
    const remote = [mk("a", "3001", 1), mk("b", "3023", 4), mk("c", "3024", 2), mk("d", "3001", 3)];
    const local = [mk("a", "3001", 9), mk("e", "4073", 1)];
    const merged = mergeLooseParts(remote, local, ["c"]);
    expect(merged.map((l) => [l.id, l.item_no, l.qty])).toEqual([["a", "3001", 12], ["e", "4073", 1], ["b", "3023", 4]]);
  });

  const kv = () => {
    const store = new Map();
    return { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v) };
  };
  const put = (env, list, baseVersion) =>
    putLoose({ env, data: { email: "owner@example.com" }, request: new Request("https://x/api/loose-parts", { method: "PUT", body: JSON.stringify({ list, baseVersion }) }) });

  it("saves with a version, and refuses a stale write with the current copy", async () => {
    const env = { DASHBOARD_KV: kv() };
    expect(await (await getLoose({ env })).json()).toEqual({ version: 0, list: null });
    expect(await (await put(env, [mk("a", "3001", 1)], 0)).json()).toEqual({ version: 1 });
    const stale = await put(env, [mk("b", "3023", 1)], 0);
    expect(stale.status).toBe(409);
    expect((await stale.json()).list.map((l) => l.id)).toEqual(["a"]);
    expect((await put(env, [{ nope: 1 }], 1)).status).toBe(400);
  });

  it("logs each save with the previous list so it can be rolled back, and logs conflicts", async () => {
    const store = new Map();
    const env = { DASHBOARD_KV: { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v) } };
    await put(env, [mk("a", "3001", 1)], 0);
    await put(env, [mk("a", "3001", 5), mk("b", "3023", 1)], 1);
    await put(env, [mk("c", "3024", 1)], 0);
    const records = [...store].filter(([k]) => k.startsWith("tx:")).map(([, v]) => JSON.parse(v));
    expect(records.map((r) => r.outcome).sort()).toEqual(["conflict", "ok", "ok"]);
    const second = records.find((r) => r.version === 2);
    expect(second).toMatchObject({ by: "owner@example.com", summary: { before: 1, after: 2, added: 1, removed: 0, changed: 1 } });
    expect(second.before.map((l) => [l.id, l.qty])).toEqual([["a", 1]]);
  });

  it("still saves when the log can't be written", async () => {
    const store = new Map();
    const env = { DASHBOARD_KV: { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => { if (k.startsWith("tx:")) throw new Error("kv down"); store.set(k, v); } } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await (await put(env, [mk("a", "3001", 1)], 0)).json()).toEqual({ version: 1 });
  });
});

describe("adding a set to the BrickLink store", () => {
  afterEach(() => vi.unstubAllGlobals());
  const good = { set_no: "21045", condition: "N", completeness: "S", quantity: 2, unit_price: 117.15, description: " Mint box ", remarks: "", stock_room: false };

  it("builds a BrickLink lot, adding the -1 suffix and a fixed-point price", () => {
    expect(setLotFromRequest(good).lot).toEqual({
      item: { no: "21045-1", type: "SET" }, color_id: 0, quantity: 2, unit_price: "117.1500", new_or_used: "N",
      completeness: "S", description: "Mint box", remarks: "", is_retain: false, is_stock_room: false,
    });
    expect(setLotFromRequest({ ...good, stock_room: true }).lot).toMatchObject({ is_stock_room: true, stock_room_id: "A" });
  });

  it("rejects bad input: sealed+used, no price, silly quantity, junk set number", () => {
    expect(setLotFromRequest({ ...good, condition: "U" }).error).toBeTruthy();
    expect(setLotFromRequest({ ...good, unit_price: 0 }).error).toBeTruthy();
    expect(setLotFromRequest({ ...good, quantity: 500 }).error).toBeTruthy();
    expect(setLotFromRequest({ ...good, set_no: "10270-1; DROP" }).error).toBeTruthy();
  });

  const env = (deleted) => ({
    ADMIN_EMAILS: "owner@example.com", BL_CONSUMER_KEY: "ck", BL_CONSUMER_SECRET: "cs", BL_TOKEN: "t", BL_TOKEN_SECRET: "ts",
    DASHBOARD_KV: { get: async () => null, put: async () => {}, delete: async (k) => deleted.push(k) },
  });
  const call = (e, email = "owner@example.com", body = good) =>
    addSet({ env: e, data: { email }, request: new Request("https://x/api/bl-add-set", { method: "POST", body: JSON.stringify(body) }) });

  it("POSTs the lot to BrickLink, returns the new inventory id, and drops the cached store summary", async () => {
    const deleted = [];
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ meta: { code: 201 }, data: { inventory_id: 555 } })));
    vi.stubGlobal("fetch", fetchMock);
    const resp = await call(env(deleted));
    expect(await resp.json()).toEqual({ inventory_id: 555, item_no: "21045-1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/inventories$/);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toMatch(/^OAuth /);
    expect(JSON.parse(init.body).item).toEqual({ no: "21045-1", type: "SET" });
    expect(deleted).toEqual(["inventory:summary"]);
  });

  it("is admin-only, and passes BrickLink's refusal through", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ meta: { code: 400, description: "Invalid item" } }), { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await call(env([]), "guest@example.com")).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    const resp = await call(env([]));
    expect(resp.status).toBe(502);
    expect((await resp.json()).error).toContain("Invalid item");
  });
});

describe("adding loose parts to the BrickLink store", () => {
  const body = { type: "P", item_no: "2412b", color_id: 7, condition: "U", quantity: 15, unit_price: 0.03, remarks: "drawer 4" };

  it("checks input: color required for parts, sane quantity, minifigs ignore color", () => {
    expect(partLotFromRequest(body)).toMatchObject({
      key: "P|2412b|7", condition: "U", quantity: 15,
      lot: { item: { no: "2412b", type: "PART" }, color_id: 7, quantity: 15, unit_price: "0.0300", new_or_used: "U", remarks: "drawer 4" },
    });
    expect(partLotFromRequest({ ...body, color_id: 0 }).error).toBeTruthy();
    expect(partLotFromRequest({ ...body, quantity: 0 }).error).toBeTruthy();
    expect(partLotFromRequest({ ...body, type: "M", item_no: "sw0268", color_id: 9 })).toMatchObject({ key: "M|sw0268|0", lot: { color_id: 0, item: { type: "MINIFIG" } } });
    // the buyer-facing description goes to BrickLink's `description`, the private note to `remarks`
    expect(partLotFromRequest({ ...body, description: "Faint bite marks" }).lot).toMatchObject({ description: "Faint bite marks", remarks: "drawer 4" });
  });

  const kvWith = (summary) => {
    const store = new Map(summary ? [["inventory:summary", JSON.stringify(summary)]] : []);
    return { store, get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v), delete: async (k) => void store.delete(k) };
  };
  const envWith = (kv) => ({ BL_CONSUMER_KEY: "ck", BL_CONSUMER_SECRET: "cs", BL_TOKEN: "t", BL_TOKEN_SECRET: "ts", DASHBOARD_KV: kv });
  const ok = (data = {}) => new Response(JSON.stringify({ meta: { code: 200 }, data }));

  it("tops up the matching lot with +qty and records it in the cached summary", async () => {
    const kv = kvWith({ updated: "x", items: { "P|2412b|7": { N: 0, U: 26, lots: 1, lot: { U: 900 } } } });
    const fetchMock = vi.fn(async () => ok({ inventory_id: 900 }));
    expect(await addPartLot(envWith(kv), partLotFromRequest(body), { merge: true }, fetchMock)).toEqual({ action: "merged", inventory_id: 900 });
    const [url, init] = fetchMock.mock.calls[0];
    expect([url, init.method, JSON.parse(init.body)]).toEqual(["https://api.bricklink.com/api/store/v1/inventories/900", "PUT", { quantity: "+15" }]);
    expect(JSON.parse(kv.store.get("inventory:summary")).items["P|2412b|7"].U).toBe(41);
  });

  it("creates a new lot when there's none to top up, or the old one is gone", async () => {
    const kv = kvWith({ updated: "x", items: { "P|2412b|7": { N: 0, U: 26, lots: 1, lot: { U: 900 } } } });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ meta: { code: 404, description: "not found" } }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ meta: { code: 201 }, data: { inventory_id: 901 } })));
    expect(await addPartLot(envWith(kv), partLotFromRequest(body), { merge: true }, fetchMock)).toEqual({ action: "created", inventory_id: 901 });
    expect(fetchMock.mock.calls[1][1].method).toBe("POST");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).item).toEqual({ no: "2412b", type: "PART" });
  });

  it("won't create a lot without a price", async () => {
    const kv = kvWith({ updated: "x", items: {} });
    await expect(addPartLot(envWith(kv), partLotFromRequest({ ...body, unit_price: 0 }), { merge: true }, vi.fn())).rejects.toThrow("No price");
  });

  it("answers 429 (so the browser waits and retries) when BrickLink rate limits", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ meta: { code: 429, description: "TOO_MANY_REQUESTS" } }), { status: 429 })));
    const env = { ...envWith(kvWith({ updated: "x", items: {} })), ADMIN_EMAILS: "owner@example.com" };
    const resp = await addLot({ env, data: { email: "owner@example.com" }, request: new Request("https://x/api/bl-add-lot", { method: "POST", body: JSON.stringify(body) }) });
    expect(resp.status).toBe(429);
    expect((await resp.json()).retry).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe("live price lookup in the browser", () => {
  const item = (item_no) => ({ type: "P", item_no, color_id: 5, condition: "U" });
  const ok = () => new Response(JSON.stringify({ avg: 0.2, source: "sold", qty_sold: 4 }), { status: 200 });

  it("retries when the phone drops the request, then succeeds", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(ok());
    const entry = await fetchLivePrice(item("retry-1"), { fetchImpl, retryDelays: [0, 0] });
    expect(entry.avg).toBe(0.2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("gives a clear message after the retries run out, and a later call tries again", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(fetchLivePrice(item("retry-2"), { fetchImpl, retryDelays: [0, 0] })).rejects.toThrow("Couldn't reach the price lookup");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    await new Promise((r) => setTimeout(r, 0));
    const again = vi.fn().mockResolvedValue(ok());
    expect((await fetchLivePrice(item("retry-2"), { fetchImpl: again, retryDelays: [] })).avg).toBe(0.2);
  });

  it("doesn't retry a server error answer", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "BrickLink lookup failed." }), { status: 502 }));
    await expect(fetchLivePrice(item("retry-3"), { fetchImpl, retryDelays: [0, 0] })).rejects.toThrow("BrickLink lookup failed.");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("collections", () => {
  const lot = (fields) => createLot({ type: "P", item_no: "3024", color_id: 11, qty: 1, ...fields });

  it("lists which collections hold a part, biggest first", () => {
    const counts = looseCounts([
      createLot({ type: "P", item_no: "3024", color_id: 11, qty: 1, collection: "Random parts bin" }),
      createLot({ type: "P", item_no: "3024", color_id: 11, qty: 2, collection: "Star Wars lot" }),
      createLot({ type: "P", item_no: "3024", color_id: 11, qty: 1, condition: "N", collection: "star wars lot" }),
    ]);
    const entry = counts[looseKey({ type: "P", item_no: "3024", color_id: 11 })];
    expect(entry.qty).toBe(4);
    expect(entry.where).toEqual([{ name: "Star Wars lot", qty: 3 }, { name: "Random parts bin", qty: 1 }]);
  });

  it("keeps the collection through save and load", () => {
    const [back] = sanitizeLooseParts([{ ...lot({ collection: "  Star   Wars lot " }) }]);
    expect(back.collection).toBe("Star Wars lot");
    expect(sanitizeLooseParts([lot({})])[0].collection).toBe("");
  });

  it("only folds the same part into a lot in the same collection", () => {
    const stock = addLots([], [lot({ collection: "Star Wars lot" })]);
    const next = addLots(stock, [lot({ collection: "star wars LOT", qty: 2 }), lot({ collection: "Bin B" })]);
    expect(next.map((l) => [l.collection, l.qty])).toEqual([["Star Wars lot", 3], ["Bin B", 1]]);
  });

  it("moves lots between collections, folding into a matching lot there", () => {
    const a = lot({ collection: "A", qty: 2 });
    const b = lot({ collection: "B", qty: 3 });
    const other = lot({ item_no: "3023", collection: "A" });
    const moved = moveLots([a, b, other], [a.id, other.id], "B");
    expect(moved.map((l) => [l.item_no, l.collection, l.qty])).toEqual([["3024", "B", 5], ["3023", "B", 1]]);
  });

  it("lists collections A to Z with Unsorted last", () => {
    const stock = [lot({ collection: "" }), lot({ item_no: "1", collection: "Zed" }), lot({ item_no: "2", collection: "alpha", qty: 4 }), lot({ item_no: "3", collection: "Alpha" })];
    expect(collectionSummary(stock)).toEqual([{ name: "alpha", lots: 2, pieces: 5 }, { name: "Zed", lots: 1, pieces: 1 }, { name: "", lots: 1, pieces: 1 }]);
  });
});

describe("filling my remarks with where each part is kept", () => {
  const lot = (fields) => createLot({ type: "P", color_id: 5, qty: 1, ...fields });
  const head = lot({ item_no: "3626pb2489", color_id: 150, name: "Minifigure, Head Alien with SW Klatooinian Raider Pattern" });
  const legs = lot({ item_no: "970c00pb1022", color_id: 155, name: "Hips and Legs with SW Dark Tan Worn Robe Pattern" });
  const fig = createLot({ type: "M", item_no: "sw1057", name: "The Mandalorian" });
  const brick = lot({ item_no: "3001", name: "Brick 2 x 4" });

  it("tags minifig parts by name and a whole figure as Minifigures, and leaves parts found by number in the cabinets blank", () => {
    expect([...binTagsFor([head, legs, fig, brick])]).toEqual([[head.id, "Heads"], [legs.id, "Legs"], [fig.id, "Minifigures"]]);
  });

  it("keeps a remark that is already there, and leaves a lot that tops up a store lot to that lot", () => {
    const typed = lot({ item_no: "3626pb2489", color_id: 150, name: head.name, note: "Set#7050 (Alien Defender)" });
    const store = { [looseKey(legs)]: { remarks: "Legs", lot: { U: 123 } } };
    expect(binTagsFor([typed, legs], store).size).toBe(0);
    expect(binTagsFor([{ ...legs, description: "Faded print" }], store).get(legs.id)).toBe("Legs");
  });

  it("takes the tag from the same part in another color, but never copies a set reference", () => {
    const store = {
      "P|88888|5": { remarks: "Special Pieces", lot: { U: 1 } },
      "P|77777|5": { remarks: "Set#60316 (Police Station)", lot: { N: 2 } },
    };
    const otherColor = lot({ item_no: "88888", color_id: 11, name: "Tile 1 x 1" });
    const setRef = lot({ item_no: "77777", name: "Slope" });
    const tags = binTagsFor([otherColor, setRef], store);
    expect(tags.get(otherColor.id)).toBe("Special Pieces");
    expect(tags.has(setRef.id)).toBe(false);
  });

  it("offers each lot its remark once, so one you empty afterwards stays empty", () => {
    const first = offerRemarks([legs], new Set(), {});
    expect([...first.tags]).toEqual([[legs.id, "Legs"]]);
    const later = [{ ...legs, note: "" }, head];
    const second = offerRemarks(later, first.offered, {});
    expect([...second.tags]).toEqual([[head.id, "Heads"]]);
    expect(offerRemarks(later, second.offered, {})).toBeNull();
    expect([...offerRemarks([head, fig], second.offered, {}).offered]).toEqual([head.id, fig.id]);
  });
});

describe("parting out a set", () => {
  const rows = [
    { item: { type: "P", item_no: "3001", color_id: 5, name: "Brick 2 x 4" }, qty: 3 },
    { item: { type: "P", item_no: "3002", color_id: 5, name: "Brick 2 x 3" }, qty: 0 },
  ];

  it("makes a used lot per kept part, filed and remarked with the set number and name", () => {
    const lots = partOutLots("75345-1", "501st Clone Troopers Battle Pack", rows);
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ item_no: "3001", qty: 3, condition: "U", collection: "75345-1 501st Clone Troopers Battle Pack", note: "75345-1 501st Clone Troopers Battle Pack" });
  });

  it("keeps the private remark within BrickLink's 50 characters", () => {
    expect(partOutLots("75345-1", "A very long set name that goes on and on forever", rows)[0].note).toHaveLength(50);
  });

  it("remembers a lot as checked only when it is", () => {
    expect(createLot({ item_no: "1" })).not.toHaveProperty("checked");
    expect(sanitizeLooseParts([{ ...createLot({ item_no: "1" }), checked: true }])[0].checked).toBe(true);
  });
});

describe("looking up a part number typed by hand", () => {
  const creds = { BL_CONSUMER_KEY: "ck", BL_CONSUMER_SECRET: "cs", BL_TOKEN: "t", BL_TOKEN_SECRET: "ts", DASHBOARD_KV: { get: async () => ({ name: "Brick 2 x 4", image_url: "" }), put: async () => {} } };
  const call = (env, query) => getItem({ request: new Request(`https://x/api/bl-item?${query}`), env });

  it("returns the catalog name", async () => {
    const resp = await call(creds, "type=P&item_no=3001");
    expect(await resp.json()).toEqual({ name: "Brick 2 x 4" });
  });

  it("rejects numbers that can't be part numbers before asking BrickLink", async () => {
    expect((await call(creds, "type=P&item_no=../etc")).status).toBe(400);
  });

  it("says so when BrickLink isn't set up", async () => {
    expect((await call({ DASHBOARD_KV: creds.DASHBOARD_KV }, "type=M&item_no=sw1077")).status).toBe(503);
  });
});
