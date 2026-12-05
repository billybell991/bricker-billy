import { createRemoteJWKSet, jwtVerify } from "jose";
import { sameOrigin } from "../../_lib/auth.js";
import { json } from "../../_lib/env.js";
import { parseEmails, recordSignIn } from "../../_lib/metrics.js";
import { createSessionCookie } from "../../_lib/session.js";

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

/**
 * Exchanges a Google ID token (from "Sign in with Google") for our own session cookie.
 * The token's signature, audience (our client ID), issuer and expiry are all verified here.
 */
export const onRequestPost = async ({ request, env, waitUntil }) => {
  if (!sameOrigin(request)) return json({ error: "Cross-site request blocked" }, 403);
  if (!env.GOOGLE_CLIENT_ID) return json({ error: "Sign-in is not configured" }, 503);

  let credential;
  try {
    ({ credential } = await request.json());
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (typeof credential !== "string" || credential.length > 4096) return json({ error: "Missing credential" }, 400);

  let email;
  try {
    const { payload } = await jwtVerify(credential, googleKeys, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.GOOGLE_CLIENT_ID,
    });
    if (payload.email_verified !== true || typeof payload.email !== "string") {
      return json({ error: "Your Google email address is not verified" }, 401);
    }
    email = payload.email.toLowerCase();
  } catch {
    return json({ error: "Google sign-in could not be verified" }, 401);
  }

  if (!parseEmails(env.ALLOWED_EMAILS).includes(email)) {
    waitUntil?.(recordSignIn(env, request, email, "denied"));
    return json({ error: "This Google account does not have access to the dashboard" }, 403);
  }

  let cookie;
  try {
    cookie = await createSessionCookie(env, email, new URL(request.url).protocol === "https:");
  } catch (err) {
    console.error(err);
    return json({ error: "Sign-in is not configured" }, 503);
  }
  waitUntil?.(recordSignIn(env, request, email, "login"));
  const secure = new URL(request.url).protocol === "https:";
  // Marker only: lets the middleware send a returning owner to the sign-in page instead of a 404
  const marker = `known=1; Max-Age=${365 * 24 * 3600}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  headers.append("Set-Cookie", cookie);
  headers.append("Set-Cookie", marker);
  return new Response(JSON.stringify({ email }), { status: 200, headers });
};
