import { useMemo } from "react";
import { Loader2 } from "lucide-react";
import { colorName } from "../lib/usedParts.js";
import { LIST_PRICE_PCT } from "../lib/pricing.js";
import { MARGIN_PCT, evaluateCompletion, missingPriceItem, setPriceItem } from "../lib/setDecision.js";
import { useLivePrices } from "../lib/useLivePrices.js";

const money = (n) => `$${n.toFixed(2)}`;

const BANNER = {
  partout: "bg-red-500/10 border-red-500/40 text-red-200",
  finish: "bg-green-500/10 border-green-500/40 text-green-200",
  complete: "bg-green-500/10 border-green-500/40 text-green-200",
  unknown: "bg-white/5 border-white/10 text-slate-300",
};

// Under a used set's short parts: what the complete set sells for against what you'd have in it once the missing pieces
// are bought back. Not enough margin (MARGIN_PCT) means part it out instead.
export function CompletionCheck({ setId, missing, loose, costPaid }) {
  const items = useMemo(() => (missing.length ? [setPriceItem(setId), ...missing.map((m) => missingPriceItem(m.item))] : []), [setId, missing]);
  const { prices, failed, retry } = useLivePrices(items);
  const r = useMemo(
    () => evaluateCompletion({ setId, missing, prices, failed, loose, costPaid }),
    [setId, missing, prices, failed, loose, costPaid]
  );

  if (!missing.length) return null;

  const setUnit = r.setPrice.unit;
  const working = r.pending > 0 || r.setPrice.state === "pending";
  const anyFailed = r.setPrice.state === "failed" || r.lines.some((l) => l.state === "failed");

  let headline;
  if (r.verdict === "partout") {
    headline = `Stop and part it out. You'd have ${money(r.outlay)} in it and it sells for ${money(setUnit)}; it needs ${money(r.needed)} (${MARGIN_PCT}% margin).`;
  } else if (r.verdict === "finish") {
    headline = `Worth completing. You'd have ${money(r.outlay)} in it and it sells for ${money(setUnit)}, about ${money(r.profit)} ahead.`;
  } else if (working) {
    headline = "Pricing the set and the missing pieces…";
  } else {
    headline = "No BrickLink price for this set, so there is nothing to compare against.";
  }

  return (
    <div className={`mt-2 rounded-xl border p-3 text-xs flex flex-col gap-1.5 ${BANNER[r.verdict] || BANNER.unknown}`}>
      <p className="font-bold text-sm flex items-center gap-2">
        {working && <Loader2 size={14} className="animate-spin shrink-0" />}
        {headline}
      </p>
      {setUnit > 0 && (
        <p>
          Complete used set <b>{money(setUnit)}</b> ({LIST_PRICE_PCT}% of the 6-month average
          {r.setPrice.entry?.qty_sold ? `, ${r.setPrice.entry.qty_sold} sold` : ""}) · you paid <b>{money(r.paid)}</b> · missing to buy <b>{money(r.buyValue)}</b>
          {r.figValue > 0 && <> (minifigs {money(r.figValue)}, parts {money(r.partsValue)})</>}
          {r.coveredPieces > 0 && <> · <span className="text-green-300">{r.coveredPieces} piece{r.coveredPieces === 1 ? "" : "s"} ({money(r.coveredValue)}) covered by your loose parts</span></>}
        </p>
      )}
      {r.paid === 0 && setUnit > 0 && <p className="text-amber-300">No cost entered above, so this only counts the missing pieces.</p>}
      {(r.unpriced > 0 || r.pending > 0) && (
        <p className="text-amber-300">
          {r.pending > 0 ? `${r.pending} missing line${r.pending === 1 ? "" : "s"} still pricing. ` : ""}
          {r.unpriced > 0 ? `${r.unpriced} line${r.unpriced === 1 ? " has" : "s have"} no price, so the cost is understated. ` : ""}
          {anyFailed && <button type="button" onClick={retry} className="underline font-bold">Retry</button>}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-slate-300">What's missing, priced</summary>
        <table className="w-full mt-1.5">
          <tbody>
            {r.lines.map((l) => (
              <tr key={`${l.item.type}|${l.item.item_no}|${l.item.color_id}|${l.item.fig || ""}`} className="border-t border-white/5 align-top">
                <td className="py-1 pr-2 text-slate-200">
                  {l.qty} × {l.item.name || l.item.item_no}
                  <span className="text-slate-500"> · {l.item.item_no}{l.item.type === "P" ? ` · ${colorName(l.item.color_id) || l.item.color_name || ""}` : " · Minifig"}</span>
                  {l.covered > 0 && <span className="text-green-300"> · {l.covered} from loose parts</span>}
                </td>
                <td className="py-1 text-right whitespace-nowrap text-slate-300">
                  {l.state === "priced" ? `${money(l.unit)} each · ${money(l.cost)}` : l.state === "pending" ? "pricing…" : l.state === "failed" ? "lookup failed" : "no price"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
