import { useCallback, useEffect, useMemo, useState } from "react";
import { X, Download, RefreshCw, Trash2, Camera, Boxes } from "lucide-react";
import { colorName, itemImageUrl, itemCatalogUrl } from "../lib/usedParts.js";
import {
  PRICES_WORKFLOW,
  CONDITION_LABEL,
  buildStoreXml,
  fetchLoosePrices,
  lotPrice,
  stockTotals,
} from "../lib/looseParts.js";
import { LIST_PRICE_PCT } from "../lib/pricing.js";
import { dispatchWorkflow } from "../lib/githubFile.js";
import { addLots, priceKey } from "../lib/looseParts.js";
import { fetchLivePrice } from "../lib/blPrice.js";
import { StoreCount, useStoreInventory } from "../lib/storeInventory.jsx";
import { IdentifyPanel } from "./IdentifyPanel.jsx";
import { inputCls, Thumb } from "./usedPartsShared.jsx";

const money = (n) => `$${n.toFixed(2)}`;

function priceNote(source, entry) {
  switch (source) {
    case "sold": return `${LIST_PRICE_PCT}% of the 6-month average sold${entry?.qty_sold ? ` (${entry.qty_sold} sold)` : ""}`;
    case "stock": return `${LIST_PRICE_PCT}% of the current store average (none sold in 6 months)`;
    case "manual": return "your price";
    case "none": return "BrickLink has no price data. Enter your own.";
    default: return "waiting for BrickLink price…";
  }
}

