import { useCallback, useEffect, useMemo, useState } from "react";
import { X, RefreshCw, Loader2, Check, ChevronDown, MapPin } from "lucide-react";
import { useStoreInventory } from "../lib/storeInventory.jsx";
import { locate, describeLocation, zoneName } from "../lib/locations.js";
import { STATUSES, STATUS_LABEL, buildPicklist, fetchOrders, imageUrl, pruneDone, readDone, storeKeyFor, writeDone } from "../lib/orders.js";
import { DEFAULT_PACKAGING_G, PACKAGING_KEY, fetchWeights, orderWeight } from "../lib/orderWeight.js";
import { PostageModal } from "./PostageModal.jsx";
import { LinkChips, catalogUrl, orderUrl } from "../lib/links.jsx";

const STATUS_TONE = {
  PENDING: "bg-slate-500/20 text-slate-300",
  UPDATED: "bg-amber-500/20 text-amber-300",
  PROCESSING: "bg-amber-500/20 text-amber-300",
  READY: "bg-sky-500/20 text-sky-300",
  PAID: "bg-green-500/20 text-green-300",
  PACKED: "bg-purple-500/20 text-purple-300",
};

const COND = { N: "New", U: "Used" };
const money = (n, cur) => (n == null || n === "" ? "" : `${cur === "CAD" || !cur ? "$" : `${cur} `}${Number(n).toFixed(2)}`);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

function StoreNow({ item, store }) {
  if (!store.inventory) return null;
  const key = storeKeyFor(item);
  if (!key) return null;
  const have = store.inventory.items?.[key];
  const parts = have ? [have.U && `${have.U} used`, have.N && `${have.N} new`].filter(Boolean).join(", ") : "";
  return <span className="text-[11px] text-sky-300/90">{parts ? `Store now: ${parts}` : "None left in store"}</span>;
}

function Thumb({ item }) {
  return (
    <img
      src={imageUrl(item)}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      className="w-12 h-12 object-contain bg-black/20 rounded-lg shrink-0"
      onError={(e) => (e.target.style.visibility = "hidden")}
    />
  );
}

function ItemLine({ item, ctx, store }) {
  const loc = locate(item, ctx);
  return (
    <li className="flex items-center gap-3 py-2">
      <Thumb item={item} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-white leading-snug">{item.name || item.item_no}</p>
        <p className="text-[11px] text-slate-400">
          {item.item_no}
          {item.type === "PART" && item.color_name ? ` · ${item.color_name}` : ""} · {COND[item.condition] || item.condition}
        </p>
        <p className={`text-[11px] flex items-center gap-1 ${loc.source === "unmapped" ? "text-slate-500" : "text-amber-300"}`}>
          <MapPin size={11} /> {describeLocation(loc)}
          {loc.note && loc.note !== loc.spot ? ` · ${loc.note}` : ""}
          {loc.source === "unmapped" && loc.note ? ` · ${loc.note}` : ""}
        </p>
        <StoreNow item={item} store={store} />
        <LinkChips className="mt-1" links={[{ label: "Catalog", href: catalogUrl(item) }]} />
      </div>
      <span className="text-lg font-black text-white shrink-0">×{item.qty}</span>
    </li>
  );
}

