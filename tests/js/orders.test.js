import { describe, expect, it } from "vitest";
import { openOrders, slimOrder, summarizeInventory } from "../../functions/_lib/bricklink.js";
import { drawersForPart } from "../../src/lib/drawers.js";
import { onRequestGet as ordersApi } from "../../functions/api/orders.js";
import { binTag, cleanRemark, isBinTag, locate } from "../../src/lib/locations.js";
import { buildPicklist, pruneDone, storeKeyFor } from "../../src/lib/orders.js";

const memoryKv = () => {
  const store = new Map();
  return { get: async (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), put: async (k, v) => void store.set(k, v) };
};
const env = () => ({ DASHBOARD_KV: memoryKv(), BL_CONSUMER_KEY: "a", BL_CONSUMER_SECRET: "b", BL_TOKEN: "c", BL_TOKEN_SECRET: "d" });
const ok = (data) => ({ ok: true, status: 200, json: async () => ({ meta: { code: 200 }, data }) });

const part = (o = {}) => ({ type: "PART", item_no: "99999", color_id: 5, color_name: "Red", condition: "U", qty: 2, remarks: "", ...o });

describe("where an item is kept", () => {
  it("decodes BrickLink's escaped remarks", () => {
    expect(cleanRemark("Set#60316 &#40;Police Station&#41; &amp; more")).toBe("Set#60316 (Police Station) & more");
  });

  it("lets the remark win: craft boxes (variants folded), cabinet drawers and set-parts bags", () => {
    expect(locate(part({ remarks: "Head Gear" }))).toMatchObject({ zone: "craft", spot: "Headgear", source: "remark" });
    expect(locate(part({ remarks: "Torsos 2" }))).toMatchObject({ zone: "craft", spot: "Torsos 2" });
    expect(locate(part({ remarks: "Misc. Slopes" }))).toMatchObject({ zone: "cabinets", spot: "Parts cabinet (top left) · Misc. Slopes" });
    for (const remarks of ["Set#7050 &#40;Alien Defender&#41;", "76231 - Marvel 2022 Advent Calendar", "From Set 70818 (2) Double-Decker Couch", "Doc Ock&#39;s Fusion Lab &#40;4857&#41;"]) {
      expect(locate(part({ remarks }))).toMatchObject({ zone: "setparts", source: "remark" });
    }
    expect(locate(part({ remarks: "From Set 70818 (2) Double-Decker Couch" })).spot).toBe("drawer 4 · bag 70818");
    expect(locate(part({ remarks: "From set 7050 Alien Defender" })).spot).toBe("drawer 3 · bag 7050");
    expect(locate(part({ remarks: "Set#12345 (Something)" })).spot).toBe("drawer 3 or 4 · bag 12345");
    expect(locate(part({ remarks: "Set#60316 &#40;Police Station&#41;" }))).toMatchObject({ zone: "partedout", spot: "bag 60316" });
    expect(locate(part({ remarks: "Set#7264 (Imperial Inspection)" }))).toMatchObject({ zone: "partedout", spot: "bag 7264" });
    expect(locate(part({ remarks: "Set#3409 &#40;Championship Challenge&#41;" }))).toMatchObject({ zone: "bookshelf", spot: "middle shelf · set 3409 part-out" });
    expect(locate(part({ item_no: "3033" }))).toMatchObject({ zone: "bookshelf", spot: "bottom shelf · big plates (black tray)" });
  });

  it("says so when a part has no tag, and shows free-text notes as they are", () => {
    expect(locate(part())).toMatchObject({ zone: "cabinets", source: "unmapped" });
    expect(locate(part({ remarks: "Spare parts" }))).toMatchObject({ source: "unmapped" });
    expect(locate(part({ remarks: "In with boxed used sets on top-right" }))).toMatchObject({ zone: "other", spot: "In with boxed used sets on top-right" });
  });

  it("finds drawers by part number and color sticker", () => {
    const at = (item_no, color_name) => locate(part({ item_no, color_name })).spot;
    expect(at("3001", "Red")).toBe("Big bins");
    expect(at("3005", "Blue")).toBe("Parts cabinet (top left) · 3005 Blues");
    expect(at("3005", "Lime")).toBe("Parts cabinet (top left) · 3005 Greens");
    expect(at("3005", "Dark Bluish Gray")).toBe("Parts cabinet (top left) · 3005");
    expect(at("3005", "Light Bluish Gray")).toBe("Parts cabinet (top left) · 3005 Black/White/Lt Grey/Clear");
    expect(at("3005", "Dark Azure")).toBe("Parts cabinet (top left) · 3005 Blues");
    expect(at("3005", "Reddish Brown")).toBe("Parts cabinet (top left) · 3005 Red/Brown/Tan");
    expect(at("3005", "Dark Tan")).toBe("Parts cabinet (top left) · 3005 Red/Brown/Tan");
    expect(at("3005", "Yellowish Green")).toBe("Parts cabinet (top left) · 3005 Greens");
    expect(at("3005", "Bright Light Orange")).toBe("Parts cabinet (top left) · 3005 Yellow/Orange");
    expect(at("4073", "Dark Bluish Gray")).toBe("Parts cabinet (top left) · 4073 White/Greys/Black");
    expect(at("4073", "Dark Red")).toBe("Parts cabinet (top left) · 4073 Red/Clear");
    expect(at("4073", "Trans-Clear")).toBe("Parts cabinet (top left) · 4073 Red/Clear");
    expect(at("4073", "Trans-Green")).toBe("Parts cabinet (top left) · 4073 Misc. Clear");
    expect(at("4073", "Pearl Gold")).toBe("Parts cabinet (top left) · 4073 Metallic");
    expect(at("4073", "Bright Pink")).toBe("Parts cabinet (top left) · 4073 Misc.");
    expect(at("3622", "Dark Bluish Gray")).toBe("Parts cabinet (top left) · 3622 Misc.");
    expect(at("3070b", "Red")).toBe("Parts cabinet (top left) · 3070 Tile 1x1");
    expect(at("43093", "Blue")).toBe("Parts cabinet (top left) · 3749 Pin axle");
    expect(at("2431", "Black")).toBe("Parts cabinet (top right) · 2431 Tile 1x4");
    expect(at("3010", "Lime")).toBe("Parts cabinet (bottom left) · 3010 Greens");
    expect(at("3010", "Blue")).toBe("Parts cabinet (bottom left) · 3010 Red/Blue");
    expect(at("3010", "Orange")).toBe("Parts cabinet (bottom left) · 3010 Yellow/Misc.");
    expect(at("3623", "Light Bluish Gray")).toBe("Parts cabinet (bottom left) · 3623 Black/White/Greys");
    expect(at("3623", "Bright Pink")).toBe("Parts cabinet (bottom left) · 3623 Misc.");
    expect(at("3034", "Tan")).toBe("Parts cabinet (bottom left) · 3034 Greys/White/Black/Tans");
    expect(at("3832", "Dark Bluish Gray")).toBe("Parts cabinet (bottom left) · 3832 Greys");
    expect(at("3832", "Red")).toBe("Parts cabinet (bottom left) · 3832 Misc.");
    expect(at("4265c", "Light Gray")).toBe("Parts cabinet (bottom left) · 32123 Bush 1/2 smooth");
    expect(at("61409", "Yellow")).toBe("Parts cabinet (bottom left) · 61409 Cheese grater slope 18° 2x1");
    expect(at("3039", "Light Bluish Gray")).toBe("Parts cabinet (bottom right) · 3039 Greys");
    expect(at("3039", "Dark Blue")).toBe("Parts cabinet (bottom right) · 3039 Blues");
    expect(at("3039", "Yellow")).toBe("Parts cabinet (bottom right) · 3039 Misc.");
    expect(at("3298", "Red")).toBe("Parts cabinet (bottom right) · 3298 Red");
    expect(at("3941", "Tan")).toBe("Parts cabinet (bottom right) · 3941 White/Brown");
    expect(at("4032", "Light Gray")).toBe("Parts cabinet (bottom right) · 4032 White/Black/Greys");
    expect(at("4032", "Green")).toBe("Parts cabinet (bottom right) · 4032 Misc.");
    expect(at("553", "Red")).toBe("Parts cabinet (bottom right) · 553 Dome 2x2");
    expect(at("53451", "Black")).toBe("Blue cabinet (on the white shelf) · 53451 Barb, small");
    expect(at("43722", "Red")).toBe("Blue cabinet (on the white shelf) · 43723 Wedge plates 3x2 L/R (bin)");
    expect(at("6565", "Black")).toBe("Parts cabinet (bottom right) · 6565 Wedges 3x2 and 4x2, left / right");
    expect(at("11477", "Black")).toBe("Parts cabinet (bottom right) · 11477 Curved 2x1");
    expect(locate(part({ item_no: "3004pr0001" })).source).toBe("unmapped");
    expect(locate(part({ item_no: "3005", remarks: "Weapons" })).zone).toBe("craft");
  });

  it("places untagged minifig parts by their BrickLink name; a remark or the cabinet photos win over the name", () => {
    const at = (name, o = {}) => locate(part({ name, ...o }));
    expect(at("Minifigure, Head Alien with SW Klatooinian Raider Pattern")).toMatchObject({ zone: "craft", spot: "Heads", source: "rule" });
    expect(at("Minifigure, Headgear Hat, Wide Brim").spot).toBe("Headgear");
    expect(at("Torso SW Robe, Dark Tan Undershirt").spot).toBe("Torsos 2");
    expect(at("Hips and Legs with SW Dark Tan Worn Robe Pattern").spot).toBe("Legs");
    expect(at("Minifigure Armor Neck").spot).toBe("Back Gear");
    expect(at("Minifigure, Weapon Blaster").spot).toBe("Weapons");
    expect(at("Minifigure, Head Alien", { remarks: "Special Pieces" })).toMatchObject({ spot: "Special Pieces", source: "remark" });
    expect(at("Minifigure, Weapon Lightsaber Hilt", { item_no: "64567" })).toMatchObject({ zone: "cabinets", source: "rule" });
    expect(at("Plate 2 x 2")).toMatchObject({ source: "unmapped" });
    expect(locate(part({ item_no: "3626pb2489" }))).toMatchObject({ source: "unmapped" });
  });

  it("knows which remarks are bin tags and what to write in a new lot's remark", () => {
    for (const tag of ["Torsos 2", "Head Gear", "Misc. Connectors", "Minifigures"]) expect(isBinTag(tag)).toBe(true);
    for (const text of ["", "Set#60316 (Police Station)", "Spare parts", "Faded print"]) expect(isBinTag(text)).toBe(false);
    expect(binTag(part({ name: "Minifigure, Head Alien" }))).toBe("Heads");
    expect(binTag(part({ remarks: "Head Gear" }))).toBe("Headgear");
    expect(binTag(part({ remarks: "Misc. Connectors" }))).toBe("Misc. Connectors");
    expect(binTag(part({ item_no: "3001", name: "Brick 2 x 4" }))).toBe("");
    expect(binTag(part({ remarks: "Set#60316 (Police Station)" }))).toBe("");
    expect(binTag({ type: "MINIFIG", item_no: "sw1057" })).toBe("Minifigures");
    expect(binTag({ type: "MINIFIG", item_no: "coldis2-13" })).toBe("");
  });

  it("places minifigs by prefix and sets by condition, theme and number", () => {
    expect(locate({ type: "MINIFIG", item_no: "cty0816", condition: "U" })).toMatchObject({ zone: "minifigs", spot: "CTY" });
    expect(locate({ type: "MINIFIG", item_no: "coldis2-13", condition: "N" })).toMatchObject({ zone: "cart" });
    expect(locate({ type: "SET", item_no: "col15-14", condition: "N", remarks: "Minifigures" })).toMatchObject({ zone: "cart" });
    const themes = { 75300: "Star Wars", 71043: "Harry Potter", 21045: "Architecture" };
    expect(locate({ type: "SET", item_no: "75300-1", condition: "N" }, { themes })).toMatchObject({ zone: "sealed", spot: "columns 1-2, top rows · Star Wars" });
    expect(locate({ type: "SET", item_no: "21045-1", condition: "N" }, { themes })).toMatchObject({ zone: "sealed", spot: "column 2, bottom slot · Architecture" });
    const at2 = (theme) => locate({ type: "SET", item_no: "1-1", condition: "N" }, { themes: { 1: theme } }).spot;
    expect(at2("City")).toBe("column 7, second slot (Creator/City) · City");
    expect(at2("The Batman")).toBe("columns 3-4, bottom (Marvel/DC) · The Batman");
    expect(at2("Super Mario")).toBe("columns 5-6, middle (video games) · Super Mario");
    expect(at2("Speed Champions")).toBe("columns 5-6, lower · Speed Champions");
    expect(at2("GWP")).toBe("column 7, top slot (VIP/GWP) · GWP");
    expect(at2("Technic")).toBe("Technic (location not set)");
    expect(locate({ type: "SET", item_no: "76100-1", condition: "U" })).toMatchObject({ zone: "usedsets", spot: "bag 76100" });
    expect(locate({ type: "SET", item_no: "60117-1", condition: "U" })).toMatchObject({ zone: "smalltub", spot: "bag 60117" });
    expect(locate({ type: "SET", item_no: "30637-1", condition: "N" })).toMatchObject({ zone: "cart", spot: "drawer 3 (polybags up to 30691)" });
    expect(locate({ type: "SET", item_no: "30700-1", condition: "N" }).spot).toBe("drawer 4 (polybags 30692-30726)");
    expect(locate({ type: "SET", item_no: "30735-1", condition: "N" }).spot).toBe("drawer 5 (polybags 30727+)");
    expect(locate({ type: "MINIFIG", item_no: "coldis2-13", condition: "N" }).spot).toBe("drawer 1 (complete CMFs)");
  });
});

