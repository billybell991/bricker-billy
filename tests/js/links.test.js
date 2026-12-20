import { describe, expect, it } from "vitest";
import { catalogUrl, orderUrl, rebrickableSetUrl, storeLotLinks } from "../../src/lib/links.jsx";
import { slimMessages, orderMessages } from "../../functions/_lib/bricklink.js";
import { onRequestGet as messagesApi } from "../../functions/api/order-messages.js";

describe("links", () => {
  it("builds catalog, Rebrickable, order and store lot links", () => {
    expect(catalogUrl({ type: "PART", item_no: "3001", color_id: 5 })).toBe("https://www.bricklink.com/v2/catalog/catalogitem.page?P=3001&C=5");
    expect(catalogUrl({ type: "SET", item_no: "21028-1" })).toBe("https://www.bricklink.com/v2/catalog/catalogitem.page?S=21028-1");
    expect(catalogUrl({ type: "GEAR", item_no: "x" })).toBeNull();
    expect(rebrickableSetUrl("21028")).toBe("https://rebrickable.com/sets/21028-1/");
    expect(rebrickableSetUrl("sh0742")).toBeNull();
    expect(orderUrl(12345)).toBe("https://www.bricklink.com/orderDetail.asp?ID=12345");
    expect(storeLotLinks({ lot: { N: 7 } }).map((l) => l.label)).toEqual(["My lot (new)"]);
  });
});

describe("order messages", () => {
  it("keeps text only, oldest first", () => {
    const list = slimMessages([
      { from: "buyer", to: "me", subject: "Shipping?", body: "How much to B3K?", dateSent: "2026-12-20T10:00:00Z", extra: "x" },
      { from: "me", to: "buyer", subject: "Re", body: "Hi", dateSent: "2026-12-19T10:00:00Z" },
    ]);
    expect(list.map((m) => m.from)).toEqual(["me", "buyer"]);
    expect(list[1]).toEqual({ from: "buyer", to: "me", subject: "Shipping?", body: "How much to B3K?", date: "2026-12-20T10:00:00Z" });
  });

  it("asks BrickLink for one order's messages and rejects odd ids", async () => {
    const env = { DASHBOARD_KV: {}, BL_CONSUMER_KEY: "a", BL_CONSUMER_SECRET: "b", BL_TOKEN: "c", BL_TOKEN_SECRET: "d" };
    const urls = [];
    const fetchImpl = async (url) => {
      urls.push(url);
      return new Response(JSON.stringify({ meta: { code: 200 }, data: [] }), { status: 200 });
    };
    expect(await orderMessages(env, 99, fetchImpl)).toEqual([]);
    expect(urls).toEqual(["https://api.bricklink.com/api/store/v1/orders/99/messages"]);
    await expect(orderMessages(env, "1/../2", fetchImpl)).rejects.toThrow("Unknown order");
  });

  it("is admin-only", async () => {
    const call = (email) => messagesApi({ request: new Request("https://x/api/order-messages?id=1"), env: { ADMIN_EMAILS: "boss@x.com" }, data: { email } });
    expect((await call("other@x.com")).status).toBe(403);
    expect((await call("boss@x.com")).status).toBe(503);
  });
});
