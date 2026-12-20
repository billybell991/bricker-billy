import { describe, expect, it } from "vitest";
import { bulkItemNo, bulkRequest, bulkRows } from "../../src/lib/bulkSets.js";

const set = (over) => ({ id: "a", set_id: "75192-1", set_number: "75192", name: "Falcon", condition: "new", signal: "Hold", current_value: 100, profit: 10, ...over });

describe("bulkRows", () => {
  it("groups copies of the same set and condition and skips listed or non-set rows", () => {
    const rows = bulkRows([
      set({ id: "a" }),
      set({ id: "b" }),
      set({ id: "c", selling_on: "BL" }),
      set({ id: "d", selling_on: "FB" }),
      set({ id: "e", condition: "used" }),
      set({ id: "f", set_id: "sh244", set_number: "sh244" }),
    ]);
    expect(rows.map((r) => [r.key, r.quantity])).toEqual([["75192-1|new", 3], ["75192-1|used", 1]]);
  });

  it("shows the best signal when copies differ", () => {
    const [row] = bulkRows([set({ id: "a", signal: "Hold" }), set({ id: "b", signal: "Strong Sell" })]);
    expect([row.quantity, row.signal]).toEqual([2, "Strong Sell"]);
  });

  it("prices at 90% of the average, blank without data, best signal first", () => {
    const rows = bulkRows([
      set({ id: "a", set_id: "1-1", set_number: "1", signal: "Hold", current_value: 0 }),
      set({ id: "b", set_id: "2-1", set_number: "2", signal: "Strong Sell", current_value: 50 }),
    ]);
    expect(rows.map((r) => [r.set.set_number, r.suggested])).toEqual([["2", 45], ["1", 0]]);
  });
});

describe("bulkRequest", () => {
  it("sends new sets as sealed and used sets as complete", () => {
    const [n, u] = bulkRows([set({ id: "a" }), set({ id: "b", condition: "used" })]);
    expect(bulkRequest(n, "45")).toMatchObject({ set_no: "75192-1", condition: "N", completeness: "S", quantity: 1, unit_price: 45 });
    expect(bulkRequest(u, "30")).toMatchObject({ condition: "U", completeness: "C" });
    expect(bulkItemNo({ set_number: "21045" })).toBe("21045-1");
  });
});
