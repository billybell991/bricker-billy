import { describe, expect, it, vi } from "vitest";
import { SignJWT, generateKeyPair } from "jose";

const { publicKey, privateKey } = await generateKeyPair("RS256");

// Stand in for Google's published signing keys so we can mint tokens the endpoint will accept
vi.mock("jose", async (importOriginal) => ({
  ...(await importOriginal()),
  createRemoteJWKSet: () => async () => publicKey,
}));

const { onRequestPost: googleSignIn } = await import("../../functions/api/auth/google.js");
const { onRequest: gate } = await import("../../functions/_middleware.js");
const { onRequestGet: me } = await import("../../functions/api/me.js");
const { onRequestGet: usage } = await import("../../functions/api/admin/usage.js");
const { createSessionCookie } = await import("../../functions/_lib/session.js");
const { authenticate } = await import("../../functions/_lib/auth.js");
const { isAdmin, parseEmails, recordVisit } = await import("../../functions/_lib/metrics.js");

const SECRET = "x".repeat(40);
const CLIENT_ID = "client-123.apps.googleusercontent.com";
const OWNER = "owner@example.com";

function fakeKv(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    store,
    get: async (key) => (store.has(key) ? JSON.parse(store.get(key)) : null),
    put: async (key, value) => void store.set(key, value),
    list: async ({ prefix }) => ({
      keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
    }),
  };
}

const makeEnv = (over = {}) => ({
  SESSION_SECRET: SECRET,
  GOOGLE_CLIENT_ID: CLIENT_ID,
  ALLOWED_EMAILS: OWNER,
  ADMIN_EMAILS: OWNER,
  DASHBOARD_KV: fakeKv(),
  ...over,
});

const googleToken = (claims = {}, audience = CLIENT_ID) =>
  new SignJWT({ email: OWNER, email_verified: true, ...claims })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer("https://accounts.google.com")
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);

const signInRequest = (credential, url = "https://dash.example/api/auth/google") =>
  new Request(url, { method: "POST", body: JSON.stringify({ credential }), headers: { "Content-Type": "application/json" } });

const sessionFor = async (env, email) => (await createSessionCookie(env, email, true)).split(";")[0];

// Runs the sign-in endpoint and waits for the background (waitUntil) metric writes, like Cloudflare does
async function signIn(env, credential, request = signInRequest(credential)) {
  const waits = [];
  const resp = await googleSignIn({ request, env, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return resp;
}

describe("Google sign-in", () => {
  it("lets the allowed account in, sets a session cookie, and logs the login", async () => {
    const env = makeEnv();
    const resp = await signIn(env, await googleToken());
    expect(resp.status).toBe(200);
    // headers.get joins multiple Set-Cookie values; check both the session and the sign-in marker
    const cookies = resp.headers.getSetCookie();
    expect(cookies.find((c) => c.startsWith("session="))).toMatch(/HttpOnly.+Secure/);
    expect(cookies.find((c) => c.startsWith("known=1"))).toMatch(/HttpOnly.+Secure/);
    const events = [...env.DASHBOARD_KV.store.entries()].filter(([k]) => k.startsWith("event:"));
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0][1])).toMatchObject({ type: "login", email: OWNER });
    expect(await env.DASHBOARD_KV.get(`user:${OWNER}`)).toMatchObject({ logins: 1 });
  });

  it("refuses (and records) a valid Google account that is not on the allowlist", async () => {
    const env = makeEnv();
    const resp = await signIn(env, await googleToken({ email: "Stranger@Example.com" }));
    expect(resp.status).toBe(403);
    expect(resp.headers.get("Set-Cookie")).toBeNull();
    const [event] = [...env.DASHBOARD_KV.store.entries()].filter(([k]) => k.startsWith("event:"));
    expect(JSON.parse(event[1])).toMatchObject({ type: "denied", email: "stranger@example.com" });
    expect(await env.DASHBOARD_KV.get("user:stranger@example.com")).toBeNull();
  });

  it("admits nobody when ALLOWED_EMAILS is empty (fails closed)", async () => {
    const env = makeEnv({ ALLOWED_EMAILS: "" });
    expect((await signIn(env, await googleToken())).status).toBe(403);
  });

  it("rejects tokens for another app, unverified emails, and garbage", async () => {
    const env = makeEnv();
    expect((await signIn(env, await googleToken({}, "someone-elses-client"))).status).toBe(401);
    expect((await signIn(env, await googleToken({ email_verified: false }))).status).toBe(401);
    expect((await signIn(env, "not-a-jwt")).status).toBe(401);
  });

  it("blocks cross-site sign-in posts", async () => {
    const request = signInRequest(await googleToken());
    request.headers.set("Origin", "https://evil.example");
    expect((await signIn(makeEnv(), null, request)).status).toBe(403);
  });

  describe("redirect flow (form post from Google)", () => {
    const formRequest = (credential, { cookieToken = "tok", bodyToken = "tok" } = {}) =>
      new Request("https://dash.example/api/auth/google", {
        method: "POST",
        body: new URLSearchParams({ credential, g_csrf_token: bodyToken }),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://accounts.google.com",
          ...(cookieToken ? { Cookie: `g_csrf_token=${cookieToken}` } : {}),
        },
      });

    it("sets the session cookie and redirects the allowed account to the app", async () => {
      const resp = await signIn(makeEnv(), null, formRequest(await googleToken()));
      expect(resp.status).toBe(302);
      expect(resp.headers.get("Location")).toBe("/");
      expect(resp.headers.getSetCookie().find((c) => c.startsWith("session="))).toMatch(/HttpOnly.+Secure/);
    });

    it("sends refused accounts back to the sign-in page without a session", async () => {
      const resp = await signIn(makeEnv(), null, formRequest(await googleToken({ email: "stranger@example.com" })));
      expect(resp.status).toBe(302);
      expect(resp.headers.get("Location")).toBe("/login?error=denied");
      expect(resp.headers.getSetCookie()).toEqual([]);
    });

    it("rejects a missing or mismatched CSRF token", async () => {
      const credential = await googleToken();
      for (const tokens of [{ cookieToken: null }, { bodyToken: "other" }]) {
        const resp = await signIn(makeEnv(), null, formRequest(credential, tokens));
        expect(resp.headers.get("Location")).toBe("/login?error=invalid");
        expect(resp.headers.getSetCookie()).toEqual([]);
      }
    });
  });
});

