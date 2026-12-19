import { describe, expect, it } from "vitest";
import { ditherGray, hardenGray } from "../../src/lib/thermalImage.js";

const fill = (n, v) => new Uint8Array(n).fill(v);

describe("hardenGray", () => {
  it("makes the grey edges of thin bars solid black and leaves paper white", () => {
    expect(Array.from(hardenGray(Uint8Array.from([0, 100, 170, 179, 180, 230, 255]), 180))).toEqual([0, 0, 0, 0, 255, 255, 255]);
  });
});

describe("ditherGray", () => {
  it("returns only pure black or white", () => {
    const gray = Uint8Array.from({ length: 400 }, (_, i) => (i * 7) % 256);
    expect(new Set(ditherGray(gray, 20, 20))).toEqual(new Set([0, 255]));
  });

  it("keeps a white background white and black ink black", () => {
    expect(ditherGray(fill(100, 255), 10, 10).every((v) => v === 255)).toBe(true);
    const mixed = new Uint8Array(100).fill(255);
    mixed.fill(0, 0, 20);
    const out = ditherGray(mixed, 10, 10);
    expect(out.slice(0, 20).every((v) => v === 0)).toBe(true);
    expect(out.slice(20).every((v) => v === 255)).toBe(true);
  });

  it("turns mid-grey into roughly half black dots", () => {
    const out = ditherGray(Uint8Array.from({ length: 400 }, (_, i) => (i < 200 ? 0 : 255)).map((v, i) => (i % 2 ? 90 : 160)), 20, 20, 1);
    const black = out.filter((v) => v === 0).length;
    expect(black).toBeGreaterThan(120);
    expect(black).toBeLessThan(280);
  });
});
