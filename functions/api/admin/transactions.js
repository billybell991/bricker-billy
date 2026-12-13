import { json } from "../../_lib/env.js";
import { isAdmin } from "../../_lib/metrics.js";
import { getTx, listTx } from "../../_lib/txlog.js";

// GET /api/admin/transactions          the newest 100 changes (loose-parts saves, BrickLink writes), failures included
// GET /api/admin/transactions?id=tx:.. one record in full, with the before-image to restore from. Admins only.
export const onRequestGet = async ({ request, env, data }) => {
  if (!isAdmin(env, data.email)) return json({ error: "Forbidden" }, 403);
  const id = new URL(request.url).searchParams.get("id");
  if (id) {
    const record = await getTx(env, id);
    return record ? json(record) : json({ error: "No such transaction." }, 404);
  }
  return json({ generatedAt: new Date().toISOString(), transactions: await listTx(env) });
};
