import { GH_API, githubToken, isAllowedGithubCall, repoOf } from "../../_lib/github.js";
import { json } from "../../_lib/env.js";

const PREFIX = "/api/github";

// The dashboard's GitHub calls (data files, sync workflow) made with the server's token instead of one pasted into
// each browser. Only the dashboard repo and the paths allowed in _lib/github.js are reachable. Signed-in users only
// (middleware).
export const onRequest = async ({ request, env }) => {
  const url = new URL(request.url);
  const path = url.pathname.slice(PREFIX.length);
  const repo = repoOf(env);
  if (!repo) return json({ error: "The server doesn't know which repository to use (GH_REPO)." }, 500);
  if (!isAllowedGithubCall(request.method, path)) return json({ error: "Not allowed." }, 403);

  const token = await githubToken(env);
  if (!token) return json({ error: "The server has no GitHub token yet.", needsToken: true }, 503);

  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github.v3+json",
    "User-Agent": "bricker-billy-dashboard",
  };
  const init = { method: request.method, headers };
  if (request.method !== "GET") {
    init.body = await request.text();
    headers["Content-Type"] = "application/json";
  }
  const resp = await fetch(`${GH_API}/repos/${repo}${path}${url.search}`, init);
  return new Response(resp.body, {
    status: resp.status,
    headers: { "Content-Type": resp.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
  });
};
