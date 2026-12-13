import { isAdmin } from "./metrics.js";
import { json } from "./env.js";

export const GH_API = "https://api.github.com";
export const GH_TOKEN_KV = "config:github_token";
// The GitHub token the dashboard writes its data files with, kept on the server so no browser needs its own.
// What the app may do with it is limited to the paths in GITHUB_PROXY_ALLOWED below.

/** owner/name of the dashboard's repo (GH_REPO var in wrangler.toml). */
export const repoOf = (env) => String(env.GH_REPO || "").trim();

/** A GITHUB_TOKEN Pages secret if one is set, otherwise the one saved from the app. */
export async function githubToken(env) {
  return env.GITHUB_TOKEN || (await env.DASHBOARD_KV.get(GH_TOKEN_KV)) || "";
}

/** The only GitHub requests the browser may make through the server. Paths are relative to /repos/<owner>/<name>. */
export const GITHUB_PROXY_ALLOWED = [
  { method: "GET", path: /^\/contents\/public\/[A-Za-z0-9_.-]+\.json$/ },
  { method: "PUT", path: /^\/contents\/public\/[A-Za-z0-9_.-]+\.json$/ },
  { method: "POST", path: /^\/actions\/workflows\/[A-Za-z0-9_.-]+\.yml\/dispatches$/ },
  { method: "GET", path: /^\/actions\/workflows\/[A-Za-z0-9_.-]+\.yml\/runs$/ },
];

export const isAllowedGithubCall = (method, path) => !path.includes("..") && GITHUB_PROXY_ALLOWED.some((a) => a.method === method && a.path.test(path));

/** Checks a token can write to the repo, then keeps it server-side. Admins only. */
export async function saveGithubToken({ request, env, data }) {
  if (!isAdmin(env, data.email)) return json({ error: "Only an admin can set the GitHub token." }, 403);
  const repo = repoOf(env);
  if (!repo) return json({ error: "The server doesn't know which repository to use (GH_REPO)." }, 500);
  const token = String((await request.json().catch(() => ({})))?.token ?? "").trim();
  if (!token) return json({ error: "Missing token." }, 400);
  const check = await fetch(`${GH_API}/repos/${repo}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json", "User-Agent": "bricker-billy-dashboard" },
  });
  if (check.status === 401) return json({ error: "GitHub rejected that token." }, 400);
  if (!check.ok) return json({ error: `GitHub responded ${check.status} for ${repo}. Check the token can see the repository.` }, 400);
  const info = await check.json().catch(() => ({}));
  if (info?.permissions && !info.permissions.push) return json({ error: "That token can read the repository but not write to it." }, 400);
  await env.DASHBOARD_KV.put(GH_TOKEN_KV, token);
  return json({ ok: true });
}
