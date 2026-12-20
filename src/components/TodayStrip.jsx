import { useEffect, useState } from "react";
import { fetchOrders } from "../lib/orders.js";

// "What to do today": one row of tiles above the summary. Each tile opens the screen where you do that job.
// Zero counts are dimmed so the tiles with work waiting stand out.

function Tile({ icon, count, label, sub, onClick, tone = "text-white" }) {
  const idle = count === 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`card min-w-0 p-3 text-left hover:brightness-125 transition-all ${idle ? "opacity-50" : ""}`}
    >
      <div className="flex items-center gap-2">
        <span className="text-lg" aria-hidden="true">{icon}</span>
        <span className={`text-2xl font-black leading-none ${idle ? "text-slate-400" : tone}`}>{count ?? "…"}</span>
      </div>
      <p className="text-xs font-bold text-slate-200 mt-1.5">{label}</p>
      {sub && <p className="text-[11px] text-slate-500 truncate">{sub}</p>}
    </button>
  );
}

export function TodayStrip({ strongUnlisted, looseLots, wantedParts, onOpenOrders, onShowStrongSell, onOpenLooseParts, onOpenWanted }) {
  // null = still loading, false = BrickLink orders unavailable (tile hidden)
  const [orders, setOrders] = useState(null);

  useEffect(() => {
    let alive = true;
    fetchOrders()
      .then((body) => {
        if (!alive) return;
        const list = body.orders || [];
        const packed = list.filter((o) => o.status === "PACKED").length;
        setOrders({ toPack: list.length - packed, packed });
      })
      .catch(() => alive && setOrders(false));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section aria-label="Today" className="mb-6">
      <p className="text-[10px] text-slate-400 uppercase tracking-wider mb-2">Today</p>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {orders !== false && (
          <Tile
            icon="📦"
            count={orders ? orders.toPack : null}
            label="Orders to pack"
            sub={orders ? (orders.packed ? `${orders.packed} packed, waiting to ship` : "Open the picklist") : "Checking BrickLink…"}
            tone="text-lego-yellow"
            onClick={onOpenOrders}
          />
        )}
        <Tile
          icon="🔥"
          count={strongUnlisted}
          label="Strong Sell, not listed"
          sub="Sets worth listing on BrickLink"
          tone="text-green-400"
          onClick={onShowStrongSell}
        />
        <Tile icon="🔩" count={looseLots} label="Loose part lots" sub="Waiting to list on BrickLink" onClick={onOpenLooseParts} />
        <Tile icon="🧩" count={wantedParts} label="Wanted parts" sub="To order for used sets" onClick={onOpenWanted} />
      </div>
    </section>
  );
}
