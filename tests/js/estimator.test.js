import { describe, expect, it } from "vitest";
import { estimateFromInput, isBarcode, parseSetNumber, setNumbersFromTitle } from "../../functions/_lib/estimator.js";
import { fetchEstimate } from "../../src/lib/estimator.js";

const memoryKv = () => {
  const store = new Map();
  return {
    get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null),
    put: async (k, v) => void store.set(k, v),
  };
};
const env = () => ({ DASHBOARD_KV: memoryKv(), BL_CONSUMER_KEY: "a", BL_CONSUMER_SECRET: "b", BL_TOKEN: "c", BL_TOKEN_SECRET: "d" });

const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const blOk = (data) => res({ meta: { code: 200 }, data });
const blMissing = () => res({ meta: { code: 404 } }, 404);

// Fake BrickLink + UPCitemdb: `sets` maps "type/number" to { name, avg }.
function fakeFetch(sets, upc = {}) {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    if (url.startsWith("https://api.upcitemdb.com")) return upc.status ? res({}, upc.status) : res({ items: upc.items || [] });
    const m = /\/items\/(set|gear)\/([^/?]+)(\/price)?(?:\?(.*))?$/.exec(url);
    const item = sets[`${m[1]}/${m[2]}`];
    if (!item) return blMissing();
    if (!m[3]) return blOk({ name: item.name, image_url: "//img.bricklink.com/x.png" });
    const q = new URLSearchParams(m[4]);
    expect(q.get("new_or_used")).toBe("N");
    expect(q.get("currency_code")).toBe("CAD");
    return q.get("guide_type") === "sold" && item.avg
      ? blOk({ avg_price: String(item.avg), min_price: "1.00", max_price: "20.00", unit_quantity: "12" })
      : blOk({ avg_price: "0" });
  };
  return { impl, calls };
}

describe("reading what was typed or scanned", () => {
  it("normalizes set numbers and tells barcodes apart", () => {
    expect(parseSetNumber(" 75366 ")).toEqual({ setNo: "75366-1", base: "75366" });
    expect(parseSetNumber("10307-2")).toEqual({ setNo: "10307-2", base: "10307" });
    expect(parseSetNumber("abc")).toBeNull();
    expect(isBarcode("0673419371766")).toBe(true);
    expect(isBarcode("30637")).toBe(false);
  });

  it("pulls set numbers out of product titles, skipping years and prices", () => {
    expect(setNumbersFromTitle("LEGO Animal Tray and Bag Tag Set 30637")).toEqual(["30637"]);
    expect(setNumbersFromTitle("LEGO 2024 Star Wars 75366 Rebel Ship, 1,200 pcs $59.99")).toEqual(["75366"]);
    expect(setNumbersFromTitle("LEGO bricks")).toEqual([]);
  });
});

describe("estimating a set", () => {
  it("returns the new 6-month sold average for a set number", async () => {
    const { impl } = fakeFetch({ "set/75366-1": { name: "Rebel Ship", avg: 54.5 } });
    const { estimate } = await estimateFromInput(env(), "75366", impl);
    expect(estimate).toMatchObject({ set_no: "75366-1", kind: "set", name: "Rebel Ship", avg: 54.5, source: "sold", qty_sold: 12, image_url: "https://img.bricklink.com/x.png" });
  });

  it("falls back to gear for polybags BrickLink lists without a -1 suffix", async () => {
    const { impl } = fakeFetch({ "gear/5005233": { name: "Bag Tag", avg: 4 } });
    const { estimate } = await estimateFromInput(env(), "5005233", impl);
    expect(estimate).toMatchObject({ set_no: "5005233", kind: "gear", avg: 4 });
  });

  it("reports no price when the set exists but has no sales or listings", async () => {
    const { impl } = fakeFetch({ "set/30637-1": { name: "Animal Tray", avg: 0 } });
    const { estimate } = await estimateFromInput(env(), "30637", impl);
    expect(estimate).toMatchObject({ source: "none", avg: 0 });
  });

  it("reports unknown sets and nonsense input", async () => {
    const { impl } = fakeFetch({});
    expect(await estimateFromInput(env(), "99999", impl)).toMatchObject({ status: 404 });
    expect(await estimateFromInput(env(), "hello", impl)).toMatchObject({ status: 400 });
  });
});

describe("estimating from a barcode", () => {
  const items = [{ title: "LEGO Animal Tray and Bag Tag Set 30637" }];

  it("matches the barcode to a set via its title, and caches the match", async () => {
    const e = env();
    const { impl, calls } = fakeFetch({ "set/30637-1": { name: "Animal Tray", avg: 9.5 } }, { items });
    expect((await estimateFromInput(e, "0673419371766", impl)).estimate).toMatchObject({ set_no: "30637-1", avg: 9.5, barcode: "0673419371766" });
    await estimateFromInput(e, "0673419371766", impl);
    expect(calls.filter((u) => u.startsWith("https://api.upcitemdb.com"))).toHaveLength(1);
  });

  it("tries each number in the title until BrickLink knows one", async () => {
    const { impl } = fakeFetch({ "set/75366-1": { name: "Rebel Ship", avg: 50 } }, { items: [{ title: "LEGO 12345 bundle 75366" }] });
    expect((await estimateFromInput(env(), "5702017584994", impl)).estimate.set_no).toBe("75366-1");
  });

  it("asks for a typed number when the barcode is unknown or the lookup is busy", async () => {
    expect(await estimateFromInput(env(), "5702017584994", fakeFetch({}, { items: [] }).impl)).toMatchObject({ status: 404 });
    const busy = await estimateFromInput(env(), "5702017584994", fakeFetch({}, { status: 429 }).impl);
    expect(busy).toMatchObject({ status: 503 });
    expect(busy.error).toMatch(/type the set number/i);
  });
});

describe("fetchEstimate (browser)", () => {
  it("returns the server's estimate and surfaces its error message", async () => {
    const seen = [];
    const ok = await fetchEstimate(" 30637 ", { fetchImpl: async (url) => (seen.push(url), res({ avg: 9.5 })) });
    expect(ok).toEqual({ avg: 9.5 });
    expect(seen[0]).toBe("/api/set-estimate?q=30637");
    await expect(fetchEstimate("1", { fetchImpl: async () => res({ error: "Nope" }, 404) })).rejects.toThrow("Nope");
    await expect(fetchEstimate("1", { fetchImpl: async () => { throw new TypeError("Failed to fetch"); } })).rejects.toThrow(/connection/);
  });
});
