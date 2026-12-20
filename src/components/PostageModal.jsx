import { useMemo, useState } from "react";
import { X, Check } from "lucide-react";
import { DecimalField } from "./NumberFields.jsx";
import { useStampStock } from "../lib/useStampStock.js";
import { MAX_LETTER_GRAMS, RATES_AS_OF, money, planStamps, postageFor } from "../lib/postage.js";

const SIZES = [
  { id: "oversize", label: "Thick envelope", hint: "Over 5 mm, up to 2 cm (parts, minifigs)" },
  { id: "standard", label: "Flat letter", hint: "Under 5 mm, up to 245 × 156 mm" },
];

/** Type the envelope weight: the postage needed and exactly which stamps to stick on. initial: { grams, note } from an order estimate. */
export function PostageModal({ onClose, initial }) {
  const { stamps, use } = useStampStock();
  const [grams, setGrams] = useState(initial?.grams ? String(initial.grams) : "");
  const [size, setSize] = useState("oversize");
  const [used, setUsed] = useState(null);

  const g = Number(grams);
  const rate = useMemo(() => postageFor(g, size), [g, size]);
  const plan = useMemo(() => (rate?.cents ? planStamps(rate.cents, stamps) : null), [rate, stamps]);
  const byId = Object.fromEntries(stamps.map((s) => [s.id, s]));
  const picks = plan ? [...plan.picks].sort((a, b) => byId[b.id].cents - byId[a.id].cents) : [];

  const change = (fn) => (v) => {
    setUsed(null);
    fn(v);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-md max-h-full flex flex-col animate-fade-in">
        <div className="flex items-center justify-between p-4 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Postage calculator</h2>
            <p className="text-xs text-slate-400 mt-0.5">Canada Post lettermail within Canada, paid with stamps.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5">
            <X size={16} />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-4 overflow-y-auto">
          {initial?.note && <p className="text-xs text-sky-200 bg-sky-500/10 border border-sky-500/30 rounded-xl p-3">{initial.note}</p>}
          <div className="grid grid-cols-2 gap-2">
            {SIZES.map((s) => (
              <button
                key={s.id}
                onClick={() => change(setSize)(s.id)}
                className={`text-left rounded-xl border p-2.5 transition-colors ${size === s.id ? "border-lego-blue bg-lego-blue/15" : "border-white/10 bg-white/5 hover:bg-white/10"}`}
              >
                <span className="block text-sm font-bold text-white">{s.label}</span>
                <span className="block text-[11px] text-slate-400">{s.hint}</span>
              </button>
            ))}
          </div>

          <label className="block">
            <span className="text-xs font-bold text-slate-300">Envelope weight (grams)</span>
            <DecimalField
              value={grams}
              onChange={change(setGrams)}
              autoFocus
              placeholder="e.g. 45"
              className="mt-1 w-full bg-lego-accent/30 border border-white/10 text-white text-2xl font-black rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600"
            />
          </label>

          {rate?.tooHeavy && (
            <p className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
              Over {MAX_LETTER_GRAMS} g is too heavy for lettermail. That one ships as a package.
            </p>
          )}

          {rate?.cents && (
            <>
              <div className="bg-white/5 border border-white/10 rounded-xl p-3">
                <p className="text-xs text-slate-400">
                  {rate.size === "standard" ? "Flat letter" : "Oversize"}, {rate.band}
                  {size === "standard" && rate.size === "oversize" ? " (over 50 g, so it goes oversize)" : ""}
                </p>
                <p className="text-3xl font-black text-white">{money(rate.cents)}</p>
              </div>

              {plan ? (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                  <p className="text-xs font-bold text-emerald-300 mb-1.5">Stick on</p>
                  <ul className="space-y-1">
                    {picks.map((p) => (
                      <li key={p.id} className="text-lg font-black text-white">
                        {p.count} × <span className="text-emerald-200">{byId[p.id].label}</span>{" "}
                        <span className="text-xs font-bold text-slate-400">({money(byId[p.id].cents)} each)</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-slate-400 mt-2">
                    Total {money(plan.total)}
                    {plan.over ? ` (${money(plan.over)} over)` : " (exact)"}
                  </p>
                  {used ? (
                    <p className="mt-3 flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                      <Check size={14} /> Taken off your stamp inventory.
                    </p>
                  ) : (
                    <button
                      onClick={() => {
                        use(plan.picks);
                        setUsed(true);
                      }}
                      className="mt-3 w-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-sm font-bold rounded-lg py-2 transition-colors"
                    >
                      I used these: take them off my inventory
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
                  Your stamp inventory can't cover {money(rate.cents)}. Check the counts under Shipping, Stamp inventory.
                </p>
              )}
            </>
          )}

          <p className="text-[11px] text-slate-500">
            Rates as of {RATES_AS_OF}. Thicker than 2 cm is a package, not covered here. Permanent stamps are counted at the booklet rate.
          </p>
        </div>
      </div>
    </div>
  );
}