function OrderCard({ order, ctx, store, onPostage }) {
  const [open, setOpen] = useState(false);
  const [packaging, setPackaging] = useState(() => localStorage.getItem(PACKAGING_KEY) || String(DEFAULT_PACKAGING_G));
  const [weigh, setWeigh] = useState({ loading: false, error: "" });
  const [msgs, setMsgs] = useState(null); // null = not asked; { loading, error, list }

  const loadMessages = async () => {
    setMsgs({ loading: true, error: "", list: [] });
    try {
      const resp = await fetch(`/api/order-messages?id=${encodeURIComponent(order.order_id)}`, { cache: "no-store" });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(body.error || `Couldn't load messages (${resp.status}).`);
      setMsgs({ loading: false, error: "", list: body.messages || [] });
    } catch (e) {
      setMsgs({ loading: false, error: e.message || "Couldn't reach the server.", list: [] });
    }
  };

  const postage = async () => {
    setWeigh({ loading: true, error: "" });
    try {
      const weights = await fetchWeights(order.items);
      const w = orderWeight(order, weights, packaging);
      const note = `Order #${order.order_id}: ${w.items} g of items + ${Number(packaging) || 0} g packaging, from BrickLink catalog weights.${
        w.missing.length ? ` No catalog weight for ${w.missing.length} item${w.missing.length === 1 ? "" : "s"} (${w.missing.map((m) => m.item_no).join(", ")}), counted as 0: weigh the envelope to be sure.` : ""
      }`;
      setWeigh({ loading: false, error: "" });
      onPostage({ grams: w.grams, note });
    } catch (e) {
      setWeigh({ loading: false, error: e.message });
    }
  };

  return (
    <div className="bg-white/5 border border-white/10 rounded-xl">
      <button onClick={() => setOpen((v) => !v)} className="w-full flex items-center gap-3 p-3 text-left">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-white truncate">
            #{order.order_id} · {order.buyer_name || "Unknown buyer"}
          </p>
          <p className="text-[11px] text-slate-400">
            {day(order.date_ordered)} · {order.total_count} piece{order.total_count === 1 ? "" : "s"} in {order.unique_count} lot{order.unique_count === 1 ? "" : "s"}
            {order.grand_total != null ? ` · ${money(order.grand_total, order.currency)}` : ""}
          </p>
        </div>
        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS_TONE[order.status] || STATUS_TONE.PENDING}`}>{STATUS_LABEL[order.status] || order.status}</span>
        <ChevronDown size={16} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <>
        <ul className="px-3 pb-2 divide-y divide-white/5 border-t border-white/10">
          {order.items.map((it, i) => (
            <ItemLine key={`${it.inventory_id}-${i}`} item={it} ctx={ctx} store={store} />
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-t border-white/10 text-xs text-slate-400">
          <span>Packaging</span>
          <input
            type="text"
            inputMode="numeric"
            value={packaging}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, 3);
              setPackaging(v);
              localStorage.setItem(PACKAGING_KEY, v);
            }}
            className="w-14 bg-lego-accent/30 border border-white/10 text-white text-center rounded-lg py-1"
            aria-label="Packaging weight in grams"
          />
          <span>g</span>
          <span className="flex-1" />
          {weigh.error && <span className="text-red-300">{weigh.error}</span>}
          <LinkChips links={[{ label: "Open order / reply", href: orderUrl(order.order_id) }]} />
          <button onClick={loadMessages} disabled={msgs?.loading} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white font-bold">
            {msgs?.loading && <Loader2 size={12} className="animate-spin" />} 💬 Messages
          </button>
          <button onClick={postage} disabled={weigh.loading} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-lego-blue hover:bg-blue-600 disabled:opacity-50 text-white font-bold">
            {weigh.loading && <Loader2 size={12} className="animate-spin" />} 🧮 Weigh &amp; postage
          </button>
        </div>
        {msgs && !msgs.loading && (
          <div className="px-3 py-2 border-t border-white/10 text-xs">
            {msgs.error ? (
              <p className="text-red-300">{msgs.error}</p>
            ) : msgs.list.length === 0 ? (
              <p className="text-slate-500">No messages on this order.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {msgs.list.map((m, i) => (
                  <li key={i} className="bg-black/20 rounded-lg p-2">
                    <p className="text-[11px] text-slate-400">{m.from} · {day(m.date)}{m.subject ? ` · ${m.subject}` : ""}</p>
                    <p className="text-slate-100 whitespace-pre-wrap break-words">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-slate-500 mt-2">To answer, use Open order / reply: BrickLink doesn't let other apps send messages.</p>
          </div>
        )}
        </>
      )}
    </div>
  );
}

function PickRow({ row, done, onToggle, store }) {
  return (
    <li>
      <button onClick={onToggle} className={`w-full flex items-center gap-3 py-2.5 text-left transition-opacity ${done ? "opacity-40" : ""}`}>
        <span className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${done ? "bg-green-500 border-green-500" : "border-white/30"}`}>
          {done && <Check size={14} className="text-white" />}
        </span>
        <Thumb item={row} />
        <div className="min-w-0 flex-1">
          <p className={`text-sm text-white leading-snug ${done ? "line-through" : ""}`}>{row.name || row.item_no}</p>
          <p className="text-[11px] text-slate-400">
            {row.item_no}
            {row.type === "PART" && row.color_name ? ` · ${row.color_name}` : ""} · {COND[row.condition] || row.condition}
          </p>
          <p className="text-[11px] text-slate-400">
            {row.spot && <span className="text-amber-300 font-semibold">{row.spot}</span>}
            {row.source === "unmapped" && <span className="text-slate-500">{row.note || "location not mapped yet"}</span>}
            {row.note && row.source !== "unmapped" && row.note !== row.spot ? <span className="text-slate-500"> · {row.note}</span> : null}
          </p>
          <p className="text-[11px] text-slate-500">
            {row.orders.map((o) => `#${o.order_id}${row.orders.length > 1 || o.qty !== row.qty ? ` ×${o.qty}` : ""}`).join(", ")}
            {" · "}
            <StoreNow item={row} store={store} />
          </p>
        </div>
        <span className="text-2xl font-black text-white shrink-0">×{row.qty}</span>
      </button>
    </li>
  );
}

