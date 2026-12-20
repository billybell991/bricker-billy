import { describe, expect, it } from "vitest";
import { monthlySales, salesTotals, soldTotals, themeReturns } from "../../src/lib/sales.js";
import { salesOrders, slimSale } from "../../functions/_lib/bricklink.js";
import { onRequestGet as sales } from "../../functions/api/sales.js";

describe("slimSale", () => {
  it("keeps money only and prefers the display currency amounts", () => {
    const s = slimSale({ order_id: 7, date_ordered: "2026-12-02T10:00:00Z", status: "Completed", buyer_name: "X", total_count: 3, unique_count: 2, cost: { currency_code: "USD", subtotal: "10", grand_total: "12" }, disp_cost: { currency_code: "CAD", subtotal: "13.50", shipping: "3", grand_total: "17", final_total: "16.50" } });
    expect(s).toEqual({ order_id: 7, date: "2026-12-02T10:00:00Z", status: "COMPLETED", items: 3, lots: 2, subtotal: 13.5, shipping: 3, total: 16.5, currency: "CAD" });
  });
});

describe("monthlySales", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const order = (date, total, items = 1) => ({ date, total, items, subtotal: total - 2, shipping: 2 });

  it("covers the last 12 months, includes empty ones and ignores older orders", () => {
    const months = monthlySales([order("2026-12-01T00:00:00Z", 20), order("2026-12-19T00:00:00Z", 30, 2), order("2026-01-05T00:00:00Z", 10), order("2025-11-30T00:00:00Z", 99)], 12, now);
    expect(months).toHaveLength(12);
    expect(months[0].month).toBe("2026-01");
    expect(months.at(-1)).toMatchObject({ month: "2026-12", orders: 2, items: 3, total: 50 });
    expect(months[1].orders).toBe(0);
  });

  it("totals the fee on item sales only", () => {
    const t = salesTotals(monthlySales([order("2026-12-01T00:00:00Z", 102)], 12, now), "10");
    expect(t).toMatchObject({ orders: 1, subtotal: 100, shipping: 2, total: 102, average: 102, fees: 10 });
  });
});

describe("themeReturns", () => {
  it("compares realized and predicted return per theme and skips unknown costs", () => {
    const rows = themeReturns(
      [{ theme: "Star Wars", cost: 100, sold_for: 150 }, { theme: "Star Wars", cost: 0, sold_for: 40 }],
      [{ theme: "Star Wars", cost: 50, current_value: 100 }, { theme: "City", cost: 20, current_value: 20 }]
    );
    expect(rows[0]).toMatchObject({ theme: "Star Wars", sold: 2, realized: 50, stock: 1, predicted: 100 });
    expect(rows[1]).toMatchObject({ theme: "City", sold: 0, realized: null, predicted: 0 });
    expect(soldTotals([{ cost: 100, sold_for: 150 }])).toEqual({ count: 1, revenue: 150, profit: 50, realized: 50 });
  });
});

describe("salesOrders", () => {
  it("asks for filed and unfiled orders and merges them without duplicates", async () => {
    const kv = { get: async () => null, put: async () => {} };
    const env = { DASHBOARD_KV: kv, BL_CONSUMER_KEY: "a", BL_CONSUMER_SECRET: "b", BL_TOKEN: "c", BL_TOKEN_SECRET: "d" };
    const urls = [];
    const fetchImpl = async (url) => {
      urls.push(url);
      const data = url.includes("filed=true") ? [{ order_id: 1, date_ordered: "2026-01-01", cost: { subtotal: "5" } }, { order_id: 2, date_ordered: "2026-02-01", cost: {} }] : [{ order_id: 2, date_ordered: "2026-02-01", cost: {} }];
      return new Response(JSON.stringify({ meta: { code: 200 }, data }), { status: 200 });
    };
    const result = await salesOrders(env, { fresh: true }, fetchImpl);
    expect(result.orders.map((o) => o.order_id)).toEqual([2, 1]);
    expect(urls.every((u) => u.includes("status=shipped,received,completed"))).toBe(true);
  });
});

describe("/api/sales", () => {
  it("is admin-only and needs BrickLink credentials", async () => {
    const call = (env, email) => sales({ request: new Request("https://x/api/sales"), env, data: { email } });
    expect((await call({ ADMIN_EMAILS: "boss@x.com" }, "other@x.com")).status).toBe(403);
    expect((await call({ ADMIN_EMAILS: "boss@x.com" }, "boss@x.com")).status).toBe(503);
  });
});
