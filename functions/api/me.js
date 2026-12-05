import { json } from "../_lib/env.js";
import { isAdmin, recordVisit } from "../_lib/metrics.js";

export const onRequestGet = ({ env, data, waitUntil }) => {
  // The app calls this once per page load, so it doubles as the "visit" counter
  waitUntil?.(recordVisit(env, data.email));
  return json({ email: data.email, isAdmin: isAdmin(env, data.email) });
};