describe("access gate", () => {
  const run = async (path, cookie, env = makeEnv(), headers = {}) => {
    const request = new Request(`https://dash.example${path}`, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });
    const next = vi.fn(async () => new Response("asset"));
    const resp = await gate({ request, env, next, data: {} });
    return { resp, served: next.mock.calls.length > 0 };
  };

  it("serves only the sign-in page, its logo images and the sign-in API without a session", async () => {
    for (const path of ["/login", "/login.html", "/logo.png", "/favicon.png", "/api/auth/config", "/api/auth/google"]) {
      expect((await run(path)).served, path).toBe(true);
    }
  });

  it("answers a plain 404 to strangers for the app, data files, images and the API", async () => {
    for (const path of ["/", "/index.html", "/assets/index-abc.js", "/data.json", "/manual_sets.json", "/used_parts.json", "/images/75877.png", "/api/me", "/api/admin/usage", "/anything-new.json"]) {
      const { resp, served } = await run(path);
      expect(resp.status, path).toBe(404);
      expect(served, path).toBe(false);
    }
    // even a browser navigation gets a 404, not a hint that a sign-in page exists
    expect((await run("/", undefined, makeEnv(), { Accept: "text/html" })).resp.status).toBe(404);
  });

  it("sends a returning browser (marker cookie, expired session) to the sign-in page, but never grants access", async () => {
    const { resp, served } = await run("/", "known=1", makeEnv(), { Accept: "text/html" });
    expect(resp.status).toBe(302);
    expect(resp.headers.get("Location")).toBe("/login");
    expect(served).toBe(false);
    // the marker alone doesn't unlock data, and non-page requests still 404
    expect((await run("/data.json", "known=1", makeEnv(), { Accept: "application/json" })).resp.status).toBe(404);
    expect((await run("/api/me", "known=1")).resp.status).toBe(404);
  });

  it("serves the app and private files to the signed-in owner, uncached by shared caches", async () => {
    const env = makeEnv();
    for (const path of ["/", "/data.json"]) {
      const { resp, served } = await run(path, await sessionFor(env, OWNER), env);
      expect(served, path).toBe(true);
      expect(resp.headers.get("Cache-Control"), path).toBe("private, no-cache");
    }
  });

  it("rejects a valid session for an account that is no longer on the allowlist", async () => {
    const env = makeEnv();
    const cookie = await sessionFor(env, "former@example.com");
    expect((await run("/data.json", cookie, env)).resp.status).toBe(404);
  });

  it("rejects a session signed with a different secret or tampered with", async () => {
    const cookie = await sessionFor(makeEnv({ SESSION_SECRET: "y".repeat(40) }), OWNER);
    expect((await run("/data.json", cookie)).resp.status).toBe(404);
    expect((await run("/data.json", `${await sessionFor(makeEnv(), OWNER)}x`)).resp.status).toBe(404);
  });

  it("blocks cross-site writes from a signed-in session", async () => {
    const env = makeEnv();
    const request = new Request("https://dash.example/api/progress", {
      method: "POST",
      headers: { Cookie: await sessionFor(env, OWNER), Origin: "https://evil.example" },
    });
    const resp = await gate({ request, env, next: async () => new Response("ok"), data: {} });
    expect(resp.status).toBe(403);
  });

  it("refuses to sign sessions with a weak secret", async () => {
    await expect(createSessionCookie(makeEnv({ SESSION_SECRET: "short" }), OWNER, true)).rejects.toThrow();
  });
});