/** Unshipped BrickLink orders: a list per order, and a picklist for all of them in the order you walk the room. */
export function OrdersModal({ onClose, themes }) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const [view, setView] = useState("picklist");
  const [statuses, setStatuses] = useState(() => new Set(STATUSES));
  const [includePacked, setIncludePacked] = useState(false);
  const [done, setDone] = useState(readDone);
  const [postage, setPostage] = useState(null); // { grams, note } while the postage screen is open
  const store = useStoreInventory();
  const ctx = useMemo(() => ({ themes }), [themes]);

  const load = useCallback((fresh) => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    fetchOrders(fresh)
      .then((data) => setState({ data, error: "", loading: false }))
      .catch((e) => setState((s) => ({ data: s.data, error: e.message, loading: false })));
  }, []);
  useEffect(() => load(false), [load]);

  const orders = useMemo(() => (state.data?.orders || []).filter((o) => statuses.has(o.status)), [state.data, statuses]);
  const picklist = useMemo(() => buildPicklist(orders.filter((o) => includePacked || o.status !== "PACKED"), ctx), [orders, includePacked, ctx]);

  // Ticks belong to rows still on an open order; the full open set decides what is stale, not the current filter.
  useEffect(() => {
    if (!state.data) return;
    const live = buildPicklist(state.data.orders, ctx);
    setDone((d) => {
      const next = pruneDone(d, live);
      if (Object.keys(next).length !== Object.keys(d).length) writeDone(next);
      return Object.keys(next).length === Object.keys(d).length ? d : next;
    });
  }, [state.data, ctx]);

  const toggle = (key) =>
    setDone((d) => {
      const next = { ...d };
      if (next[key]) delete next[key];
      else next[key] = true;
      writeDone(next);
      return next;
    });

  const rows = picklist.flatMap((g) => g.rows);
  const picked = rows.filter((r) => done[r.key]).length;
  const toggleStatus = (s) =>
    setStatuses((cur) => {
      const next = new Set(cur);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-2xl max-h-full flex flex-col relative animate-fade-in">
        <div className="flex items-center justify-between p-4 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Orders to fill</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {state.data ? `${orders.length} order${orders.length === 1 ? "" : "s"} · unshipped BrickLink orders` : "Unshipped BrickLink orders"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                load(true);
                store.refresh();
              }}
              disabled={state.loading}
              aria-label="Refresh"
              title="Refresh orders and store stock"
              className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5 transition-colors disabled:opacity-50"
            >
              {state.loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            </button>
            <button onClick={onClose} aria-label="Close" className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5 transition-colors">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="px-4 py-3 flex flex-col gap-2.5 border-b border-white/10">
          <div className="flex gap-1.5">
            {[["picklist", "Picklist"], ["orders", "Orders"]].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setView(id)}
                className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-colors ${view === id ? "bg-lego-blue text-white" : "bg-white/5 text-slate-300 hover:bg-white/10"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <button
                key={s}
                onClick={() => toggleStatus(s)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-colors ${statuses.has(s) ? `${STATUS_TONE[s]} border-white/20` : "border-white/10 text-slate-600"}`}
              >
                {STATUS_LABEL[s]}
                {state.data ? ` ${state.data.orders.filter((o) => o.status === s).length}` : ""}
              </button>
            ))}
          </div>
          {view === "picklist" && (
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <input type="checkbox" checked={includePacked} onChange={(e) => setIncludePacked(e.target.checked)} />
              Include orders that are already packed
            </label>
          )}
        </div>

        <div className="overflow-y-auto p-4 flex flex-col gap-3">
          {state.error && <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">{state.error}</p>}
          {state.loading && !state.data && <p className="text-sm text-slate-400 text-center py-8">Loading your orders…</p>}
          {state.data?.truncated && <p className="text-xs text-amber-300">Showing the newest 60 open orders only.</p>}
          {state.data && orders.length === 0 && <p className="text-sm text-slate-400 text-center py-8">Nothing to fill. Nice.</p>}

          {view === "orders" && orders.map((o) => <OrderCard key={o.order_id} order={o} ctx={ctx} store={store} onPostage={setPostage} />)}

          {view === "picklist" && rows.length > 0 && (
            <>
              <p className="text-xs text-slate-400">
                {picked} of {rows.length} picked · walking order starts at the desk
                <button
                  onClick={() => {
                    const next = {};
                    setDone(next);
                    writeDone(next);
                  }}
                  className="ml-2 underline hover:text-white"
                >
                  Clear ticks
                </button>
              </p>
              {picklist.map((g) => (
                <section key={g.zone} className="bg-white/5 border border-white/10 rounded-xl">
                  <h3 className="px-3 pt-3 pb-1 text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                    <MapPin size={12} /> {zoneName(g.zone)}
                    <span className="text-slate-500 font-bold normal-case tracking-normal">
                      {g.rows.filter((r) => done[r.key]).length}/{g.rows.length}
                    </span>
                  </h3>
                  <ul className="px-3 divide-y divide-white/5">
                    {g.rows.map((r) => (
                      <PickRow key={r.key} row={r} done={!!done[r.key]} onToggle={() => toggle(r.key)} store={store} />
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>
      </div>
      {postage && <PostageModal initial={postage} onClose={() => setPostage(null)} />}
    </div>
  );
}
