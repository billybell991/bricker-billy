export const parseEmails = (s) =>
  (s ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/** Only addresses listed in ADMIN_EMAILS are admins (case-insensitive). No other setting grants it. */
export const isAdmin = (env, email) => parseEmails(env.ADMIN_EMAILS).includes(email.toLowerCase());

const EVENT_TTL_SECONDS = 90 * 24 * 3600;

const newStats = (email, now) => ({ email, firstSeen: now, lastSeen: now, visits: 0, logins: 0, lastLogin: null });

/** Where a request came from, as far as Cloudflare can tell. Stored with each sign-in event. */
export function describeClient(request) {
  const cf = request.cf ?? {};
  return {
    country: cf.country ?? null,
    city: cf.city ?? null,
    userAgent: (request.headers.get("User-Agent") ?? "").slice(0, 200),
  };
}

/** A page load by a signed-in person. Best-effort: a failure here must never break the request. */
export async function recordVisit(env, email) {
  try {
    const key = `user:${email}`;
    const now = new Date().toISOString();
    const stats = (await env.DASHBOARD_KV.get(key, "json")) ?? newStats(email, now);
    stats.lastSeen = now;
    stats.visits++;
    await env.DASHBOARD_KV.put(key, JSON.stringify(stats));
  } catch (err) {
    console.error("recordVisit failed", err);
  }
}

/**
 * A Google sign-in attempt. "login" = let in; "denied" = a real Google account that isn't on the
 * allowlist. Events are kept 90 days so the Usage page can show who has been knocking.
 */
export async function recordSignIn(env, request, email, type) {
  try {
    const now = new Date().toISOString();
    const event = { type, email, at: now, ...describeClient(request) };
    await env.DASHBOARD_KV.put(`event:${now}:${Math.random().toString(36).slice(2, 8)}`, JSON.stringify(event), {
      expirationTtl: EVENT_TTL_SECONDS,
    });
    if (type !== "login") return;
    const key = `user:${email}`;
    const stats = (await env.DASHBOARD_KV.get(key, "json")) ?? newStats(email, now);
    stats.lastSeen = now;
    stats.lastLogin = now;
    stats.logins++;
    await env.DASHBOARD_KV.put(key, JSON.stringify(stats));
  } catch (err) {
    console.error("recordSignIn failed", err);
  }
}
