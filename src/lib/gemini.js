// Gemini calls go through /api/gemini, which adds the server's API key.

const TIMEOUT_MS = 85000; // the server tries up to three models, 25 s each
const RETRY_STATUSES = [500, 502, 503, 504];

async function post(request) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch("/api/gemini", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Sends a generateContent request and returns the reply text. A busy or stalled Gemini is retried once, not waited on forever. */
export async function generateContent(request) {
  let resp;
  for (let attempt = 0; ; attempt++) {
    try {
      resp = await post(request);
    } catch {
      if (attempt === 0) continue;
      throw new Error("Gemini didn't answer in time. Try again in a minute.");
    }
    if (attempt === 0 && RETRY_STATUSES.includes(resp.status)) continue;
    break;
  }
  const json = await resp.json().catch(() => ({}));
  if (resp.status === 429) throw new Error("Gemini is rate limiting requests. Wait a minute and try again.");
  if (!resp.ok) throw new Error(json?.error?.message || json?.error || `Gemini responded ${resp.status}.`);
  const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ?? "";
  if (!text) throw new Error(json?.promptFeedback?.blockReason ? "Gemini declined that request." : "Gemini returned nothing.");
  return text;
}
