import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSetInventory } from "../../src/lib/rebrickable.js";

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });

const partsPage = { results: [{ part: { part_num: "3001", external_ids: { BrickLink: ["3001"] }, name: "Brick 2 x 4" }, color: { name: "Red", external_ids: { BrickLink: { ext_ids: [5] } } }, quantity: 2, is_spare: false }], next: null };
const figList = { results: [{ set_num: "fig-1", set_name: "Inquisitor", quantity: 1 }], next: null };

function stubRebrickable({ figDetail }) {
  const fetchMock = vi.fn(async (url) => {
    const path = String(url);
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

  it("waits out a rate limit instead of dropping the figure", async () => {
    vi.useFakeTimers();
    let calls = 0;
    stubRebrickable({ figDetail: () => (++calls === 1 ? reply({}, 429) : reply({ external_ids: { BrickLink: ["sw1223"] } })) });
    const pending = fetchSetInventory("75336-1");
    await vi.runAllTimersAsync();
    const inv = await pending;
    expect(inv.items.map((i) => i.item_no)).toEqual(["sw1223", "3001"]);
    expect(inv.minifigNotes).toEqual([]);
  });

  it("reports a figure Rebrickable can't map to BrickLink", async () => {
    stubRebrickable({ figDetail: () => reply({ external_ids: {} }) });
    const inv = await fetchSetInventory("75336-1");
    expect(inv.items.map((i) => i.item_no)).toEqual(["3001"]);
    expect(inv.minifigNotes).toEqual(["Inquisitor has no BrickLink number on Rebrickable"]);
  });
});
