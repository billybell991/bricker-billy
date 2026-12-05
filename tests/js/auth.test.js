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
    expect(resp.headers.get("Set-Cookie")).toMatch(/^session=.+HttpOnly.+Secure/);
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
});

describe("access gate", () => {
  const run = async (path, cookie, env = makeEnv()) => {
    const request = new Request(`https://dash.example${path}`, { headers: cookie ? { Cookie: cookie } : {} });
    const next = vi.fn(async () => new Response("asset"));
    const resp = await gate({ request, env, next, data: {} });
    return { resp, served: next.mock.calls.length > 0 };
  };

  it("serves only the page shell without a session", async () => {
    for (const path of ["/", "/index.html", "/assets/index-abc.js", "/api/auth/config"]) {
      expect((await run(path)).served, path).toBe(true);
    }
  });

  it("returns 401 for the data files, images and the API without a session", async () => {
    for (const path of ["/data.json", "/manual_sets.json", "/used_parts.json", "/images/75877.png", "/api/me", "/anything-new.json"]) {
      const { resp, served } = await run(path);
      expect(resp.status, path).toBe(401);
      expect(served, path).toBe(false);
    }
  });

  it("serves private files to the signed-in owner, uncached by shared caches", async () => {
    const env = makeEnv();
    const { resp, served } = await run("/data.json", await sessionFor(env, OWNER), env);
    expect(served).toBe(true);
    expect(resp.headers.get("Cache-Control")).toBe("private, no-cache");
  });

  it("rejects a valid session for an account that is no longer on the allowlist", async () => {
    const env = makeEnv();
    const cookie = await sessionFor(env, "former@example.com");
    expect((await run("/data.json", cookie, env)).resp.status).toBe(401);
  });

  it("rejects a session signed with a different secret or tampered with", async () => {
    const cookie = await sessionFor(makeEnv({ SESSION_SECRET: "y".repeat(40) }), OWNER);
    expect((await run("/data.json", cookie)).resp.status).toBe(401);
    expect((await run("/data.json", `${await sessionFor(makeEnv(), OWNER)}x`)).resp.status).toBe(401);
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
