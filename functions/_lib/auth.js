import { parseEmails } from "./metrics.js";
import { readSession } from "./session.js";

const isLocalhost = (request) => ["localhost", "127.0.0.1"].includes(new URL(request.url).hostname);

/**
 * The signed-in email, or null. Access is limited to ALLOWED_EMAILS and fails closed:
 * an empty or missing list admits nobody, because this site holds private sales data.
 * Locally, DEV_USER_EMAIL (from .dev.vars) stands in for a login, but only on localhost.
 */
export async function authenticate(request, env) {
  if (env.DEV_USER_EMAIL && isLocalhost(request)) return env.DEV_USER_EMAIL.toLowerCase();

  const email = await readSession(request, env);
  if (!email) return null;
  return parseEmails(env.ALLOWED_EMAILS).includes(email) ? email : null;
}

/** Blocks cross-site writes: browsers send Origin on POST/PUT/DELETE. */
export function sameOrigin(request) {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}
