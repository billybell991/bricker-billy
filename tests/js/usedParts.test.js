import { describe, expect, it } from "vitest";
import {
  addFigureParts,
  buildOrderList,
  buildWantedIndex,
  buildWantedListXml,
  createPart,
  createUsedSet,
  importWantedItems,
  isOnWantedList,
  sanitizeUsedSets,
  setCatalogUrl,
  wantedEntriesToSend,
  wantedToRemove,
  reconcileWanted,
} from "../../src/lib/usedParts.js";

const wanted = (item_no, color_id, minqty, remarks, type = "P") => ({ type, item_no, color_id, minqty, remarks });

const ITEMS = [
  wanted("3846", 1, 1, "41176"),
  wanted("3938", 86, 2, "71228"),
  wanted("3626pb0214", 88, 1, "6210"),
  wanted("sw0083", 0, 1, "6210", "M"),
  wanted("983", 85, 1, "agt021"),
  wanted("4851stk01", 0, 1, ""),
];

describe("syncing missing parts to the BrickLink wanted list", () => {
  const usedSet = (set_id, ...parts) => ({ ...createUsedSet({ set_id }), parts: parts.map((p) => createPart(p)) });
  const onBrickLink = [wanted("3846", 1, 1, "41176")];

  it("offers only the parts that aren't on the list yet, with the sets they're for", () => {
    const sets = [
      usedSet("41176", { item_no: "3846", color_id: 1 }),
      usedSet("75336", { item_no: "63864", color_id: 11 }, { item_no: "15303", color_id: 17, qty: 2 }),
    ];
    const entries = wantedEntriesToSend(buildOrderList(sets), buildWantedIndex(onBrickLink));
    expect(entries.map((e) => [e.item_no, e.color_id, e.minqty, e.remarks])).toEqual([
      ["15303", 17, 2, "75336"],
      ["63864", 11, 1, "75336"],
    ]);
  });

  it("stops offering parts once they're recorded as sent, and ordered parts are never offered", () => {
    const sets = [usedSet("75336", { item_no: "63864", color_id: 11 }, { item_no: "15303", color_id: 17, status: "ordered" })];
    const groups = buildOrderList(sets);
    const entries = wantedEntriesToSend(groups, buildWantedIndex(onBrickLink));
    expect(entries.map((e) => e.item_no)).toEqual(["63864"]);
    const afterSend = buildWantedIndex([...onBrickLink, ...entries.map(({ type, item_no, color_id, minqty, remarks }) => ({ type, item_no, color_id, minqty, remarks }))]);
    expect(wantedEntriesToSend(groups, afterSend)).toEqual([]);
  });

  it("writes exactly those parts into the XML BrickLink's upload takes", () => {
    const groups = buildOrderList([usedSet("75336", { item_no: "63864", color_id: 11 })]);
    const xml = buildWantedListXml(groups, buildWantedIndex(onBrickLink));
    expect(xml).toContain("<ITEMID>63864</ITEMID>");
    expect(xml).toContain("<COLOR>11</COLOR>");
    expect(xml).toContain("<REMARKS>75336</REMARKS>");
    expect(xml).not.toContain("3846");
  });
});

