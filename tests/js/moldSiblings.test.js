import { describe, expect, it } from "vitest";
import { moldSiblings } from "../../src/lib/storeInventory.jsx";

const items = {
  "P|4589|5": { N: 0, U: 3, lots: 1 },
  "P|4589|1": { N: 2, U: 0, lots: 1 },
  "P|3062b|5": { N: 0, U: 1, lots: 1 },
  "P|3001|5": { N: 0, U: 9, lots: 1 },
};

describe("moldSiblings", () => {
  it("finds the same color under a neighbouring mold letter, both directions", () => {
    expect(moldSiblings(items, { type: "P", item_no: "4589b", color_id: 5 })).toEqual([{ item_no: "4589", N: 0, U: 3 }]);
    expect(moldSiblings(items, { type: "P", item_no: "3062", color_id: 5 })).toEqual([{ item_no: "3062b", N: 0, U: 1 }]);
  });

  it("ignores other colors, other parts and exact matches", () => {
    expect(moldSiblings(items, { type: "P", item_no: "4589b", color_id: 9 })).toEqual([]);
    expect(moldSiblings(items, { type: "P", item_no: "3001b", color_id: 1 })).toEqual([]);
    expect(moldSiblings(items, { type: "P", item_no: "4589", color_id: 5 })).toEqual([]);
    expect(moldSiblings(items, { type: "M", item_no: "4589b", color_id: 5 })).toEqual([]);
  });
});
