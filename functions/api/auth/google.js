import { createRemoteJWKSet, jwtVerify } from "jose";
import { sameOrigin } from "../../_lib/auth.js";
import { json } from "../../_lib/env.js";
import { parseEmails, recordSignIn } from "../../_lib/metrics.js";
import { createSessionCookie } from "../../_lib/session.js";

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

const FORM_TYPE = "application/x-www-form-urlencoded";

// Verifies the Google ID token and the allowlist. Returns { email, cookies } on success or { code, message, status }.
async function signInWith(credential, { request, env, waitUntil }) {
  if (typeof credential !== "string" || !credential || credential.length > 4096) {
    return { code: "invalid", message: "Missing credential", status: 400 };
  }

  let email;
  try {
    const { payload } = await jwtVerify(credential, googleKeys, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.GOOGLE_CLIENT_ID,
    });
    if (payload.email_verified !== true || typeof payload.email !== "string") {
      return { code: "unverified", message: "Your Google email address is not verified", status: 401 };
    }
    email = payload.email.toLowerCase();
  } catch {
    return { code: "invalid", message: "Google sign-in could not be verified", status: 401 };
  }

  if (!parseEmails(env.ALLOWED_EMAILS).includes(email)) {
    waitUntil?.(recordSignIn(env, request, email, "denied"));
    return { code: "denied", message: "This Google account does not have access to the dashboard", status: 403 };
  }

  const secure = new URL(request.url).protocol === "https:";
  let session;
  try {
    session = await createSessionCookie(env, email, secure);
  } catch (err) {
    console.error(err);
    return { code: "config", message: "Sign-in is not configured", status: 503 };
  }
  waitUntil?.(recordSignIn(env, request, email, "login"));
  // Marker only: lets the middleware send a returning owner to the sign-in page instead of a 404
  const marker = `known=1; Max-Age=${365 * 24 * 3600}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  return { email, cookies: [session, marker] };
}

const redirect = (location, cookies = []) => {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
};

/**
 * Exchanges a Google ID token (from "Sign in with Google") for our own session cookie.
 * The token's signature, audience (our client ID), issuer and expiry are all verified here.
 *
 * Two entry points: a same-origin JSON post ({ credential }), and Google's redirect flow, which posts a form
 * (credential + g_csrf_token) cross-site from accounts.google.com and expects a redirect back to the app.
 */
export const onRequestPost = async (context) => {
  const { request, env } = context;
  const isForm = (request.headers.get("Content-Type") ?? "").startsWith(FORM_TYPE);

  if (isForm) {
    if (!env.GOOGLE_CLIENT_ID) return redirect("/login?error=config");
    // Google's double-submit CSRF check: the g_csrf_token cookie must match the form field
    const form = await request.formData().catch(() => null);
    const cookieToken = (request.headers.get("Cookie") ?? "")
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("g_csrf_token="))
      ?.slice("g_csrf_token=".length);
    const bodyToken = form?.get("g_csrf_token");
    if (!cookieToken || typeof bodyToken !== "string" || bodyToken !== cookieToken) return redirect("/login?error=invalid");

    const result = await signInWith(form.get("credential"), context);
    return result.cookies ? redirect("/", result.cookies) : redirect(`/login?error=${result.code}`);
  }

  if (!sameOrigin(request)) return json({ error: "Cross-site request blocked" }, 403);
  if (!env.GOOGLE_CLIENT_ID) return json({ error: "Sign-in is not configured" }, 503);

  let credential;
  try {
    ({ credential } = await request.json());
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const result = await signInWith(credential, context);
  if (!result.cookies) return json({ error: result.message }, result.status);
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const cookie of result.cookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify({ email: result.email }), { status: 200, headers });
};
