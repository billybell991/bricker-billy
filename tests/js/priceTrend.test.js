import { describe, expect, it } from "vitest";
import { historyKey, priceTrend, sparkPoints } from "../../src/lib/priceTrend.js";

const today = new Date("2026-12-20T12:00:00Z");

describe("priceTrend", () => {
  it("compares the latest value with the one 30 days ago", () => {
    const t = priceTrend([["2026-10-01", 100], ["2026-11-10", 80], ["2026-12-15", 100]], today);
    expect(t).toMatchObject({ change: 25, since: "2026-11-10", flat: false });
    expect(t.series.at(-1)[1]).toBe(100);
  });

  it("falls back to the first point when the history is shorter than a month", () => {
    expect(priceTrend([["2026-12-05", 50], ["2026-12-18", 45]], today)).toMatchObject({ change: -10, since: "2026-12-05" });
  });

  it("says nothing without enough history", () => {
    expect(priceTrend(undefined, today)).toBeNull();
    expect(priceTrend([["2026-12-19", 50]], today)).toBeNull();
  });

  it("shows a long unchanged price as flat", () => {
    expect(priceTrend([["2026-03-07", 50]], today)).toMatchObject({ change: 0, flat: true });
  });
});

describe("helpers", () => {
  it("keys history by set and condition and scales the line into the box", () => {
    expect(historyKey({ set_id: "75192-1", condition: "used" })).toBe("75192-1|used");
    expect(historyKey({ set_id: "75192-1" })).toBe("75192-1|new");
    const pts = sparkPoints([[0, 10], [10, 20]], 100, 24, 2).split(" ");
    expect(pts).toEqual(["2.0,22.0", "98.0,2.0"]);
  });
});
