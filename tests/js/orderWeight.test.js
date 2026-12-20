import { describe, expect, it } from "vitest";
import { orderWeight, weightKey, fetchWeights } from "../../src/lib/orderWeight.js";
import { lookupItemWeight } from "../../functions/_lib/bricklink.js";
import { onRequestPost as weightsApi } from "../../functions/api/bl-weights.js";

const order = { items: [{ type: "PART", item_no: "3001", qty: 10 }, { type: "MINIFIG", item_no: "sw0001", qty: 1 }, { type: "PART", item_no: "9999", qty: 2 }] };

describe("orderWeight", () => {
  it("adds catalog weight times quantity plus packaging, rounding up, and lists items with no weight", () => {
    const w = orderWeight(order, { "P|3001": 2.35, "M|sw0001": 3.1 }, 8);
    expect(w.items).toBe(26.6);
    expect(w.grams).toBe(35);
    expect(w.missing.map((m) => m.item_no)).toEqual(["9999"]);
    expect(weightKey(order.items[1])).toBe("M|sw0001");
  });
});

describe("fetchWeights", () => {
  it("asks once for each distinct item", async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push(JSON.parse(init.body).items);
      return new Response(JSON.stringify({ weights: { "P|3001": 2.35 } }), { status: 200 });
    };
    const weights = await fetchWeights([...order.items, order.items[0]]);
    expect(weights).toEqual({ "P|3001": 2.35 });
    expect(calls).toEqual([[{ type: "P", item_no: "3001" }, { type: "M", item_no: "sw0001" }, { type: "P", item_no: "9999" }]]);
  });
});

describe("lookupItemWeight", () => {
  const kvStore = new Map();
  const env = { DASHBOARD_KV: { get: async (k) => (kvStore.has(k) ? JSON.parse(kvStore.get(k)) : null), put: async (k, v) => void kvStore.set(k, v) }, BL_CONSUMER_KEY: "a", BL_CONSUMER_SECRET: "b", BL_TOKEN: "c", BL_TOKEN_SECRET: "d" };

  it("reads the catalog weight once and caches it, and treats a 404 as no weight", async () => {
    let calls = 0;
    const fetchImpl = async (url) => {
      calls++;
      return url.includes("nope") ? new Response("{}", { status: 404 }) : new Response(JSON.stringify({ meta: { code: 200 }, data: { weight: "2.35" } }), { status: 200 });
    };
    expect(await lookupItemWeight(env, { type: "P", item_no: "3001" }, fetchImpl)).toBe(2.35);
    expect(await lookupItemWeight(env, { type: "P", item_no: "3001" }, fetchImpl)).toBe(2.35);
    expect(await lookupItemWeight(env, { type: "P", item_no: "nope" }, fetchImpl)).toBeNull();
    expect(calls).toBe(2);
  });

  it("the endpoint needs BrickLink credentials", async () => {
    const res = await weightsApi({ request: new Request("https://x/api/bl-weights", { method: "POST", body: "{}" }), env: {} });
    expect(res.status).toBe(503);
  });
});
