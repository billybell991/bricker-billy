import { authenticate, sameOrigin } from "./_lib/auth.js";
import { json } from "./_lib/env.js";

// Only the empty page shell is public. Everything else (data files, images, /api/*) needs a session,
// so a new file added to public/ is private by default instead of by remembering to list it.
const PUBLIC_PATHS = new Set(["/", "/index.html", "/favicon.svg", "/zombie-cap.jpg"]);

const isPublic = (path) => PUBLIC_PATHS.has(path) || path.startsWith("/assets/") || path.startsWith("/api/auth/");

export const onRequest = async (context) => {
  const { pathname } = new URL(context.request.url);
  if (isPublic(pathname)) return context.next();

  if (!sameOrigin(context.request)) return json({ error: "Cross-site request blocked" }, 403);
  const email = await authenticate(context.request, context.env);
  if (!email) return json({ error: "Unauthorized" }, 401);
  context.data.email = email;

  const resp = await context.next();
  const out = new Response(resp.body, resp);
  out.headers.set("Cache-Control", "private, no-cache");
  return out;
};
