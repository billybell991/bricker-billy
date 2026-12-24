import { describe, expect, it } from "vitest";
import { createLot, looseCounts, looseKey } from "../../src/lib/looseParts.js";
import { evaluateCompletion, missingPriceItem, setPriceItem } from "../../src/lib/setDecision.js";
import { priceKey } from "../../src/lib/looseParts.js";

const part = (item_no, color_id, qty) => ({ item: { type: "P", item_no, color_id }, qty });
const fig = (item_no, qty = 1) => ({ item: { type: "M", item_no, color_id: 0 }, qty });
const entry = (avg) => ({ avg, source: "sold", qty_sold: 10 });
const pricesFor = (setAvg, rows) => ({
  [priceKey(setPriceItem("75092-1"))]: entry(setAvg),
  ...Object.fromEntries(rows.map(([{ item }, avg]) => [priceKey(missingPriceItem(item)), entry(avg)])),
});

describe("loose parts matching a set's missing pieces", () => {
  it("adds up both conditions of the same part and color, and keeps the first remark", () => {
    const counts = looseCounts([
      createLot({ type: "P", item_no: "3001", color_id: 5, qty: 3, condition: "U", note: "bin 4" }),
      createLot({ type: "P", item_no: "3001", color_id: 5, qty: 2, condition: "N", note: "other" }),
      createLot({ type: "P", item_no: "3001", color_id: 1, qty: 9 }),
    ]);
    expect(counts[looseKey({ type: "P", item_no: "3001", color_id: 5 })]).toEqual({ qty: 5, note: "bin 4", where: [{ name: "", qty: 5 }] });
    expect(counts[looseKey({ type: "P", item_no: "3001", color_id: 1 })].qty).toBe(9);
  });

  it("matches minifigures by number only", () => {
    const counts = looseCounts([createLot({ type: "M", item_no: "sw0001", qty: 1 })]);
    expect(counts[looseKey({ type: "M", item_no: "sw0001", color_id: 99 })].qty).toBe(1);
  });
});

describe("evaluateCompletion", () => {
  it("says part it out when the set won't sell for 15% more than you'd have in it (paid + missing pieces, prices at 90% of the average)", () => {
    const missing = [fig("sw0001"), part("3001", 5, 4)];
    const prices = pricesFor(100, [[missing[0], 50], [missing[1], 1]]);
    const r = evaluateCompletion({ setId: "75092-1", missing, prices, costPaid: 40 });
    expect(r.setPrice.unit).toBe(90);
    expect(r.figValue).toBe(45);
    expect(r.buyValue).toBe(48.6); // 45 + 4 × 0.90
    expect(r.outlay).toBe(88.6);
    expect(r.needed).toBe(101.89);
    expect(r.verdict).toBe("partout");
  });

  it("says finish it when there is enough margin, and counts only the missing pieces when no cost is entered", () => {
    const missing = [part("3001", 5, 4)];
    const prices = pricesFor(100, [[missing[0], 1]]);
    const r = evaluateCompletion({ setId: "75092-1", missing, prices, costPaid: 60 });
    expect(r.outlay).toBe(63.6);
    expect(r.profit).toBe(26.4);
    expect(r.verdict).toBe("finish");
    expect(evaluateCompletion({ setId: "75092-1", missing, prices, costPaid: 80 }).verdict).toBe("partout");
    expect(evaluateCompletion({ setId: "75092-1", missing, prices }).paid).toBe(0);
  });

  it("charges nothing for pieces held as loose parts, sharing one pool between lines of the same part", () => {
    const missing = [part("3001", 5, 4), part("3001", 5, 3)];
    const prices = pricesFor(100, [[missing[0], 10]]);
    const loose = looseCounts([createLot({ type: "P", item_no: "3001", color_id: 5, qty: 5 })]);
    const r = evaluateCompletion({ setId: "75092-1", missing, prices, loose });
    expect(r.coveredPieces).toBe(5);
    expect(r.buyValue).toBe(18); // 2 left to buy at $9
    expect(r.lines.map((l) => l.covered)).toEqual([4, 1]);
  });

  it("does not guess while prices are missing", () => {
    const missing = [part("3001", 5, 1)];
    expect(evaluateCompletion({ setId: "75092-1", missing, prices: {} }).verdict).toBe("unknown");
    const noLine = evaluateCompletion({ setId: "75092-1", missing, prices: { [priceKey(setPriceItem("75092-1"))]: entry(100) } });
    expect(noLine.pending).toBe(1);
    const failed = evaluateCompletion({ setId: "75092-1", missing, prices: { [priceKey(setPriceItem("75092-1"))]: entry(100) }, failed: { [priceKey(missingPriceItem(missing[0].item))]: true } });
    expect(failed.unpriced).toBe(1);
  });

  it("is complete when nothing is missing", () => {
    expect(evaluateCompletion({ setId: "75092-1", missing: [] }).verdict).toBe("complete");
  });
});
