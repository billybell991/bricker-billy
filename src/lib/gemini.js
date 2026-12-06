// Gemini calls go through /api/gemini, which adds the server's API key.

/** Sends a generateContent request and returns the reply text. */
export async function generateContent(request) {
  const resp = await fetch("/api/gemini", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  const json = await resp.json().catch(() => ({}));
  if (resp.status === 429) throw new Error("Gemini is rate limiting requests. Wait a minute and try again.");
  if (!resp.ok) throw new Error(json?.error?.message || json?.error || `Gemini responded ${resp.status}.`);
  const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ?? "";
  if (!text) throw new Error(json?.promptFeedback?.blockReason ? "Gemini declined that request." : "Gemini returned nothing.");
  return text;
}
