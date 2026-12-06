import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGeminiParts } from "../../src/lib/identify.js";
import { onRequestPost as geminiProxy } from "../../functions/api/gemini.js";
import { onRequestGet as rebrickableProxy } from "../../functions/api/rebrickable/[[path]].js";
import { onRequestPost as saveRbKey } from "../../functions/api/settings/rebrickable-key.js";
import {
  addLots,
  buildStoreXml,
  createLot,
  lotPrice,
  priceKey,
  sanitizeLooseParts,
  stockTotals,
} from "../../src/lib/looseParts.js";
import { listPrice } from "../../src/lib/pricing.js";

const prices = {
  "P|3001|5|U": { avg: 0.2, source: "sold", qty_sold: 40 },
  "P|3023|11|U": { avg: 0.1, source: "stock", qty_sold: 0 },
  "P|3024|1|U": { avg: 0, source: "none" },
};

const lot = (over = {}) => createLot({ type: "P", item_no: "3001", color_id: 5, qty: 10, condition: "U", ...over });

describe("reading Gemini's answer", () => {
  it("parses a plain array, mapping color names to BrickLink ids", () => {
    const rows = parseGeminiParts(JSON.stringify([{ part_number: "3001", name: "Brick 2 x 4", color: "Light Bluish Gray", quantity: 3, confidence: 0.9 }]));
    expect(rows).toEqual([
      { part_number: "3001", name: "Brick 2 x 4", color_id: 86, color_guess: "Light Bluish Gray", qty: 3, isMinifig: false, confidence: 0.9 },
    ]);
  });

  it("tolerates code fences and surrounding chatter", () => {
    const text = 'Here you go:\n```json\n[{"name":"Plate 1 x 2","color":"red","quantity":2}]\n```\nHope that helps';
    expect(parseGeminiParts(text)).toMatchObject([{ name: "Plate 1 x 2", color_id: 5, qty: 2 }]);
  });

  it("keeps unknown colors visible (id 0) and clamps junk quantities and confidence", () => {
    const [row] = parseGeminiParts('[{"name":"Tile","color":"Mauve-ish","quantity":0,"confidence":7}]');
    expect(row).toMatchObject({ color_id: 0, color_guess: "Mauve-ish", qty: 1, confidence: 1 });
  });

  it("drops empty rows and rejects text with no list", () => {
    expect(parseGeminiParts('[{"name":""},{"name":"Brick","color":"Red","quantity":1}]')).toHaveLength(1);
    expect(() => parseGeminiParts("I can't see any pieces")).toThrow();
    expect(() => parseGeminiParts("[not json]")).toThrow();
  });
});

describe("loose parts stock", () => {
  it("merges lots with the same part, color and condition, but keeps conditions apart", () => {
    const stock = addLots([lot({ qty: 10 })], [lot({ qty: 5 }), lot({ qty: 2, condition: "N" })]);
    expect(stock).toHaveLength(2);
    expect(stock.find((l) => l.condition === "U").qty).toBe(15);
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

  it("refuses a key Rebrickable rejects, and non-admins", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    const store = kv();
    expect((await saveRbKey({ request: saveReq("bad"), env: adminEnv(store), data: { email: "owner@example.com" } })).status).toBe(400);
    expect((await saveRbKey({ request: saveReq("good"), env: adminEnv(store), data: { email: "guest@example.com" } })).status).toBe(403);
    expect(store.store.size).toBe(0);
  });
});
