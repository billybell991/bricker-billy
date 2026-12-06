const GH_OWNER = import.meta.env.VITE_REPO_OWNER;
const GH_REPO = import.meta.env.VITE_REPO_NAME;

const api = (path) => `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/${path}`;
const headers = (token) => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json" });

const toBase64 = (str) =>
  btoa(new TextEncoder().encode(str).reduce((data, byte) => data + String.fromCharCode(byte), ""));

const fromBase64 = (b64) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, "")), (c) => c.charCodeAt(0)));

export const hasRepo = () => !!(GH_OWNER && GH_REPO);

/** Reads a JSON file from the repo: { sha, data }, { unauthorized: true }, { sha: null, data: null } when absent, or null on error. */
export async function fetchRepoJson(path, token) {
  if (!token || !hasRepo()) return null;
  try {
    const resp = await fetch(api(`contents/${path}`), { cache: "no-store", headers: headers(token) });
    if (resp.status === 401) return { unauthorized: true };
    if (resp.status === 404) return { sha: null, data: null };
    if (!resp.ok) return null;
    const file = await resp.json();
    return { sha: file.sha, data: JSON.parse(fromBase64(file.content)) };
  } catch {
    return null;
  }
}

/** Replaces a JSON file in the repo. Wrap with the app's queuedGhWrite so concurrent commits can't 409. */
export async function putRepoJson(path, data, token, message) {
  if (!token || !hasRepo()) return { pushed: false, error: "No GitHub token configured." };
  const current = await fetchRepoJson(path, token);
  if (!current) return { pushed: false, error: `Could not read ${path} from GitHub.` };
  if (current.unauthorized) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
  try {
    const resp = await fetch(api(`contents/${path}`), {
      method: "PUT",
      headers: { ...headers(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        content: toBase64(JSON.stringify(data, null, 2) + "\n"),
        ...(current.sha ? { sha: current.sha } : {}),
      }),
    });
    if (!resp.ok) {
      if (resp.status === 401) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    return { pushed: false, error: e.message || String(e) };
  }
}

/** Starts a workflow run (no polling). Returns { ok } or { ok: false, error, unauthorized? }. */
export async function dispatchWorkflow(file, token, inputs = {}) {
  if (!token || !hasRepo()) return { ok: false, error: "Connect GitHub first." };
  try {
    const resp = await fetch(api(`actions/workflows/${file}/dispatches`), {
      method: "POST",
      headers: { ...headers(token), "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs }),
    });
    if (resp.status === 401) return { ok: false, unauthorized: true, error: "GitHub token expired or invalid." };
    if (resp.status === 404) return { ok: false, error: "Workflow not found. The token may be missing the 'workflow' scope." };
    if (!resp.ok) return { ok: false, error: `GitHub responded ${resp.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
}
