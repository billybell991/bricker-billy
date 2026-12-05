import { sameOrigin } from "../../_lib/auth.js";
import { json } from "../../_lib/env.js";
import { clearSessionCookie } from "../../_lib/session.js";

export const onRequestPost = ({ request }) => {
  if (!sameOrigin(request)) return json({ error: "Cross-site request blocked" }, 403);
  return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie(new URL(request.url).protocol === "https:") });
};
