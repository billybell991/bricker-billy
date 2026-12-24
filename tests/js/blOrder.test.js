import { describe, expect, it } from "vitest";
import { COLORS_A_Z, colorType, compareInventory, compareNames } from "../../src/lib/blOrder.js";

const sortedNames = (names) => [...names].sort(compareNames);

describe("BrickLink inventory order", () => {
  it("orders part names the way BrickLink lists them (set 75300-1, Black and Light Bluish Gray)", () => {
    const black = [
      "Bracket 1 x 2 - 1 x 2 Inverted",
      "Bracket 1 x 2 - 2 x 2",
      "Brick, Modified 1 x 1 with Stud on Side",
      "Dish 2 x 2 Inverted (Radar)",
      "Minifigure, Weapon Gun, Blaster SW Small with Scope",
      "Minifigure, Weapon Gun, Blaster SW Standard",
      "Panel 1 x 2 x 1 with Rounded Corners",
      "Plate 2 x 2",
      "Plate 2 x 4",
      "Plate 2 x 6",
      "Plate 2 x 8",
      "Plate 2 x 16",
      "Plate 6 x 10",
      "Plate, Modified 1 x 2 with 1 Stud with Groove and Bottom Stud Holder (Jumper)",
      "Plate, Round 1 x 1",
      "Plate, Round 1 x 1 with Bar Handle",
    ];
    expect(sortedNames([...black].reverse())).toEqual(black);
    const gray = ["Plate 1 x 1", "Plate 1 x 2", "Plate 1 x 6", "Plate 1 x 10", "Plate 2 x 2 Corner", "Plate 2 x 3", "Plate, Modified 1 x 2 with Bar Handle on End", "Slope 30 1 x 1 x 2/3", "Slope 33 3 x 2", "Slope, Curved 2 x 2 x 2/3"];
    expect(sortedNames([...gray].reverse())).toEqual(gray);
  });

  it("puts a space before a number first (BrickLink: 'Panel Fairing # 4' before '#13')", () => {
    expect(compareNames("Technic, Panel Fairing # 4 Small", "Technic, Panel Fairing #13 Large")).toBeLessThan(0);
  });

  it("lists 'Bar 3L' parts before 'Bar 1 x 3' parts (set 75192-1, Light Bluish Gray)", () => {
    const bars = ["Bar 1L with Top Stud and 2 Side Studs (Connector Perpendicular)", "Bar 3L (Bar Arrow)", "Bar 6L with Stop Ring", "Bar 12L with 1 x 2 Plate End Hollow Studs and 1 x 1 Round Plate End", "Bar 1 x 3 with Clip and Stud Holder (Robot Arm)", "Bar 7 x 3 with 2 U Clips (Ladder)", "Bar Holder with Handle"];
    const items = bars.map((name, n) => ({ type: "P", item_no: String(n), name, color_id: 86 }));
    expect([...items].reverse().sort(compareInventory).map((i) => i.name)).toEqual(bars);
  });

  it("orders colors: Not Applicable, solids A-Z, then Trans-, Chrome, Pearl, Metallic (set 71040-1)", () => {
    const id = (name) => COLORS_A_Z.find((c) => c.name === name).id;
    const names = ["Black", "Blue", "Dark Bluish Gray", "Tan", "White", "Yellow", "Trans-Brown", "Trans-Clear", "Trans-Red", "Chrome Gold", "Flat Silver", "Pearl Dark Gray", "Pearl Gold", "Metallic Gold"];
    const items = names.map((n) => ({ type: "P", item_no: "1", name: "Plate 1 x 1", color_id: id(n) }));
    items.unshift({ type: "P", item_no: "1", name: "Sticker", color_id: 0 });
    const shuffled = [...items].reverse();
    expect(shuffled.sort(compareInventory).map((i) => i.color_id)).toEqual(items.map((i) => i.color_id));
    expect(colorType(0)).toBeLessThan(colorType(id("Black")));
    expect(colorType(id("White"))).toBeLessThan(colorType(id("Trans-Clear")));
  });

  it("lists parts, then minifigures, then spares; same color and name fall back to part number", () => {
    const plate = { type: "P", item_no: "3024", name: "Plate 1 x 1", color_id: 11 };
    const fig = { type: "M", item_no: "sw0001", name: "Stormtrooper", color_id: 0 };
    const spare = { ...plate, spare: true };
    expect([spare, fig, plate].sort(compareInventory)).toEqual([plate, fig, spare]);
    const a = { ...plate, item_no: "3024" };
    const b = { ...plate, item_no: "30008" };
    expect([b, a].sort(compareInventory).map((i) => i.item_no)).toEqual(["3024", "30008"]);
  });
});

describe("color pick list", () => {
  it("is alphabetical", () => {
    const names = COLORS_A_Z.map((c) => c.name);
    expect(names.slice(0, 3)).toEqual([...names.slice(0, 3)].sort());
    expect(names.indexOf("Black")).toBeLessThan(names.indexOf("Blue"));
    expect(names.indexOf("Blue")).toBeLessThan(names.indexOf("White"));
  });
});
