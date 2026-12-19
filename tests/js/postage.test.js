import { describe, expect, it } from "vitest";
import { planStamps, postageFor } from "../../src/lib/postage.js";

const stock = ({ c5 = 0, c130 = 0 } = {}) => [
  { id: "perm", cents: 124, qty: 50 },
  { id: "over", cents: 261, qty: 30 },
  { id: "c130", cents: 130, qty: c130 },
  { id: "c5", cents: 5, qty: c5 },
];
const counts = (plan) => Object.fromEntries(plan.picks.map((p) => [p.id, p.count]));

describe("postageFor", () => {
  it("uses the oversize bands, inclusive at the top", () => {
    expect(postageFor(100).cents).toBe(261);
    expect(postageFor(100.5).cents).toBe(429);
    expect(postageFor(500).cents).toBe(736);
    expect(postageFor(501).tooHeavy).toBe(true);
  });
  it("uses flat-letter rates up to 50 g, then oversize", () => {
    expect(postageFor(30, "standard").cents).toBe(124);
    expect(postageFor(31, "standard").cents).toBe(175);
    expect(postageFor(51, "standard")).toMatchObject({ cents: 261, size: "oversize" });
  });
  it("gives nothing for an empty weight", () => {
    expect(postageFor(0)).toBeNull();
  });
});

describe("planStamps", () => {
  it("covers one oversize envelope with one oversize stamp", () => {
    expect(counts(planStamps(261, stock()))).toEqual({ over: 1 });
  });
  it("makes the exact amount from small stamps when it can", () => {
    const plan = planStamps(429, stock({ c5: 20, c130: 4 }));
    expect(plan.over).toBe(0);
    expect(plan.total).toBe(429);
  });
  it("prefers the least overpay, then the fewest stamps", () => {
    // 175 = 124 + 51: with only 5c stamps spare, 124 + 11 x 5c = 179 beats a second permanent (248)
    const plan = planStamps(175, stock({ c5: 11 }));
    expect(counts(plan)).toEqual({ perm: 1, c5: 11 });
    expect(plan.over).toBe(4);
  });
  it("stays within the stock on hand", () => {
    const plan = planStamps(261, [{ id: "perm", cents: 124, qty: 2 }, { id: "c5", cents: 5, qty: 1 }]);
    expect(plan).toBeNull();
  });
});
