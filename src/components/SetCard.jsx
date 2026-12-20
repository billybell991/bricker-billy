import { useState, useEffect, useRef } from "react";
import { Megaphone, Store, TrendingUp, Trash2 } from "lucide-react";
import { SignalBadge } from "./Badges.jsx";
import { HoverTrigger } from "./SetHoverCard.jsx";
import { LIST_PRICE_PCT, listPrice } from "../lib/pricing.js";
import { setCatalogUrl } from "../lib/usedParts.js";
import { LocationTag } from "./LocationTag.jsx";
import { PriceTrend } from "./PriceTrend.jsx";
import { setAge } from "../lib/setAge.js";

const LISTING_OPTIONS = ["LB", "FB", "Both"];

export function SetCard({ set, onAdClick, onBrickLinkClick, onListingChange, onMetaChange, onSell, priceHistory, year }) {
  const age = setAge(year);
  const [listing, setListing] = useState(set.selling_on || "");
  const [notes, setNotes] = useState(set.notes || "");
  const notesTimeoutRef = useRef(null);

  useEffect(() => {
    setNotes(set.notes || "");
  }, [set.notes]);

  useEffect(() => {
    setListing(set.selling_on || "");
  }, [set.selling_on]);

  const handleListingChange = (e) => {
    const val = e.target.value;
    setListing(val);
    onListingChange(set.id, val);
  };

  const handleConditionChange = (value) => {
    onMetaChange?.(set.id, { condition: value });
  };

  const handleNotesChange = (e) => {
    const val = e.target.value;
    setNotes(val);
    if (notesTimeoutRef.current) clearTimeout(notesTimeoutRef.current);
    notesTimeoutRef.current = setTimeout(() => onMetaChange?.(set.id, { notes: val }), 800);
  };

  const condition = set.condition || "new";

  const roiColor =
    set.roi >= 40
      ? "text-green-400"
      : set.roi >= 20
      ? "text-yellow-400"
      : "text-slate-400";

  const profitColor = set.profit > 0 ? "text-green-400" : "text-red-400";

  return (
    <div className="card overflow-hidden flex flex-col group hover:border-white/20 hover:shadow-2xl transition-all duration-300">
      {/* Image banner */}
      <div className="relative bg-lego-accent/20 h-44 flex items-center justify-center overflow-hidden">
        {/* Blurred colour-fill backdrop using the set image */}
        <div
          className="absolute inset-0 scale-125 blur-2xl opacity-25"
          style={{
            backgroundImage: `url(${set.image_url})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        />
        <img
          src={set.image_url}
          alt={set.name}
          referrerPolicy="no-referrer"
          className="relative h-40 w-full object-contain group-hover:scale-105 transition-transform duration-500 p-2 drop-shadow-lg z-10"
          onError={(e) => {
            // Try JPG if PNG 404s — BrickLink serves some sets as JPG only
            if (e.target.src.endsWith(".png")) {
              e.target.src = e.target.src.replace(".png", ".jpg");
              return;
            }
            // Both PNG and JPG failed — hide image and show placeholder.
            // Use insertAdjacentHTML (not innerHTML +=) to avoid recreating the
            // img element which would trigger onError again.
            e.target.style.display = "none";
            e.target.insertAdjacentHTML("afterend", `<div class="text-slate-500 text-sm text-center px-4">No image available</div>`);
          }}
        />
        {/* Signal badge top-right */}
        <div className="absolute top-3 right-3 z-20 rounded-full bg-slate-900/90 shadow-lg">
          <SignalBadge signal={set.signal} />
        </div>
        {/* Quantity badge top-left */}
        {set.qty_owned > 1 && (
          <div className="absolute top-3 left-3 z-20 bg-lego-blue/90 text-white text-xs font-black px-2 py-1 rounded-full shadow-lg">
            × {set.qty_owned}
          </div>
        )}
        {/* Used condition badge bottom-left */}
        {condition === "used" && (
          <div className="absolute bottom-3 left-3 z-20 bg-amber-500/90 text-black text-[10px] font-black px-2 py-1 rounded-full shadow-lg uppercase tracking-wider">
            Used
          </div>
        )}
      </div>

      {/* Content */}
      <div className="p-4 flex flex-col flex-1 gap-3">
        {/* Title */}
        <div>
          <p className="text-xs font-semibold text-lego-yellow uppercase tracking-widest mb-0.5">
            {set.theme}
          </p>
          <HoverTrigger set={set}>
            <a
              href={setCatalogUrl(set.set_id)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-black text-base text-white leading-tight hover:text-lego-yellow transition-colors"
            >
              {set.name}
            </a>
            <p className="text-xs text-slate-400 mt-0.5">Set #{set.set_number}</p>
          </HoverTrigger>
          <LocationTag
            item={{ type: "SET", item_no: set.set_id || set.set_number, condition: condition === "used" ? "U" : "N" }}
            themes={{ [String(set.set_number).replace(/-\d+$/, "")]: set.theme }}
            className="mt-1"
          />
        </div>

        {/* Price grid */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="bg-white/5 rounded-xl p-2">
            <p className="text-[10px] text-slate-400 uppercase tracking-wider">Paid</p>
            <p className="text-sm font-bold text-slate-300">${set.cost.toFixed(2)}</p>
          </div>
          <div className="bg-white/5 rounded-xl p-2">
            <p className="text-[10px] text-slate-400 uppercase tracking-wider">Value</p>
            <p className="text-sm font-bold text-green-300">
              {set.current_value > 0 ? `$${set.current_value.toFixed(2)}` : "—"}
            </p>
            {set.current_value > 0 && (
              <p className="text-[10px] text-sky-300" title={`${LIST_PRICE_PCT}% of the 6-month average sold price`}>
                List ${listPrice(set.current_value).toFixed(2)}
              </p>
            )}
          </div>
          <div className="bg-white/5 rounded-xl p-2">
            <p className="text-[10px] text-slate-400 uppercase tracking-wider">Profit</p>
            <p className={`text-sm font-bold ${profitColor}`}>
              {set.profit > 0 ? `+$${set.profit.toFixed(2)}` : set.profit < 0 ? `-$${Math.abs(set.profit).toFixed(2)}` : "—"}
            </p>
          </div>
        </div>

        {/* ROI bar */}
        <div>
          <div className="flex justify-between items-center mb-1">
            <span className="text-xs text-slate-400 flex items-center gap-1">
              <TrendingUp size={11} /> ROI
            </span>
            <span className={`text-sm font-black ${roiColor}`}>
              {set.roi > 0 ? `+${set.roi.toFixed(1)}%` : `${set.roi.toFixed(1)}%`}
            </span>
          </div>
          <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-700 ${
                set.roi >= 40 ? "bg-green-500" : set.roi >= 20 ? "bg-yellow-500" : "bg-slate-500"
              }`}
              style={{ width: `${Math.min(Math.max(set.roi, 0), 300) / 3}%` }}
            />
          </div>
        </div>

        {/* Qty sold note */}
        <PriceTrend points={priceHistory} />
        {age && (
          <p className={`text-[11px] ${age.older ? "text-amber-300" : "text-slate-500"}`} title={age.older ? "A few years old: likely retired from LEGO's own shop" : "Recent release"}>
            {age.text}
          </p>
        )}
        {set.qty_sold_6m > 0 && (
          <p className="text-xs text-slate-500">
            {set.qty_sold_6m} sold in last 6 months (BL)
          </p>
        )}

        {/* Condition toggle */}
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider shrink-0">Condition</span>
          <div className="flex gap-1.5">
            {["new", "used"].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => handleConditionChange(c)}
                className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border capitalize transition-colors ${
                  condition === c
                    ? "bg-lego-blue/80 border-lego-blue text-white"
                    : "bg-white/5 border-white/10 text-slate-400 hover:text-white"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Notes */}
        <textarea
          value={notes}
          onChange={handleNotesChange}
          placeholder="Add notes…"
          rows={2}
          className="w-full bg-white/5 border border-white/10 text-white text-xs rounded-lg px-2.5 py-2 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600 resize-none"
        />

        {/* Marketplace tracker */}
        <div className="flex items-center gap-2 mt-auto pt-2 border-t border-white/5">
          <span className="text-[10px] text-slate-400 uppercase tracking-wider shrink-0">Listed</span>
          <select
            value={listing}
            onChange={handleListingChange}
            className="flex-1 min-w-0 bg-lego-accent/50 border border-white/10 text-white text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-lego-blue cursor-pointer"
          >
            <option value="">Not Listed</option>
            <option value="BL">BrickLink</option>
            <option value="FB">Facebook</option>
            <option value="Both">Both</option>
          </select>

          {/* Ad button */}
          <button
            onClick={() => onAdClick(set)}
            className="flex items-center gap-1 bg-lego-red/10 hover:bg-lego-red/20 border border-lego-red/30 text-lego-red hover:text-red-300 text-xs font-bold px-2.5 py-1.5 rounded-xl transition-all shrink-0"
          >
            <Megaphone size={12} />
            Ad
          </button>

          {onBrickLinkClick && (
            <button
              onClick={() => onBrickLinkClick(set)}
              className="flex items-center gap-1 bg-lego-blue/10 hover:bg-lego-blue/20 border border-lego-blue/40 text-sky-300 hover:text-sky-200 text-xs font-bold px-2.5 py-1.5 rounded-xl transition-all shrink-0"
              title="Add to my BrickLink store"
            >
              <Store size={12} />
              BL
            </button>
          )}

          {/* Sell button */}
          {onSell && (
            <button
              onClick={() => onSell(set)}
              className="text-slate-600 hover:text-green-400 hover:bg-green-500/10 border border-transparent hover:border-green-500/20 p-1.5 rounded-xl transition-all shrink-0"
              title="Mark as sold"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
