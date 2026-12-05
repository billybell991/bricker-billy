import { SignJWT, jwtVerify } from "jose";

const COOKIE = "session";
export const SESSION_SECONDS = 30 * 24 * 3600;

function key(env) {
  const secret = env.SESSION_SECRET;
  // Refuse weak or missing secrets rather than signing sessions with them
  return secret && secret.length >= 32 ? new TextEncoder().encode(secret) : null;
}

const attrs = (secure) => `Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;

/** Returns a Set-Cookie value for a fresh 30-day session. */
export async function createSessionCookie(env, email, secure) {
  const k = key(env);
  if (!k) throw new Error("SESSION_SECRET is not configured");
  const jwt = await new SignJWT({ email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(k);
  return `${COOKIE}=${jwt}; Max-Age=${SESSION_SECONDS}; ${attrs(secure)}`;
}

export const clearSessionCookie = (secure) => `${COOKIE}=; Max-Age=0; ${attrs(secure)}`;

/** The signed-in email from the session cookie, or null. */
export async function readSession(request, env) {
  const k = key(env);
  if (!k) return null;
  const raw = request.headers
    .get("Cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, k, { algorithms: ["HS256"] });
    return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}
