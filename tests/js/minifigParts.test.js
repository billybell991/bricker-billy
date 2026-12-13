import { describe, expect, it } from "vitest";
import { lookupMinifigParts, parseSubsets } from "../../functions/_lib/bricklink.js";
import { onRequestGet as figPartsApi } from "../../functions/api/bl-minifig-parts.js";
import { fetchMinifigParts, figPartItems, missingToOrder } from "../../src/lib/minifigParts.js";
import { createPart, swapMinifigForParts } from "../../src/lib/usedParts.js";
import { inventoryRowKey, itemNote } from "../../src/components/PartsPicker.jsx";

const entry = (no, color_id, quantity, over = {}) => ({ item: { no, name: `Name ${no}`, type: "PART" }, color_id, quantity, extra_quantity: 0, is_alternate: false, is_counterpart: false, ...over });
const subsets = (...entries) => ({ meta: { code: 200 }, data: [{ match_no: 0, entries }] });

const memoryKv = () => {
  const store = new Map();
  return { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v) };
};
const env = () => ({ DASHBOARD_KV: memoryKv(), BL_CONSUMER_KEY: "a", BL_CONSUMER_SECRET: "b", BL_TOKEN: "c", BL_TOKEN_SECRET: "d" });
const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("BrickLink subsets → minifigure parts", () => {
  it("keeps one line per part and color, skipping alternates, counterparts and non-parts", () => {
    const parts = parseSubsets(
      subsets(
        entry("3626b", 3, 1, { item: { no: "3626b", name: "Minifigure, Head &#40;Plain&#41; &amp; Smile", type: "PART" } }),
        entry("973", 11, 1),
        entry("973", 11, 1),
        entry("3626c", 3, 1, { is_alternate: true }),
        entry("3626d", 3, 1, { is_counterpart: true }),
        entry("sw001", 0, 1, { item: { no: "sw001", name: "Gear", type: "GEAR" } }),
        entry("0", 5, 0)
      )
    );
    expect(parts).toEqual([
      { item_no: "3626b", color_id: 3, name: "Minifigure, Head (Plain) & Smile", qty: 1 },
      { item_no: "973", color_id: 11, name: "Name 973", qty: 2 },
    ]);
  });

  it("asks BrickLink once per figure, caches it, and treats an unknown figure as having no parts", async () => {
    const e = env();
    const urls = [];
    const fetchImpl = async (url) => (urls.push(url), res(subsets(entry("973", 11, 1))));
    expect(await lookupMinifigParts(e, "sw0001", fetchImpl)).toHaveLength(1);
    await lookupMinifigParts(e, "SW0001", fetchImpl);
    expect(urls).toEqual(["https://api.bricklink.com/api/store/v1/items/minifig/sw0001/subsets"]);
    expect(await lookupMinifigParts(env(), "nope", async () => res({ meta: { code: 404 } }, 404))).toEqual([]);
    await expect(lookupMinifigParts(env(), "x", async () => res({ meta: { code: 401, description: "bad auth" } }, 401))).rejects.toThrow("bad auth");
  });

  it("breaks torso and leg assemblies into their loose parts so a missing hand shows up", async () => {
    const answers = {
      "minifig/sw0002/subsets": subsets(entry("3626pst", 2, 1), entry("973pb0002c01", 2, 1), entry("970c02", 2, 1)),
      "part/973pb0002c01/subsets?color_id=2": subsets(entry("973pb0002", 2, 1), entry("981", 2, 1), entry("982", 2, 1), entry("983", 10, 2)),
      "part/970c02/subsets?color_id=2": { meta: { code: 404 } },
    };
    const urls = [];
    const fetchImpl = async (url) => {
      urls.push(url);
      const hit = Object.keys(answers).find((k) => url.endsWith(k));
      return hit ? res(answers[hit], answers[hit].meta.code) : res({ meta: { code: 404 } }, 404);
    };
    const parts = await lookupMinifigParts(env(), "sw0002", fetchImpl);
    expect(parts.map((p) => `${p.item_no}:${p.color_id}x${p.qty}`)).toEqual(["3626pst:2x1", "973pb0002:2x1", "981:2x1", "982:2x1", "983:10x2", "970c02:2x1"]);
    expect(parts[1].of).toMatchObject({ item_no: "973pb0002c01", color_id: 2 });
    expect(parts[0].of).toBeUndefined();
  });

  it("keeps the assembly, and retries sooner, when BrickLink can't be asked about it", async () => {
    const e = env();
    let down = true;
    const fetchImpl = async (url) =>
      url.includes("/part/") ? (down ? res({ meta: { code: 500 } }, 500) : res(subsets(entry("970", 2, 1), entry("971", 2, 1)))) : res(subsets(entry("970c02", 2, 1)));
    expect((await lookupMinifigParts(e, "sw0003", fetchImpl)).map((p) => p.item_no)).toEqual(["970c02"]);
    down = false;
    expect((await lookupMinifigParts(e, "sw0003", fetchImpl)).map((p) => p.item_no)).toEqual(["970c02"]); // still cached for now
  });

  it("rejects bad figure numbers and missing credentials at the endpoint", async () => {
    const call = (qs, e) => figPartsApi({ request: new Request(`https://x/api/bl-minifig-parts?${qs}`), env: e });
    expect((await call("item_no=sw 1;drop", env())).status).toBe(400);
    expect((await call("item_no=sw0001", { DASHBOARD_KV: memoryKv() })).status).toBe(503);
  });
});

