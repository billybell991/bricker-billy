import { useState } from "react";
import { X, ScanBarcode, Search, Loader2 } from "lucide-react";
import { BarcodeScanner } from "./BarcodeScanner.jsx";
import { fetchEstimate } from "../lib/estimator.js";
import { listPrice, LIST_PRICE_PCT } from "../lib/pricing.js";

const money = (n) => `$${Number(n).toFixed(2)}`;

function Result({ est }) {
  const priced = est.source !== "none" && est.avg > 0;
  return (
    <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <img
          src={est.image_url || `https://img.bricklink.com/ItemImage/SN/0/${est.set_no}.png`}
          alt=""
          referrerPolicy="no-referrer"
          className="w-16 h-16 object-contain bg-black/20 rounded-lg shrink-0"
          onError={(e) => (e.target.style.visibility = "hidden")}
        />
        <div className="min-w-0">
          <p className="text-sm font-bold text-white leading-snug">{est.name || `Set ${est.set_no}`}</p>
          <p className="text-xs text-slate-400">
            #{est.set_no} · New{est.barcode ? " · from barcode" : ""}
          </p>
        </div>
      </div>

      {priced ? (
        <>
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-lego-accent/30 border border-white/10 py-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Value</p>
              <p className="text-2xl font-black text-white">{money(est.avg)}</p>
            </div>
            <div className="rounded-xl bg-green-500/10 border border-green-500/30 py-3">
              <p className="text-[11px] uppercase tracking-wider text-green-300/80">List at {LIST_PRICE_PCT}%</p>
              <p className="text-2xl font-black text-green-300">{money(listPrice(est.avg))}</p>
            </div>
          </div>
          {est.source === "sold" ? (
            <p className="text-xs text-slate-400 text-center">
              6-month sold average (CAD) · {est.qty_sold} sold · range {money(est.min)} to {money(est.max)}
            </p>
          ) : (
            <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2 text-center">
              No sales in the last 6 months. This is the average of current BrickLink listings, so treat it as a rough guide.
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2 text-center">
          BrickLink has this set but no recent sales or listings to price it from.
        </p>
      )}
    </div>
  );
}

/** In-store value check: type a set number or scan the box barcode; shows the BrickLink 6-month new average and the list price. */
export function EstimatorModal({ onClose }) {
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const lookup = async (value) => {
    const q = String(value).trim();
    if (!q) return;
    setScanning(false);
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      setResult(await fetchEstimate(q));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const onScan = (code) => {
    setQuery(code);
    lookup(code);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-md max-h-full overflow-y-auto relative animate-fade-in">
        <div className="flex items-center justify-between p-5 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Estimator</h2>
            <p className="text-xs text-slate-400 mt-0.5">What is a set worth on BrickLink? Type the number or scan the box.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5 transition-colors">
            <X size={16} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              lookup(query);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              inputMode="numeric"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Set number, e.g. 30637"
              autoFocus
              className="flex-1 min-w-0 bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600"
            />
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-bold px-4 rounded-xl transition-colors"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
              Look up
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setError(null);
              setScanning((v) => !v);
            }}
            className="flex items-center justify-center gap-2 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-200 text-sm font-bold py-2.5 rounded-xl transition-colors"
          >
            <ScanBarcode size={16} />
            {scanning ? "Stop scanning" : "Scan barcode"}
          </button>

          {scanning && <BarcodeScanner onScan={onScan} onError={(msg) => { setScanning(false); setError(msg); }} />}

          {error && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{error}</p>}
          {result && <Result est={result} />}
        </div>
      </div>
    </div>
  );
}
