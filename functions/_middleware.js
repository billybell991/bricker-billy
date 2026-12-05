import { authenticate, sameOrigin } from "./_lib/auth.js";
import { json } from "./_lib/env.js";

// The only things reachable without a session: the sign-in page, the sign-in API, and the two logo images
// the sign-in page shows. Everything else (including the app itself) answers 404, so strangers can't even
// tell what lives here, and a new file added to public/ is private by default instead of by remembering to list it.
const PUBLIC_PATHS = new Set(["/login", "/login.html", "/logo.png", "/favicon.png"]);

const isPublic = (path) => PUBLIC_PATHS.has(path) || path.startsWith("/api/auth/");

const notFound = () =>
  new Response("404 Not Found", { status: 404, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });

// Someone who has signed in before (marker cookie) and just lost their session is sent to the sign-in page
// when they open the site in a browser. Anyone else gets a plain 404. The marker grants no access.
function expiredVisitor(request) {
  const wantsPage = (request.headers.get("Accept") ?? "").includes("text/html");
  const known = (request.headers.get("Cookie") ?? "").split(";").some((c) => c.trim() === "known=1");
  return wantsPage && known;
}

export const onRequest = async (context) => {
  const { request, env } = context;
  const { pathname } = new URL(request.url);
  if (isPublic(pathname)) return context.next();

  const email = await authenticate(request, env);
  if (!email) {
    return expiredVisitor(request)
      ? new Response(null, { status: 302, headers: { Location: "/login", "Cache-Control": "no-store" } })
      : notFound();
  }

  if (!sameOrigin(request)) return json({ error: "Cross-site request blocked" }, 403);
  context.data.email = email;

  const resp = await context.next();
  const out = new Response(resp.body, resp);
  out.headers.set("Cache-Control", "private, no-cache");
  return out;
};
