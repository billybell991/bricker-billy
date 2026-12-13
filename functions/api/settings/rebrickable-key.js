import { rebrickableKey, saveRebrickableKey } from "../../_lib/rebrickable.js";
import { json } from "../../_lib/env.js";

// For the browser fallback: Rebrickable's firewall can block this server's requests, but not a person's browser.
// Signed-in users only (middleware). It's a free, read-only catalog key.
export const onRequestGet = async ({ env }) => json({ key: await rebrickableKey(env) }, 200);
export const onRequestPost = saveRebrickableKey;
