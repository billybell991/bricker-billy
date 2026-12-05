export async function readError(resp) {
  try {
    return (await resp.json()).error || `Request failed (${resp.status})`;
  } catch {
    return `Request failed (${resp.status})`;
  }
}

/** The signed-in person ({ email, isAdmin }), or null when there's no valid session. */
export async function fetchMe() {
  const resp = await fetch("/api/me", { cache: "no-store" });
  if (resp.status === 401) return null;
  if (!resp.ok) throw new Error(await readError(resp));
  return resp.json();
}

export async function fetchAuthConfig() {
  const resp = await fetch("/api/auth/config", { cache: "no-store" });
  if (!resp.ok) throw new Error(await readError(resp));
  return resp.json();
}

export async function postGoogleCredential(credential) {
  const resp = await fetch("/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential }),
  });
  if (!resp.ok) throw new Error(await readError(resp));
}

export async function postLogout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
}

export async function fetchUsage() {
  const resp = await fetch("/api/admin/usage", { cache: "no-store" });
  if (!resp.ok) throw new Error(await readError(resp));
  return resp.json();
}
