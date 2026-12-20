import { describe, expect, it } from "vitest";
import { ageDays, priceItem, repriceSuggestion, staleLots, untaggedParts } from "../../src/lib/stale.js";
import { repriceLot } from "../../functions/_lib/bricklink.js";
import { onRequestPost as reprice } from "../../functions/api/bl-reprice.js";

const now = new Date("2026-12-20T00:00:00Z");
const lot = (over) => ({ inventory_id: 1, type: "PART", item_no: "3001", color_id: 5, color_name: "Red", qty: 4, condition: "U", price: "0.5000", remarks: "", stock_room: false, created: "2026-01-01T00:00:00Z", ...over });

describe("staleLots", () => {
  it("keeps visible lots listed long enough, oldest first, and skips stockroom or undated lots", () => {
    const list = staleLots(
      [lot({ inventory_id: 1, created: "2026-06-01T00:00:00Z" }), lot({ inventory_id: 2, created: "2025-12-01T00:00:00Z" }), lot({ inventory_id: 3, stock_room: "A" }), lot({ inventory_id: 4, created: "" }), lot({ inventory_id: 5, created: "2026-12-01T00:00:00Z" })],
      { days: 180, now }
    );
    expect(list.map((l) => l.inventory_id)).toEqual([2, 1]);
    expect(ageDays("2026-12-19T00:00:00Z", now)).toBe(1);
  });
});

describe("repriceSuggestion", () => {
  it("suggests 90% of the market average only when it moves the price 10% or more", () => {
    expect(repriceSuggestion(lot({ price: "1.00" }), { avg: 0.5 })).toMatchObject({ suggested: 0.45, change: -55, worth: true });
    expect(repriceSuggestion(lot({ price: "0.46" }), { avg: 0.5 })).toMatchObject({ suggested: 0.45, worth: false });
    expect(repriceSuggestion(lot(), { avg: 0 })).toMatchObject({ worth: false, change: null });
  });

  it("maps a lot to a price lookup", () => {
    expect(priceItem(lot({ type: "SET", item_no: "75192-1", color_id: 0, condition: "N" }))).toEqual({ type: "S", item_no: "75192-1", color_id: 0, condition: "N" });
  });
});

describe("untaggedParts", () => {
  it("lists only parts with no remark that the location rules can't place", () => {
    const found = untaggedParts([lot({ inventory_id: 1, item_no: "99999x" }), lot({ inventory_id: 2, item_no: "99999x", remarks: "Weapons" }), lot({ inventory_id: 3, type: "MINIFIG", item_no: "sw0001" })]);
    expect(found.map((l) => l.inventory_id)).toEqual([1]);
  });
});

describe("repriceLot", () => {
  const env = { BL_CONSUMER_KEY: "a", BL_CONSUMER_SECRET: "b", BL_TOKEN: "c", BL_TOKEN_SECRET: "d" };

  it("PUTs the new unit price to that lot", async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push([init.method, url, init.body]);
      return new Response(JSON.stringify({ meta: { code: 200 }, data: {} }), { status: 200 });
    };
    expect(await repriceLot(env, 77, 0.45, fetchImpl)).toBe("0.4500");
    expect(calls).toEqual([["PUT", "https://api.bricklink.com/api/store/v1/inventories/77", JSON.stringify({ unit_price: "0.4500" })]]);
  });

  it("rejects a bad lot id or price before calling BrickLink", async () => {
    const never = async () => { throw new Error("should not be called"); };
    await expect(repriceLot(env, "1/../2", 1, never)).rejects.toThrow("Unknown lot");
    await expect(repriceLot(env, 1, 0, never)).rejects.toThrow("above $0");
  });

  it("is admin-only", async () => {
    const call = (email) => reprice({ request: new Request("https://x/api/bl-reprice", { method: "POST", body: "{}" }), env: { ADMIN_EMAILS: "boss@x.com" }, data: { email } });
    expect((await call("other@x.com")).status).toBe(403);
    expect((await call("boss@x.com")).status).toBe(503);
  });
});
