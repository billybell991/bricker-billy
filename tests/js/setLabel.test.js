import { describe, expect, it } from "vitest";
import { buildSetLabel, completeness, usedEntryFor } from "../../src/lib/setLabel.js";

const set = { id: "71395-1_0", set_id: "71395-1", set_number: "71395", name: "Question Mark Block", theme: "Super Mario", condition: "used" };
const part = (status, qty = 1) => ({ id: "p", item_no: "3001", status, qty });

describe("completeness", () => {
  it("says nothing when no parts list exists", () => {
    expect(completeness(null)).toBeNull();
    expect(completeness({ parts: [] })).toBeNull();
  });
  it("counts parts still missing by quantity", () => {
    expect(completeness({ parts: [part("needed", 2), part("ordered"), part("received")] })).toBe("Missing 3 parts");
    expect(completeness({ parts: [part("needed")] })).toBe("Missing 1 part");
  });
  it("is complete once everything is received", () => {
    expect(completeness({ parts: [part("received")] })).toBe("Complete");
  });
});

describe("buildSetLabel", () => {
  it("matches a Used Parts entry with or without the -1 suffix", () => {
    const entry = { set_id: "71395", box: true };
    expect(usedEntryFor([entry], set)).toBe(entry);
    expect(usedEntryFor([{ set_id: "71396-1" }], set)).toBeNull();
  });

  it("leaves out facts that are not known", () => {
    const label = buildSetLabel({ set });
    expect(label).toMatchObject({ number: "71395", pieces: null, year: null, minifigs: null, status: null, box: false });
  });

  it("typed values win over looked-up ones", () => {
    const info = { pieces: 1000, year: 2021, minifigs: 2, theme: "Super Mario" };
    expect(buildSetLabel({ set: { ...set, theme: "" }, info })).toMatchObject({ pieces: 1000, year: 2021, minifigs: 2, theme: "Super Mario" });
    expect(buildSetLabel({ set, info, edit: { pieces: "250", minifigs: "", name: " Mine ", theme: "Custom", note: " missing lid " } })).toMatchObject({
      pieces: 250,
      minifigs: 2,
      name: "Mine",
      theme: "Custom",
      note: "missing lid",
    });
  });

  it("swaps a placeholder name for the looked-up one", () => {
    const bare = { ...set, name: "Set 71395" };
    expect(buildSetLabel({ set: bare, info: { name: "Question Mark Block" } }).name).toBe("Question Mark Block");
    expect(buildSetLabel({ set: bare }).name).toBe("Set 71395");
    expect(buildSetLabel({ set, info: { name: "Other" } }).name).toBe("Question Mark Block");
  });

  it("drops a trailing listing note from the name", () => {
    expect(buildSetLabel({ set: { ...set, name: "AT-ST Raider (Open and in display)" } }).name).toBe("AT-ST Raider");
    expect(buildSetLabel({ set: { ...set, name: "(Only note)" } }).name).toBe("(Only note)");
  });

  it("reads box and instructions from the parts list entry", () => {
    const label = buildSetLabel({ set, entry: { box: true, instructions: false, parts: [part("needed")] } });
    expect(label).toMatchObject({ box: true, instructions: false, status: "Missing 1 part" });
  });
});