describe("find and store summary", () => {
  it("keeps the first lot remark with each store item", () => {
    const items = summarizeInventory([
      { inventory_id: 1, item: { no: "3001", type: "PART" }, color_id: 5, quantity: 2, new_or_used: "U", remarks: "" },
      { inventory_id: 2, item: { no: "3001", type: "PART" }, color_id: 5, quantity: 1, new_or_used: "N", remarks: "Weapons" },
    ]);
    expect(items["P|3001|5"].remarks).toBe("Weapons");
  });

  it("lists every drawer a part can go in", () => {
    expect(drawersForPart("3034")).toEqual([
      "Parts cabinet (bottom left) · 3034 Greys/White/Black/Tans",
      "Parts cabinet (bottom left) · 3034 Red",
      "Parts cabinet (bottom left) · 3034 Misc.",
    ]);
    expect(drawersForPart("3001")).toEqual(["Big bins"]);
    expect(drawersForPart("99999")).toEqual([]);
  });
});

describe("picklist", () => {
  const order = (id, items) => ({ order_id: id, items });

  it("totals the same item across orders and walks the zones from the desk outwards", () => {
    const list = buildPicklist([
      order(1, [part({ remarks: "Weapons", item_no: "2570", qty: 1 }), part({ item_no: "3001", qty: 4 })]),
      order(2, [part({ remarks: "Weapons", item_no: "2570", qty: 3 }), { type: "MINIFIG", item_no: "sh0742", condition: "U", qty: 1, remarks: "" }]),
    ]);
    expect(list.map((g) => g.zone)).toEqual(["minifigs", "cabinets", "craft"]);
    const weapons = list[2].rows[0];
    expect(weapons).toMatchObject({ item_no: "2570", qty: 4, spot: "Weapons" });
    expect(weapons.orders).toEqual([{ order_id: 1, qty: 1 }, { order_id: 2, qty: 3 }]);
  });

  it("keeps different colors and conditions apart and unmapped rows last in a zone", () => {
    const list = buildPicklist([order(1, [part({ item_no: "99999" }), part({ item_no: "99999", color_id: 11 }), part({ item_no: "99999", condition: "N" }), part({ remarks: "Animals", item_no: "99" })])]);
    expect(list[0].rows).toHaveLength(4);
    expect(list[0].rows[0].spot).toBe("Parts cabinet (top left) · Animals");
    expect(list[0].rows.slice(1).every((r) => r.source === "unmapped")).toBe(true);
  });

  it("matches store keys and drops ticks for rows that are gone", () => {
    expect(storeKeyFor({ type: "PART", item_no: "3001", color_id: 5 })).toBe("P|3001|5");
    expect(storeKeyFor({ type: "SET", item_no: "76100-1" })).toBe("S|76100-1|0");
    const list = buildPicklist([order(1, [part()])]);
    const key = list[0].rows[0].key;
    expect(pruneDone({ [key]: true, stale: true }, list)).toEqual({ [key]: true });
  });
});

