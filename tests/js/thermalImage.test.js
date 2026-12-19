import { describe, expect, it } from "vitest";
import { contentBounds, ditherGray, hardenGray } from "../../src/lib/thermalImage.js";

const fill = (n, v) => new Uint8Array(n).fill(v);

describe("contentBounds", () => {
  it("trims the empty white border around the subject", () => {
    const w = 100, h = 60;
    const photo = new Uint8Array(w * h).fill(255);
    for (let y = 20; y < 40; y++) for (let x = 30; x < 70; x++) photo[y * w + x] = 50;
    expect(contentBounds(photo, w, h, { margin: 0 })).toEqual({ x: 30, y: 20, width: 40, height: 20 });
  });
  it("keeps the whole image when it is blank", () => {
    expect(contentBounds(new Uint8Array(20).fill(255), 5, 4)).toEqual({ x: 0, y: 0, width: 5, height: 4 });
  });
});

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
    const flat = Uint8Array.from({ length: 400 }, (_, i) => (i % 2 ? 90 : 160));
    const out = ditherGray(flat, 20, 20, { sharpen: 0, contrast: 1, gamma: 1 });
    const black = out.filter((v) => v === 0).length;
    expect(black).toBeGreaterThan(120);
    expect(black).toBeLessThan(280);
  });

  it("keeps fine detail in a light photo instead of washing it to white", () => {
    // light grey 'brick' (200) with a slightly darker line (170) across it, on white
    const w = 40, h = 40;
    const photo = new Uint8Array(w * h).fill(255);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) photo[y * w + x] = y === 20 ? 170 : 200;
    const out = ditherGray(photo, w, h);
    const inside = out.filter((_, i) => i % w >= 10 && i % w < 30 && Math.floor(i / w) >= 10 && Math.floor(i / w) < 30);
    expect(inside.some((v) => v === 0)).toBe(true);
    expect(out[0]).toBe(255);
  });
});
