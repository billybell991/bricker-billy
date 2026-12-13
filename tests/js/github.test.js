import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest as githubProxy } from "../../functions/api/github/[[path]].js";
import { onRequestGet as tokenStatus, onRequestPost as saveToken } from "../../functions/api/settings/github-token.js";
import { routeGithubCall, SERVER_TOKEN } from "../../src/lib/githubProxy.js";

const kv = (entries = {}) => {
  const store = new Map(Object.entries(entries));
  return { store, get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) };
};
const envWith = (store, extra = {}) => ({ GH_REPO: "me/repo", ADMIN_EMAILS: "boss@example.com", DASHBOARD_KV: store, ...extra });
const call = (method, path, env, body) =>
  githubProxy({ request: new Request(`https://x/api/github${path}`, { method, body }), env });

describe("GitHub proxy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("forwards an allowed call to the dashboard repo with the server's token", async () => {
    const fetchMock = vi.fn(async () => new Response('{"sha":"abc"}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const resp = await call("GET", "/contents/public/manual_sets.json", envWith(kv({ "config:github_token": "ghp_server" })));
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({ sha: "abc" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/repo/contents/public/manual_sets.json");
    expect(init.headers.Authorization).toBe("Bearer ghp_server");
  });

  it("passes a write through with its body", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await call("PUT", "/contents/public/used_parts.json", envWith(kv({ "config:github_token": "t" })), '{"message":"m"}');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "PUT", body: '{"message":"m"}' });
  });

  it.each([
    ["GET", "/contents/src/App.jsx"],
    ["DELETE", "/contents/public/manual_sets.json"],
    ["GET", "/git/refs"],
    ["POST", "/actions/secrets"],
    ["GET", "/contents/public/../.github/workflows/deploy.yml"],
  ])("refuses %s %s", async (method, path) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const resp = await call(method, path, envWith(kv({ "config:github_token": "t" })));
    expect(resp.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when the server has no token yet", async () => {
    const resp = await call("GET", "/contents/public/manual_sets.json", envWith(kv()));
    expect(resp.status).toBe(503);
    expect((await resp.json()).needsToken).toBe(true);
  });
});

describe("GitHub token settings", () => {
  afterEach(() => vi.unstubAllGlobals());
  const post = (email, token, env) => saveToken({ request: new Request("https://x/api/settings/github-token", { method: "POST", body: JSON.stringify({ token }) }), env, data: { email } });

  it("reports whether a token exists without revealing it", async () => {
    const body = await (await tokenStatus({ env: envWith(kv({ "config:github_token": "secret" })) })).text();
    expect(JSON.parse(body)).toEqual({ configured: true });
    expect(body).not.toContain("secret");
  });

  it("lets only an admin save a token that can write to the repo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ permissions: { push: true } }), { status: 200 })));
    const store = kv();
    expect((await post("other@example.com", "t", envWith(store))).status).toBe(403);
    expect((await post("boss@example.com", "good", envWith(store))).status).toBe(200);
    expect(store.store.get("config:github_token")).toBe("good");
  });

  it("refuses a read-only token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ permissions: { push: false } }), { status: 200 })));
    const store = kv();
    expect((await post("boss@example.com", "readonly", envWith(store))).status).toBe(400);
    expect(store.store.has("config:github_token")).toBe(false);
  });
});

describe("routeGithubCall", () => {
  const url = "https://api.github.com/repos/me/repo/contents/public/set_meta.json?ref=main";

  it("sends the server-managed token's calls to the proxy without an Authorization header", () => {
    const [target, init] = routeGithubCall(url, { method: "PUT", headers: { Authorization: `Bearer ${SERVER_TOKEN}`, Accept: "x" } });
    expect(target).toBe("/api/github/contents/public/set_meta.json?ref=main");
    expect(init.method).toBe("PUT");
    expect(init.headers.has("Authorization")).toBe(false);
    expect(init.headers.get("Accept")).toBe("x");
  });

  it("leaves a token pasted into the browser, and other URLs, alone", () => {
    const own = { headers: { Authorization: "Bearer ghp_mine" } };
    expect(routeGithubCall(url, own)).toEqual([url, own]);
    const marker = { headers: { Authorization: `Bearer ${SERVER_TOKEN}` } };
    expect(routeGithubCall("https://api.github.com/user", marker)).toEqual(["https://api.github.com/user", marker]);
    expect(routeGithubCall("/api/me", undefined)).toEqual(["/api/me", undefined]);
  });
});
