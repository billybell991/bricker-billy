// GitHub calls made with the server's token. When the saved token is SERVER_TOKEN, the app's direct
// https://api.github.com/repos/<owner>/<repo>/... requests are sent to /api/github/... instead, and the server adds
// the real token (see functions/api/github/[[path]].js). A token pasted into this browser is still used directly.

export const SERVER_TOKEN = "server-managed";
const REPO_URL = /^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+(\/.*)$/;

const bearerOf = (headers) => {
  if (!headers) return "";
  const value = headers instanceof Headers ? headers.get("Authorization") : headers.Authorization || headers.authorization;
  return value || "";
};

/** Rewrites one fetch call if it is a GitHub call carrying the server-managed token; otherwise returns it unchanged. */
export function routeGithubCall(input, init) {
  if (typeof input !== "string" || bearerOf(init?.headers) !== `Bearer ${SERVER_TOKEN}`) return [input, init];
  const match = REPO_URL.exec(input);
  if (!match) return [input, init];
  const headers = new Headers(init.headers);
  headers.delete("Authorization");
  return [`/api/github${match[1]}`, { ...init, headers }];
}

let installed = false;
export function installGithubProxy() {
  if (installed) return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => original(...routeGithubCall(input, init));
}

/** Whether the server holds a GitHub token. */
export async function serverHasGithubToken() {
  try {
    const resp = await fetch("/api/settings/github-token", { cache: "no-store" });
    return resp.ok && !!(await resp.json()).configured;
  } catch {
    return false;
  }
}

/** Saves a token on the server (checked against the repo first). Resolves { ok } or { ok: false, error, status }. */
export async function saveGithubTokenOnServer(token) {
  try {
    const resp = await fetch("/api/settings/github-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (resp.ok) return { ok: true };
    return { ok: false, status: resp.status, error: (await resp.json().catch(() => ({}))).error || `Saving failed (${resp.status}).` };
  } catch (e) {
    return { ok: false, error: e.message || "Couldn't reach the server." };
  }
}
