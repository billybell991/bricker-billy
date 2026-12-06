export const inputCls =
  "bg-lego-accent/30 border border-white/10 text-white text-sm rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600";
export const labelCls = "block text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1";

export const STATUS_STYLE = {
  needed: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  ordered: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  received: "bg-green-500/15 text-green-300 border-green-500/30",
};

export function Thumb({ src, fallback = "", className = "w-10 h-10" }) {
  if (!src) return <div className={`${className} bg-black/20 rounded-lg shrink-0`} />;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className={`${className} object-contain bg-black/20 rounded-lg shrink-0`}
      onError={(e) => {
        const el = e.target;
        if (el.src.endsWith(".png") && !el.dataset.triedJpg) {
          el.dataset.triedJpg = "1";
          el.src = el.src.replace(/\.png$/, ".jpg");
        } else if (fallback && !el.dataset.triedFallback) {
          el.dataset.triedFallback = "1";
          el.src = fallback;
        } else {
          el.style.visibility = "hidden";
        }
      }}
    />
  );
}

// `wanted` is the result of wantedLookup(): how the item appears on the uploaded BrickLink wanted list.
export function WantedBadge({ wanted }) {
  if (!wanted) return null;
  const text = wanted.forSet ? `✓ On BL list (${wanted.forSetQty})` : `On BL list for other sets (${wanted.qty})`;
  return (
    <span
      className={`text-[10px] font-bold rounded-full px-1.5 py-0.5 border whitespace-nowrap ${
        wanted.forSet ? "bg-green-500/15 text-green-300 border-green-500/30" : "bg-slate-500/15 text-slate-400 border-slate-500/30"
      }`}
    >
      {text}
    </span>
  );
}