describe("open orders from BrickLink", () => {
  const orders = [
    { order_id: 11, date_ordered: "2026-12-01T10:00:00Z", status: "Paid", buyer_name: "A Buyer", buyer_email: "secret@x.com", total_count: 3, unique_count: 1, cost: { grand_total: "12.50", currency_code: "CAD" } },
    { order_id: 12, date_ordered: "2026-12-05T10:00:00Z", status: "PENDING", buyer_name: "B Buyer", total_count: 1, unique_count: 1, cost: {} },
  ];
  const item = { inventory_id: 7, item: { no: "3001", name: "Brick", type: "PART", category_id: 5 }, color_id: 5, color_name: "Red", quantity: 3, new_or_used: "U", remarks: "Weapons" };
  const fake = (calls) => async (url) => {
    calls.push(url);
    return url.includes("/items") ? ok([[item]]) : ok(orders);
  };

  it("asks only for unshipped, unarchived orders, newest first, with items and no buyer email", async () => {
    const calls = [];
    const result = await openOrders(env(), {}, fake(calls));
    expect(calls[0]).toMatch(/\/orders\?direction=in&status=pending,updated,processing,ready,paid,packed&filed=false/);
    expect(result.orders.map((o) => o.order_id)).toEqual([12, 11]);
    expect(result.orders[1]).toMatchObject({ status: "PAID", grand_total: "12.50", items: [{ item_no: "3001", qty: 3, remarks: "Weapons", condition: "U" }] });
    expect(JSON.stringify(result)).not.toContain("secret@x.com");
  });

  it("caches for a couple of minutes and refreshes on request", async () => {
    const e = env();
    const calls = [];
    await openOrders(e, {}, fake(calls));
    const n = calls.length;
    await openOrders(e, {}, fake(calls));
    expect(calls.length).toBe(n);
    await openOrders(e, { fresh: true }, fake(calls));
    expect(calls.length).toBe(n * 2);
  });

  it("reports BrickLink's message and missing credentials at the endpoint", async () => {
    const bad = async () => ({ ok: false, status: 401, json: async () => ({ meta: { code: 401, description: "bad auth" } }) });
    await expect(openOrders(env(), {}, bad)).rejects.toThrow("bad auth");
    const call = (e) => ordersApi({ request: new Request("https://x/api/orders"), env: e });
    expect((await call({ DASHBOARD_KV: memoryKv() })).status).toBe(503);
  });

  it("slimOrder tolerates an order with no items", () => {
    expect(slimOrder(orders[1], undefined).items).toEqual([]);
  });
});
