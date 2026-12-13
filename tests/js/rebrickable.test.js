import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSetInventory } from "../../src/lib/rebrickable.js";
import { parseSetMinifigs } from "../../functions/_lib/bricklink.js";

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });

const partsPage = { results: [{ part: { part_num: "3001", external_ids: { BrickLink: ["3001"] }, name: "Brick 2 x 4" }, color: { name: "Red", external_ids: { BrickLink: { ext_ids: [5] } } }, quantity: 2, is_spare: false }], next: null };
const figList = { results: [{ set_num: "fig-1", set_name: "Inquisitor", quantity: 1 }], next: null };

function stubRebrickable({ figDetail, blFigs = null }) {
  const fetchMock = vi.fn(async (url) => {
    const path = String(url);
    if (path.includes("/api/bl-set-minifigs")) return blFigs ? reply({ minifigs: blFigs }) : reply({ error: "BrickLink isn't set up on the server." }, 503);
    if (path.includes("/minifigs/fig-1/")) return figDetail();
    if (path.includes("/minifigs/")) return reply(figList);
    if (path.includes("/parts/")) return reply(partsPage);
    return reply({ name: "Test set", year: 2022 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("fetchSetInventory minifigures", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("takes the figures and their BrickLink numbers from BrickLink", async () => {
    const fetchMock = stubRebrickable({ figDetail: () => reply({}, 500), blFigs: [{ item_no: "sw1223", name: "Grand Inquisitor", qty: 1 }] });
    const inv = await fetchSetInventory("75336-1", { fresh: true });
    expect(inv.items.map((i) => [i.type, i.item_no, i.name])).toEqual([["M", "sw1223", "Grand Inquisitor"], ["P", "3001", "Brick 2 x 4"]]);
    expect(inv.minifigNotes).toEqual([]);
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/minifigs/"))).toBe(false);
  });

  it("waits out a rate limit instead of dropping the figure", async () => {
    vi.useFakeTimers();
    let calls = 0;
    stubRebrickable({ figDetail: () => (++calls === 1 ? reply({}, 429) : reply({ external_ids: { BrickLink: ["sw1223"] } })) });
    const pending = fetchSetInventory("75336-1", { fresh: true });
    await vi.runAllTimersAsync();
    const inv = await pending;
    expect(inv.items.map((i) => i.item_no)).toEqual(["sw1223", "3001"]);
    expect(inv.minifigNotes).toEqual([]);
  });

  it("reports a figure Rebrickable can't map to BrickLink", async () => {
    stubRebrickable({ figDetail: () => reply({ external_ids: {} }) });
    const inv = await fetchSetInventory("75336-1", { fresh: true });
    expect(inv.items.map((i) => i.item_no)).toEqual(["3001"]);
    expect(inv.minifigNotes).toEqual(["Inquisitor has no BrickLink number on Rebrickable"]);
  });
});

describe("parseSetMinifigs", () => {
  it("keeps real figures, merges repeats, and skips alternates and counterparts", () => {
    const entry = (no, type, extra = {}) => ({ item: { no, type, name: `Fig &#40;${no}&#41;` }, quantity: 1, ...extra });
    const payload = { data: [{ entries: [entry("sw1", "MINIFIG"), entry("sw1", "MINIFIG"), entry("sw2", "MINIFIG", { is_alternate: true }), entry("sw3", "MINIFIG", { is_counterpart: true }), entry("3001", "PART")] }] };
    expect(parseSetMinifigs(payload)).toEqual([{ item_no: "sw1", name: "Fig (sw1)", qty: 2 }]);
  });
});