function StockPanel({ stock, update, token, prices, pricesLoading, reloadPrices, onUnauthorized, store }) {
  const [message, setMessage] = useState("");
  const totals = useMemo(() => stockTotals(stock, prices), [stock, prices]);
  const sorted = useMemo(
    () => [...stock].sort((a, b) => a.item_no.localeCompare(b.item_no, undefined, { numeric: true }) || a.color_id - b.color_id),
    [stock]
  );
  const patch = (id, fields) => update((all) => all.map((l) => (l.id === id ? { ...l, ...fields } : l)));

  const download = () => {
    const { xml, count, skipped } = buildStoreXml(stock, prices);
    const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "bricklink-store-inventory.xml";
    a.click();
    URL.revokeObjectURL(url);
    setMessage(`Downloaded ${count} lot${count === 1 ? "" : "s"}${skipped ? `; ${skipped} without a price were left out` : ""}. On BrickLink: Inventory → Upload.`);
  };

  const refresh = async () => {
    const result = await dispatchWorkflow(PRICES_WORKFLOW, token, { force: "true" });
    if (result.unauthorized) onUnauthorized?.();
    setMessage(result.ok ? "Pricing started. It takes a few minutes; then press Reload prices." : result.error);
  };

  if (!stock.length) {
    return (
      <div className="flex-1 flex items-center justify-center py-16 text-slate-500 text-center">
        <div>
          <div className="text-5xl mb-3">🔩</div>
          <p className="font-semibold">No loose parts yet.</p>
          <p className="text-xs mt-1">Use <b>Identify from photo</b> to add pieces.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 min-h-0 flex-1">
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-xs text-slate-300 mr-auto">
          {totals.lots} lot{totals.lots === 1 ? "" : "s"} · {totals.pieces} pieces · listing value <b className="text-green-300">{money(totals.value)}</b>
          {totals.unpriced > 0 && <span className="text-amber-300"> · {totals.unpriced} not priced yet</span>}
        </p>
        <button onClick={reloadPrices} disabled={pricesLoading} className="flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg" title="Re-read the latest prices">
          <RefreshCw size={13} className={pricesLoading ? "animate-spin" : ""} /> Reload prices
        </button>
        <button onClick={store.refresh} disabled={store.loading} className="flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg" title="Re-check how many of each part your BrickLink store has">
          <RefreshCw size={13} className={store.loading ? "animate-spin" : ""} /> Recheck store
        </button>
        <button onClick={refresh} disabled={!token} className="bg-lego-card hover:bg-white/10 border border-white/10 disabled:opacity-40 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg" title={token ? "Ask BrickLink for fresh prices (runs in the background)" : "Connect GitHub first"}>
          Refresh from BrickLink
        </button>
        <button onClick={download} className="flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 text-white text-xs font-bold px-3 py-2 rounded-lg">
          <Download size={13} /> Download store XML
        </button>
      </div>
      {message && <p className="text-xs text-sky-300">{message}</p>}
      {store.error && <p className="text-xs text-red-300">{store.error}</p>}

      <div className="overflow-y-auto overflow-x-auto flex-1">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="sticky top-0 bg-lego-card">
            <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/10">
              <th className="pb-2">Part</th><th className="pb-2">Color</th><th className="pb-2">Cond.</th>
              <th className="pb-2">Qty</th><th className="pb-2">Price each</th><th className="pb-2 text-right pr-2">Lot</th><th />
            </tr>
          </thead>
          <tbody>
            {sorted.map((lot) => {
              const { price, source, entry } = lotPrice(lot, prices);
              return (
                <tr key={lot.id} className="border-t border-white/5">
                  <td className="py-1.5 pr-2">
                    <div className="flex items-center gap-2">
                      <Thumb src={itemImageUrl(lot)} className="w-9 h-9" />
                      <div className="min-w-0">
                        <a href={itemCatalogUrl(lot)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono text-xs">{lot.item_no}</a>
                        <p className="text-[11px] text-slate-400 truncate max-w-[220px]">{lot.name}</p>
                        <StoreCount item={lot} store={store} />
                      </div>
                    </div>
                  </td>
                  <td className="py-1.5 pr-2 text-xs text-slate-300">{lot.type === "P" ? colorName(lot.color_id) || "—" : "Minifig"}</td>
                  <td className="py-1.5 pr-2">
                    <select value={lot.condition} onChange={(e) => patch(lot.id, { condition: e.target.value })} className={`${inputCls} text-xs`}>
                      {Object.entries(CONDITION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <input type="number" min="1" value={lot.qty} onChange={(e) => patch(lot.id, { qty: Math.max(1, parseInt(e.target.value, 10) || 1) })} className={`${inputCls} w-20`} />
                  </td>
                  <td className="py-1.5 pr-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={lot.price ?? ""}
                        placeholder={price > 0 && source !== "manual" ? price.toFixed(2) : "price"}
                        onChange={(e) => patch(lot.id, { price: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
                        className={`${inputCls} w-24 ${lot.price ? "text-green-300 font-bold" : ""}`}
                        title="Type a price to override the automatic one; clear it to go back to automatic"
                      />
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 max-w-[210px]">{priceNote(source, entry)}</p>
                  </td>
                  <td className="py-1.5 pr-2 text-right font-bold text-white">{price > 0 ? money(price * lot.qty) : "—"}</td>
                  <td className="py-1.5 text-right">
                    <button onClick={() => update((all) => all.filter((l) => l.id !== lot.id))} className="text-slate-500 hover:text-red-400" title="Remove"><Trash2 size={14} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">
        Prices are in CAD. Lots upload as new inventory lines, so if you already sell a part in the same color and condition, merge the quantities on BrickLink.
      </p>
    </div>
  );
}

export function LoosePartsModal({ stock, update, status, token, onUnauthorized, onClose }) {
  const [tab, setTab] = useState(stock.length ? "stock" : "identify");
  const store = useStoreInventory();
  const [prices, setPrices] = useState(null);
  const [pricesLoading, setPricesLoading] = useState(false);

  const reloadPrices = useCallback(async () => {
    setPricesLoading(true);
    const data = await fetchLoosePrices(token);
    setPrices(data?.items ?? {});
    setPricesLoading(false);
  }, [token]);

  useEffect(() => {
    reloadPrices();
  }, [reloadPrices]);

  // Lots the price job hasn't reached yet (new, or stock not synced to GitHub) are priced live from BrickLink.
  const [livePrices, setLivePrices] = useState({});
  const missingKeys = prices
    ? [...new Set(stock.filter((l) => !l.price && !prices[priceKey(l)]).map(priceKey))].join(",")
    : "";
  useEffect(() => {
    if (!missingKeys) return;
    for (const key of missingKeys.split(",")) {
      const [type, item_no, color_id, condition] = key.split("|");
      fetchLivePrice({ type, item_no, color_id: Number(color_id), condition })
        .then((entry) => setLivePrices((p) => ({ ...p, [key]: entry })))
        .catch(() => {});
    }
  }, [missingKeys]);

  const statusColor = { saved: "text-green-400", saving: "text-slate-400", error: "text-red-400", local: "text-amber-300", idle: "text-slate-500" }[status.kind];
  const priceMap = useMemo(() => ({ ...livePrices, ...(prices ?? {}) }), [livePrices, prices]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-5xl h-[88vh] flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-black text-white">Loose Parts</h2>
            <p className={`text-xs ${statusColor}`}>{status.msg || "Identify loose pieces from a photo, then list them in your BrickLink store."}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: "stock", label: `Stock (${stock.length})`, icon: <Boxes size={13} /> },
            { id: "identify", label: "Identify from photo", icon: <Camera size={13} /> },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl border transition-colors ${
                tab === t.id ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-400 hover:text-white"
              }`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {tab === "stock" ? (
          <StockPanel stock={stock} update={update} token={token} prices={priceMap} pricesLoading={pricesLoading} reloadPrices={reloadPrices} onUnauthorized={onUnauthorized} store={store} />
        ) : (
          <IdentifyPanel
            store={store}
            onAdd={(lots) => {
              update((all) => addLots(all, lots));
              setTab("stock");
            }}
          />
        )}
      </div>
    </div>
  );
}
