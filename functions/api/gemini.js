import { json } from "../_lib/env.js";

// Calls Gemini with the server's GEMINI_API_KEY (copied from the GitHub secret on every deploy), so the key never
// reaches the browser. The middleware has already checked the session, so only signed-in users get here.
// gemini-2.5-flash is retired: since 2026-12-01 Google silently routes it to the weaker gemini-3.5-flash-lite, which
// draws much worse boxes around pieces. gemini-3.8-flash is on Google's free tier. Override with the GEMINI_MODEL secret.
const DEFAULT_MODEL = "gemini-3.8-flash";

export const onRequestPost = async ({ request, env }) => {
  if (!env.GEMINI_API_KEY) return json({ error: "The Gemini key isn't set up on the server." }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Expected a JSON body." }, 400);
  }
  if (!Array.isArray(body?.contents)) return json({ error: "Missing contents." }, 400);

  const model = env.GEMINI_MODEL || DEFAULT_MODEL;
  const call = (generationConfig) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: body.contents, generationConfig }),
    });
  let resp = await call(body.generationConfig);
  // Newer models take thinking settings differently from 2.5; if this one refuses the setting, ask again without it.
  if (resp.status === 400 && body.generationConfig?.thinkingConfig) {
    const { thinkingConfig: _dropped, ...rest } = body.generationConfig;
    const retry = await call(rest);
    if (retry.ok) resp = retry;
  }
  return new Response(resp.body, {
    status: resp.status,
    headers: { "Content-Type": resp.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
  });
};
