import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { saveRebrickableKey } from "../lib/rebrickable.js";

/** − value + buttons for a whole-number quantity (no typing), sized for tapping on a phone. */
export function QtyStepper({ value, onChange, min = 1, max = 9999, compact = false }) {
  const btn = `${compact ? "w-9 h-8" : "w-9 h-9"} flex items-center justify-center border border-white/10 bg-lego-accent/30 text-slate-200 hover:bg-white/10 disabled:opacity-30`;
  return (
    <div className="flex items-center">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} className={`${btn} rounded-l-lg`} aria-label="One fewer">
        <Minus size={14} />
      </button>
      <span className={`${compact ? "w-8 h-8" : "w-10 h-9"} flex items-center justify-center border-y border-white/10 bg-lego-accent/30 text-sm font-bold text-white select-none`}>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} className={`${btn} rounded-r-lg`} aria-label="One more">
        <Plus size={14} />
      </button>
    </div>
  );
}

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

// Shown only when the server has no working Rebrickable key. The key is saved on the server, so this is a one-time step
// for every browser and device. Not a <form>: it can render inside other forms, and forms can't nest.
export function RebrickableKeyForm({ message, onSaved }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState({ saving: false, error: "" });
  const save = async () => {
    const key = value.trim();
    if (!key || state.saving) return;
    setState({ saving: true, error: "" });
    try {
      await saveRebrickableKey(key);
      onSaved();
    } catch (e) {
      setState({ saving: false, error: e.message });
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-slate-300">
        {message || "Rebrickable isn't connected yet."} Paste your free API key from{" "}
        <a href="https://rebrickable.com/api/" target="_blank" rel="noreferrer" className="text-sky-300 underline">rebrickable.com/api</a>.
        It's saved on the server, so you only do this once.
      </p>
      <div className="flex gap-2">
        <input
          className={`${inputCls} flex-1`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), save())}
          placeholder="Rebrickable API key"
        />
        <button type="button" onClick={save} disabled={!value.trim() || state.saving} className="bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white text-xs font-bold px-3 py-2 rounded-lg">
          {state.saving ? "Checking�" : "Save"}
        </button>
      </div>
      {state.error && <p className="text-xs text-red-300" role="alert">{state.error}</p>}
    </div>
  );
}