describe("minifigure parts in the app", () => {
  it("scales a figure's parts by how many copies there are, tagged with the figure", () => {
    const [head] = figPartItems([{ item_no: "3626b", color_id: 3, name: "Head", qty: 1 }], "sw0001", 3);
    expect(head).toMatchObject({ type: "P", item_no: "3626b", color_id: 3, color_name: "Yellow", qty: 3, fig: "sw0001", spare: false });
    expect(inventoryRowKey(head)).not.toBe(inventoryRowKey({ ...head, fig: undefined }));
    expect(itemNote(head)).toBe("from sw0001");
    expect(itemNote({ spare: true })).toBe("spare");
  });

  it("lists a whole assembly when all its loose parts are missing, otherwise just the missing parts", () => {
    const legs = { item_no: "970c02", color_id: 8, name: "Hips and Legs", qty: 1 };
    const torso = { item_no: "973pb1c01", color_id: 2, name: "Torso", qty: 1 };
    const parts = [
      { item_no: "3626pst", color_id: 2, name: "Head", qty: 1 },
      { item_no: "970", color_id: 8, name: "Hips", qty: 1, of: legs },
      { item_no: "971", color_id: 8, name: "Leg R", qty: 1, of: legs },
      { item_no: "972", color_id: 8, name: "Leg L", qty: 1, of: legs },
      { item_no: "973", color_id: 2, name: "Torso", qty: 1, of: torso },
      { item_no: "983", color_id: 10, name: "Hand", qty: 2, of: torso },
    ];
    const missing = (...idx) => (i) => idx.includes(i);
    expect(missingToOrder(parts, missing(1, 2, 3, 5)).map((p) => `${p.item_no}${p.assembly ? "*" : ""}`)).toEqual(["970c02*", "983"]);
    expect(missingToOrder(parts, missing(1, 2, 3, 4, 5)).map((p) => p.item_no)).toEqual(["970c02", "973pb1c01"]);
    expect(missingToOrder(parts, missing(0, 2)).map((p) => p.item_no)).toEqual(["3626pst", "971"]);
    expect(missingToOrder(parts, missing())).toEqual([]);
  });

  it("fetches each figure once and retries after a failure", async () => {
    let calls = 0;
    const ok = async () => (calls++, res({ parts: [{ item_no: "973", color_id: 11, name: "Torso", qty: 1 }] }));
    expect(await fetchMinifigParts("cache-me", { fetchImpl: ok })).toHaveLength(1);
    await fetchMinifigParts("CACHE-ME", { fetchImpl: ok });
    expect(calls).toBe(1);
    await expect(fetchMinifigParts("broken", { fetchImpl: async () => res({ error: "Nope" }, 502), retryDelays: [] })).rejects.toThrow("Nope");
    expect(await fetchMinifigParts("broken", { fetchImpl: ok })).toHaveLength(1);
  });
});

describe("swapping a missing minifigure for just the parts you need", () => {
  const fig = createPart({ type: "M", item_no: "sw0001", qty: 2 });
  const other = createPart({ type: "P", item_no: "3001", color_id: 5, qty: 4 });

  it("puts the chosen parts where the figure was", () => {
    const torso = createPart({ type: "P", item_no: "973", color_id: 11, qty: 2, note: "from sw0001" });
    const parts = swapMinifigForParts([other, fig], fig.id, [torso]);
    expect(parts.map((p) => p.item_no)).toEqual(["3001", "973"]);
  });

  it("adds to a line already tracked for the same part, color and condition instead of duplicating it", () => {
    const brick = createPart({ type: "P", item_no: "3001", color_id: 5, qty: 1 });
    const parts = swapMinifigForParts([other, fig], fig.id, [brick]);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ id: other.id, qty: 5 });
    expect(other.qty).toBe(4); // the input isn't changed
  });

  it("leaves the list alone when the figure line is gone", () => {
    const parts = [other];
    expect(swapMinifigForParts(parts, "missing", [])).toBe(parts);
  });
});
