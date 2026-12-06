import { useState } from "react";
import { X, Copy, Check, Sparkles } from "lucide-react";
import { LIST_PRICE_PCT, listPrice } from "../lib/pricing.js";
import { generateContent } from "../lib/gemini.js";

const VALUATION_PATTERN =
  /\b(price|priced|pricing|value|valued|worth|investment|invest|resale|profit|roi|return on investment|msrp|retail|market price)\b|\$|cad|usd|\d+\s*(dollars?|bucks?)\b/i;

function sanitizeMarketplaceAd(text) {
  const lines = String(text || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return "";

  const title = lines[0];
  const body = lines.slice(1).join(" ");
  const sentences = body.match(/[^.!?]+[.!?]?/g) || [];
  const cleanedBody = sentences
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !VALUATION_PATTERN.test(sentence))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  return cleanedBody ? `${title}\n\n${cleanedBody}` : title;
}

async function callGemini(set) {
  const prompt =
    `Write a Facebook Marketplace listing description for a LEGO set in a normal, straightforward tone. ` +
    `Make the very first line a title formatted exactly like this: "LEGO ${set.theme} - ${set.name} (${set.set_number})". ` +
    `Focus on what the set is and why someone might like building or displaying it. ` +
    `Keep it conversational, clear, and under 200 words. Avoid hype and salesy language. ` +
    `Facts about this specific copy: it is being sold ${set.condition === "used" ? "USED" : "NEW"}. ` +
    `State this condition plainly (the word "${set.condition === "used" ? "used" : "new"}") in the first sentence after the title, ` +
    `and do not describe it as ${set.condition === "used" ? "new, sealed, or unopened" : "used, pre-owned, or previously built"}.` +
    `${set.notes?.trim() ? ` Seller notes: "${set.notes.trim()}".` : ""} ` +
    `Use ONLY these facts about the copy. Do NOT invent or assume anything else about it: ` +
    `whether the box, instructions, or all pieces are included, whether it has been built, displayed, or stored, ` +
    `its wear or condition details, pickup, shipping, or delivery options. ` +
    `Only describe the set itself in general terms, plus the facts above. ` +
    `Do NOT use any emojis. Do NOT include any hashtags. ` +
    `Do NOT mention price, value, worth, investment potential, resale value, ROI, or profit in any form. ` +
    `Do NOT include currency symbols or dollar amounts.`;

  const text = await generateContent({ contents: [{ parts: [{ text: prompt }] }] });
  return sanitizeMarketplaceAd(text.trim());
}

