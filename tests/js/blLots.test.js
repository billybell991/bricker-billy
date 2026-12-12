import { describe, expect, it } from "vitest";
import { slimLots } from "../../functions/_lib/bricklink.js";
import { onRequestGet as blLots } from "../../functions/api/admin/bl-lots.js";

describe("BrickLink lot export", () => {
  it("keeps remarks and description with each lot's identity", () => {
    const [lot] = slimLots([
      { inventory_id: 9, item: { no: "3001", name: "Brick 2 x 4", type: "PART", category_id: 5 }, color_id: 5, color_name: "Red", quantity: "12", new_or_used: "U", unit_price: "0.0500", remarks: "B-3-2", is_stock_room: false },
    ]);
    expect(lot).toMatchObject({ inventory_id: 9, type: "PART", item_no: "3001", color_id: 5, qty: 12, condition: "U", remarks: "B-3-2", description: "", stock_room: false });
  });

  it("is admin-only and needs BrickLink credentials", async () => {
    const call = (env, email) => blLots({ request: new Request("https://x/api/admin/bl-lots"), env, data: { email } });
    expect((await call({ ADMIN_EMAILS: "boss@x.com" }, "other@x.com")).status).toBe(403);
    expect((await call({ ADMIN_EMAILS: "boss@x.com" }, "boss@x.com")).status).toBe(503);
  });
});