describe("importing a BrickLink wanted list as missing parts", () => {
  it("creates one set per remark, with set numbers normalised and other remarks kept as written", () => {
    const { sets, added, skipped, created } = importWantedItems([], ITEMS);
    expect({ added, skipped, created }).toEqual({ added: 6, skipped: 0, created: 5 });
    expect(sets.map((s) => s.set_id)).toEqual(["41176-1", "71228-1", "6210-1", "agt021", ""]);
    expect(sets.find((s) => s.set_id === "6210-1").parts.map((p) => p.item_no)).toEqual(["3626pb0214", "sw0083"]);
    expect(sets.every((s) => s.parts.every((p) => p.status === "needed"))).toBe(true);
  });

  it("merges into a set you already track instead of creating a duplicate", () => {
    const mine = createUsedSet({ set_id: "41176", name: "My Set" });
    const { sets, created } = importWantedItems([mine], [wanted("3846", 1, 1, "41176")]);
    expect(created).toBe(0);
    expect(sets).toHaveLength(1);
    expect(sets[0].name).toBe("My Set");
    expect(sets[0].parts).toHaveLength(1);
  });

  it("is safe to repeat: existing parts keep their status and nothing is duplicated", () => {
    const first = importWantedItems([], ITEMS).sets;
    first[0].parts[0].status = "ordered";
    const again = importWantedItems(first, ITEMS);
    expect(again.added).toBe(0);
    expect(again.skipped).toBe(6);
    expect(again.sets[0].parts[0].status).toBe("ordered");
  });

  it("picks up only the new items when a newer list is imported", () => {
    const first = importWantedItems([], ITEMS).sets;
    const { added } = importWantedItems(first, [...ITEMS, wanted("3001", 5, 4, "41176")]);
    expect(added).toBe(1);
  });

  it("does not modify the sets passed in", () => {
    const mine = createUsedSet({ set_id: "41176" });
    importWantedItems([mine], ITEMS);
    expect(mine.parts).toHaveLength(0);
  });

  it("files an item named for several sets under the first and notes the rest", () => {
    const { sets } = importWantedItems([], [wanted("3001", 5, 4, "41176, 75877")]);
    expect(sets).toHaveLength(1);
    expect(sets[0].set_id).toBe("41176-1");
    expect(sets[0].parts[0].note).toBe("also for 75877");
  });

  it("survives being saved and reloaded: minifig numbers are not turned into set numbers", () => {
    const { sets } = importWantedItems([], ITEMS);
    const reloaded = sanitizeUsedSets(JSON.parse(JSON.stringify(sets)));
    expect(reloaded.map((s) => s.set_id)).toEqual(["41176-1", "71228-1", "6210-1", "agt021", ""]);
  });

  it("keeps imported parts flagged as already on the wanted list, so they are not exported again", () => {
    const { sets } = importWantedItems([], ITEMS);
    const index = buildWantedIndex(ITEMS);
    const groups = buildOrderList(sets);
    expect(groups).toHaveLength(6);
    expect(groups.every((g) => isOnWantedList(index, g))).toBe(true);
    expect(buildWantedListXml(groups, index)).not.toContain("<ITEM>");
  });

  it("links non-set numbers to the minifig catalog and set numbers to the set catalog", () => {
    expect(setCatalogUrl("75877-1")).toContain("?S=75877-1");
    expect(setCatalogUrl("agt021")).toContain("?M=agt021");
    expect(setCatalogUrl("col08-4")).toContain("?S=col08-4");
    expect(setCatalogUrl("")).toBeNull();
  });

  it("keeps the worth-when-complete value through a save and reload", () => {
    const fig = { ...createUsedSet({ set_id: "poc007", value: "25" }), set_id: "poc007" };
    expect(sanitizeUsedSets(JSON.parse(JSON.stringify([fig])))[0].value).toBe(25);
    expect(createUsedSet({ value: "abc" }).value).toBe(0);
  });

  it("lists wanted-list entries for parts you've found, unless something else still needs them", () => {
    const { sets } = importWantedItems([], ITEMS);
    const items = ITEMS;
    expect(wantedToRemove(sets, items)).toEqual([]);
    const found = sets.map((s) => ({ ...s, parts: s.parts.map((p) => (p.item_no === "3938" ? { ...p, status: "received" } : p)) }));
    expect(wantedToRemove(found, items).map((w) => w.item_no)).toEqual(["3938"]);
    const stillNeeded = [...found, { ...createUsedSet({ set_id: "99999" }), parts: [createPart({ item_no: "3938", color_id: 86 })] }];
    expect(wantedToRemove(stillNeeded, items)).toEqual([]);
  });

  it("reconciles with a fresh BrickLink download: adds new entries, marks parts taken off BrickLink as found", () => {
    const { sets } = importWantedItems([], ITEMS);
    const fresh = [...ITEMS.filter((w) => w.item_no !== "3938"), wanted("4719", 110, 1, "40221")];
    const r = reconcileWanted(sets, ITEMS, fresh);
    expect(r.added).toBe(1);
    expect(r.found.map((p) => p.item_no)).toEqual(["3938"]);
    const by = (no) => r.sets.flatMap((s) => s.parts).find((p) => p.item_no === no);
    expect(by("3938").status).toBe("received");
    expect(by("4719").status).toBe("needed");
    // a first download (nothing known before) only adds; it never marks anything found
    expect(reconcileWanted(sets, [], fresh).found).toEqual([]);
  });

  it("still adds the -1 suffix to hand-typed set numbers", () => {
    expect(createUsedSet({ set_id: "9493" }).set_id).toBe("9493-1");
    expect(createPart({ item_no: "3001", qty: "0" }).qty).toBe(1);
  });

  it("files a minifigure's missing parts under its own number, without duplicating parts already tracked", () => {
    const missing = [{ item_no: "3626bpb0565", color_id: 90, qty: 1 }, { item_no: "3626bpb0565", color_id: 90, qty: 1 }];
    const first = addFigureParts([], { item_no: "poc007", name: "Blackbeard", parts: missing.slice(0, 1) });
    expect(first.sets).toHaveLength(1);
    expect(first.sets[0]).toMatchObject({ set_id: "poc007", name: "Blackbeard" });
    const again = addFigureParts(first.sets, { item_no: "POC007", name: "Blackbeard", parts: [...missing, { item_no: "98138", color_id: 15, qty: 1 }] });
    expect(again.sets).toHaveLength(1);
    expect(again.sets[0].parts.map((p) => p.item_no)).toEqual(["3626bpb0565", "98138"]);
    expect(again).toMatchObject({ added: 1, skipped: 2 });
  });
});