export function AdModal({ set, onClose }) {
  const [copied, setCopied] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [adCopy, setAdCopy] = useState(set.ad_copy || "");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState(null);

  const handleCopy = () => {
    navigator.clipboard.writeText(adCopy).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setGenError(null);
    try {
      const text = await callGemini(set);
      setAdCopy(text);
    } catch (e) {
      setGenError(e.message);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Outer wrapper clips rounded corners; inner div scrolls */}
      <div className="card w-full max-w-lg relative animate-fade-in overflow-hidden">
        <div className="max-h-[90vh] overflow-y-auto">

          {/* Hero image banner */}
          <div className="relative h-56 overflow-hidden">
            {!imgError ? (
              <>
                {/* Blurred colour-fill backdrop */}
                <div
                  className="absolute inset-0 scale-125 blur-2xl opacity-40"
                  style={{
                    backgroundImage: `url(${set.image_url})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }}
                />
                {/* Bottom fade into card bg */}
                <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-lego-card" />
                {/* Sharp product image */}
                <img
                  src={set.image_url}
                  alt={set.name}
                  referrerPolicy="no-referrer"
                  className="relative w-full h-full object-contain p-6 drop-shadow-2xl z-10"
                  onError={() => setImgError(true)}
                />
              </>
            ) : (
              /* Fallback gradient banner when image is blocked */
              <div className="absolute inset-0 bg-gradient-to-br from-lego-blue/50 via-lego-accent/30 to-lego-yellow/20 flex flex-col items-center justify-center gap-1">
                <p className="text-8xl font-black text-white/10 leading-none select-none">{set.set_number}</p>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-widest">{set.theme}</p>
              </div>
            )}
            {/* Close button — always on top */}
            <button
              onClick={onClose}
              className="absolute top-3 right-3 z-20 text-white/80 hover:text-white bg-black/50 hover:bg-black/70 rounded-full p-1.5 transition-colors"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-6 pt-4">
            {/* Header */}
            <div className="mb-4">
              <p className="text-xs font-semibold text-lego-yellow uppercase tracking-widest mb-0.5">
                Set #{set.set_number} · Facebook Marketplace Ad
              </p>
              <h2 className="text-xl font-black text-white">{set.name}</h2>
            </div>

            {/* Stats grid */}
            <div className="grid grid-cols-4 gap-2 mb-5">
              <div className="bg-white/5 rounded-xl p-2 text-center">
                <p className="text-[10px] text-slate-400 uppercase tracking-wider">Paid</p>
                <p className="text-sm font-bold text-slate-300">${set.cost.toFixed(2)}</p>
              </div>
              <div className="bg-white/5 rounded-xl p-2 text-center">
                <p className="text-[10px] text-slate-400 uppercase tracking-wider">Value</p>
                <p className="text-sm font-bold text-green-400">${set.current_value.toFixed(2)}</p>
                <p className="text-[10px] text-sky-300" title={`${LIST_PRICE_PCT}% of the 6-month average sold price`}>
                  List ${listPrice(set.current_value).toFixed(2)}
                </p>
              </div>
              <div className="bg-white/5 rounded-xl p-2 text-center">
                <p className="text-[10px] text-slate-400 uppercase tracking-wider">Profit</p>
                <p className="text-sm font-bold text-green-300">+${set.profit.toFixed(2)}</p>
              </div>
              <div className="bg-white/5 rounded-xl p-2 text-center">
                <p className="text-[10px] text-slate-400 uppercase tracking-wider">ROI</p>
                <p className="text-sm font-bold text-lego-yellow">{set.roi.toFixed(1)}%</p>
              </div>
            </div>

            {/* Ad copy */}
            {adCopy ? (
              <>
                <div className="bg-lego-accent/30 border border-white/10 rounded-xl p-4 text-sm text-slate-200 leading-relaxed whitespace-pre-wrap mb-3">
                  {adCopy}
                </div>
                {genError && (
                  <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2 mb-3">
                    <p>{genError}</p>
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={handleGenerate}
                    disabled={generating}
                    className="flex items-center gap-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-sm font-bold px-4 py-3 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Sparkles size={14} className={generating ? "animate-spin" : ""} />
                    {generating ? "Generating…" : "Regenerate"}
                  </button>
                  <button
                    onClick={handleCopy}
                    className="flex-1 flex items-center justify-center gap-2 bg-lego-blue hover:bg-blue-600 text-white font-bold py-3 rounded-xl transition-colors"
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? "Copied!" : "Copy to Clipboard"}
                  </button>
                </div>
              </>
            ) : (
              <div className="text-center py-8">
                {genError && (
                  <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2 mb-4">
                    <p>{genError}</p>
                  </div>
                )}
                <p className="text-4xl mb-2">🤖</p>
                <p className="font-semibold text-slate-300 mb-1">No ad copy yet.</p>
                <p className="text-xs text-slate-500 mb-4">Generate one with Gemini AI instantly.</p>
                <button
                  onClick={handleGenerate}
                  disabled={generating}
                  className="flex items-center gap-2 mx-auto bg-lego-blue hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold px-5 py-2.5 rounded-xl transition-colors"
                >
                  <Sparkles size={14} className={generating ? "animate-spin" : ""} />
                  {generating ? "Generating…" : "Generate with AI"}
                </button>
              </div>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
