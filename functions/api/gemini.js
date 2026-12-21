import { json } from "../_lib/env.js";

// Calls Gemini with the server's GEMINI_API_KEY (copied from the GitHub secret on every deploy), so the key never
// reaches the browser. The middleware has already checked the session, so only signed-in users get here.
// gemini-2.5-flash is retired: since 2026-12-01 Google silently routes it to the weaker gemini-3.5-flash-lite, which
// draws much worse boxes around pieces. These are all on Google's free tier, best first. When one is overloaded (503),
// rate limited (429) or gone (404), the next is tried. A GEMINI_MODEL secret, if set, goes first.
const MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const FALL_BACK_ON = [404, 429, 500, 502, 503, 504];
const ATTEMPT_TIMEOUT_MS = 25000; // a model that hasn't answered by then is skipped, not waited on

export const onRequestPost = async ({ request, env }) => {
  if (!env.GEMINI_API_KEY) return json({ error: "The Gemini key isn't set up on the server." }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Expected a JSON body." }, 400);
  }
  if (!Array.isArray(body?.contents)) return json({ error: "Missing contents." }, 400);

  const call = (model, generationConfig) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: body.contents, generationConfig }),
      signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
    });
  const attempt = async (model) => {
    const started = Date.now();
    let resp;
    try {
      resp = await call(model, body.generationConfig);
      // Newer models take thinking settings differently from 2.5; if this one refuses the setting, ask again without it.
      if (resp.status === 400 && body.generationConfig?.thinkingConfig) {
        const { thinkingConfig: _dropped, ...rest } = body.generationConfig;
        const retry = await call(model, rest);
        console.log(`gemini ${model}: ${resp.status} with thinkingConfig, retried without: ${retry.status}`);
        if (retry.ok) resp = retry;
      }
    } catch {
      resp = json({ error: "Gemini didn't answer in time." }, 504);
    }
    console.log(`gemini ${model}: ${resp.status} in ${Date.now() - started}ms`);
    return resp;
  };

  const models = [...new Set([env.GEMINI_MODEL, ...MODELS].filter(Boolean))];
  let resp;
  for (const model of models) {
    resp = await attempt(model);
    if (!FALL_BACK_ON.includes(resp.status)) break;
  }
  return new Response(resp.body, {
    status: resp.status,
    headers: { "Content-Type": resp.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store" },
  });
};