describe("local dev login bypass", () => {
  it("only applies on localhost", async () => {
    const env = makeEnv({ DEV_USER_EMAIL: "dev@example.com" });
    expect(await authenticate(new Request("http://127.0.0.1:8799/data.json"), env)).toBe("dev@example.com");
    expect(await authenticate(new Request("https://dash.example/data.json"), env)).toBeNull();
  });
});

describe("usage metrics", () => {
  it("counts visits per person and keeps first/last seen", async () => {
    const env = makeEnv();
    await recordVisit(env, OWNER);
    await recordVisit(env, OWNER);
    const stats = await env.DASHBOARD_KV.get(`user:${OWNER}`);
    expect(stats).toMatchObject({ email: OWNER, visits: 2, logins: 0 });
    expect(stats.firstSeen <= stats.lastSeen).toBe(true);
  });

  it("never throws when storage fails", async () => {
    const broken = { get: async () => { throw new Error("kv down"); }, put: async () => undefined };
    await expect(recordVisit(makeEnv({ DASHBOARD_KV: broken }), OWNER)).resolves.toBeUndefined();
  });

  it("only treats ADMIN_EMAILS as admins, and the dev bypass never grants admin", () => {
    expect(parseEmails(" A@B.c, ,d@e.f ")).toEqual(["a@b.c", "d@e.f"]);
    expect(isAdmin({ ADMIN_EMAILS: "Boss@x.com" }, "boss@x.com")).toBe(true);
    expect(isAdmin({ ADMIN_EMAILS: "boss@x.com" }, "other@x.com")).toBe(false);
    expect(isAdmin({}, "anyone@x.com")).toBe(false);
    expect(isAdmin({ DEV_USER_EMAIL: "dev@x.com" }, "dev@x.com")).toBe(false);
  });

  it("me counts a visit and reports admin status", async () => {
    const env = makeEnv();
    const waits = [];
    const resp = await me({ env, data: { email: OWNER }, waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    expect(await resp.json()).toEqual({ email: OWNER, isAdmin: true });
    expect((await env.DASHBOARD_KV.get(`user:${OWNER}`)).visits).toBe(1);
  });

  it("usage endpoint is admin-only and lists users and recent sign-ins newest first", async () => {
    const kv = fakeKv({
      "user:old@x.com": { email: "old@x.com", firstSeen: "2026-01-01T00:00:00Z", lastSeen: "2026-01-02T00:00:00Z", visits: 1, logins: 1 },
      "user:new@x.com": { email: "new@x.com", firstSeen: "2026-02-01T00:00:00Z", lastSeen: "2026-03-01T00:00:00Z", visits: 5, logins: 2 },
      "event:2026-01-02T00:00:00Z:aaaaaa": { type: "login", email: "old@x.com", at: "2026-01-02T00:00:00Z" },
      "event:2026-03-01T00:00:00Z:bbbbbb": { type: "denied", email: "stranger@x.com", at: "2026-03-01T00:00:00Z" },
    });
    const env = makeEnv({ DASHBOARD_KV: kv });
    expect((await usage({ env, data: { email: "other@x.com" } })).status).toBe(403);

    const body = await (await usage({ env, data: { email: OWNER } })).json();
    expect(body.users.map((u) => u.email)).toEqual(["new@x.com", "old@x.com"]);
    expect(body.events.map((e) => e.type)).toEqual(["denied", "login"]);
    expect(body.deniedRecent).toBe(1);
  });
});
