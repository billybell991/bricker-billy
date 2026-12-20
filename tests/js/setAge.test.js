import { describe, expect, it } from "vitest";
import { setAge } from "../../src/lib/setAge.js";

const now = new Date("2026-12-20T00:00:00Z");

describe("setAge", () => {
  it("counts years since release and flags older sets", () => {
    expect(setAge(2026, now)).toMatchObject({ years: 0, older: false, text: "Released 2026" });
    expect(setAge(2025, now)).toMatchObject({ years: 1, older: false, text: "Released 2025 · 1 yr old" });
    expect(setAge(2019, now)).toMatchObject({ years: 7, older: true });
  });

  it("returns nothing for an unknown year", () => {
    expect(setAge(undefined, now)).toBeNull();
    expect(setAge(0, now)).toBeNull();
  });
});
