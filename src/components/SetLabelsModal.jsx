import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, Search, X } from "lucide-react";
import { BrickBorder } from "./labelParts.jsx";
import { fetchSetLabelInfo } from "../lib/rebrickable.js";
import { buildSetLabel, usedEntryFor } from "../lib/setLabel.js";
import { isSetNumber, setImageUrl } from "../lib/usedParts.js";

const NUMBER_MAX_PT = 104;
const INFO_CACHE_KEY = "set_label_info_v1";

const readInfoCache = () => {
  try {
    return JSON.parse(localStorage.getItem(INFO_CACHE_KEY)) || {};
  } catch {
    return {};
  }
};

function SetPhoto({ set }) {
  // The dashboard's own copy first, then BrickLink's picture; nothing at all beats a broken-image icon on a printed label.
  const sources = [set.image_url, setImageUrl(set.set_id)].filter(Boolean);
  const [tried, setTried] = useState(0);
  useEffect(() => setTried(0), [set.image_url, set.set_id]);
  if (tried >= sources.length) return null;
  return <img src={sources[tried]} alt="" onError={() => setTried(tried + 1)} />;
}

/** A 150 × 100 mm bag label. The set number is the biggest thing on it and shrinks only as far as it must to fit. */
function SetLabel({ set, label }) {
  const bandRef = useRef(null);
  const numberRef = useRef(null);

  useLayoutEffect(() => {
    const band = bandRef.current;
    const number = numberRef.current;
    if (!band || !number) return;
    const style = getComputedStyle(band);
    const available = band.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    band.style.setProperty("--number-size", `${NUMBER_MAX_PT}pt`);
    if (number.offsetWidth > available) {
      band.style.setProperty("--number-size", `${Math.floor((NUMBER_MAX_PT * available) / number.offsetWidth * 10) / 10}pt`);
    }
  }, [label.number]);

  const meta = [label.theme, label.year].filter(Boolean).join(" · ");
  const missing = label.status?.startsWith("Missing");
  return (
    <div className="shipping-label set-label">
      <BrickBorder />
      <div className="set-label-body">
        <div className="set-label-number" ref={bandRef}>
          <span ref={numberRef}>{label.number}</span>
        </div>
        <div className="set-label-row">
          <div className="set-label-photo">
            <SetPhoto set={set} />
          </div>
          <div className="set-label-info">
            <p className="set-label-name">{label.name}</p>
            {meta && <p className="set-label-meta">{meta}</p>}
            <div className="set-label-stats">
              {label.pieces && (
                <p>
                  <b>{label.pieces.toLocaleString("en-US")}</b> pieces
                </p>
              )}
              {label.minifigs && (
                <p>
                  <b>{label.minifigs}</b> {label.minifigs === 1 ? "minifig" : "minifigs"}
                </p>
              )}
            </div>
            <div className="set-label-chips">
              {label.box && <span>Box</span>}
              {label.instructions && <span>Instructions</span>}
              {label.status && <span className={missing ? "set-label-chip-alert" : ""}>{label.status}</span>}
            </div>
            {label.note && <p className="set-label-note">{label.note}</p>}
            {label.location && <p className="set-label-where">{label.location}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

const FILTERS = [
  { id: "used", label: "Used" },
  { id: "new", label: "New" },
  { id: "all", label: "All" },
];

export function SetLabelsModal({ onClose, sets, usedSets }) {
  const [filter, setFilter] = useState("used");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [focusId, setFocusId] = useState(null);
  const [edits, setEdits] = useState({});
  const [infos, setInfos] = useState(readInfoCache);
  const [pending, setPending] = useState(() => new Set());
  const [lookupError, setLookupError] = useState("");
  const inflight = useRef(new Set());
  const alive = useRef(true);

  useEffect(() => () => { alive.current = false; }, []);

  const candidates = useMemo(
    () =>
      sets
        .filter((s) => isSetNumber(s.set_number))
        .sort((a, b) => parseInt(a.set_number, 10) - parseInt(b.set_number, 10) || a.id.localeCompare(b.id)),
    [sets]
  );
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter(
      (s) =>
        (filter === "all" || (filter === "used") === (s.condition === "used")) &&
        (!q || `${s.set_number} ${s.name} ${s.theme}`.toLowerCase().includes(q))
    );
  }, [candidates, filter, search]);

  const byId = useMemo(() => new Map(candidates.map((s) => [s.id, s])), [candidates]);
  const focus = byId.get(focusId) || shown[0] || null;
  const printIds = selected.filter((id) => byId.has(id));
  const toPrint = (printIds.length ? printIds.map((id) => byId.get(id)) : focus ? [focus] : []);

  // Pieces, year and figures come from Rebrickable and BrickLink; look each set up once and remember it on this device.
  const wantKey = [...new Set([...toPrint.map((s) => s.set_id), focus?.set_id].filter(Boolean))].join(",");
  useEffect(() => {
    const missing = wantKey.split(",").filter((id) => id && !infos[id] && !inflight.current.has(id));
    if (!missing.length) return;
    (async () => {
      for (const id of missing) {
        if (!alive.current) return;
        inflight.current.add(id);
        setPending((p) => new Set(p).add(id));
        try {
          const info = await fetchSetLabelInfo(id);
          if (!alive.current) return;
          setLookupError("");
          setInfos((all) => {
            const next = { ...all, [id]: info };
            try {
              localStorage.setItem(INFO_CACHE_KEY, JSON.stringify(next));
            } catch {
              // storage full or blocked: the lookup is just repeated next time
            }
            return next;
          });
        } catch (e) {
          if (!alive.current) return;
          setLookupError(`Couldn't look up ${id}: ${e.message} Type the pieces in by hand.`);
          setInfos((all) => ({ ...all, [id]: {} }));
        } finally {
          inflight.current.delete(id);
          if (alive.current) setPending((p) => { const next = new Set(p); next.delete(id); return next; });
        }
      }
    })();
    // infos is read only to skip sets already known; re-running on its changes would not add lookups
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantKey]);

  const labelFor = (s) =>
    buildSetLabel({ set: s, entry: usedEntryFor(usedSets, s), info: infos[s.set_id] || {}, edit: edits[s.id] || {} });
  const setEdit = (id, field, value) => setEdits((all) => ({ ...all, [id]: { ...all[id], [field]: value } }));

  const toggle = (id) => setSelected((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));
  const allShownSelected = shown.length > 0 && shown.every((s) => selected.includes(s.id));
  const toggleShown = () =>
    setSelected((all) =>
      allShownSelected ? all.filter((id) => !shown.some((s) => s.id === id)) : [...new Set([...all, ...shown.map((s) => s.id)])]
    );

  const lookingUp = toPrint.some((s) => !infos[s.set_id]);
  const focusLabel = focus ? labelFor(focus) : null;
  const focusEdit = (focus && edits[focus.id]) || {};
  const focusInfo = (focus && infos[focus.set_id]) || {};

  const printRoot = createPortal(
    <div className="shipping-label-print-root" aria-hidden="true">
      <style>{"@page { size: 150mm 100mm; margin: 0; }"}</style>
      {toPrint.map((s) => (
        <SetLabel key={s.id} set={s} label={labelFor(s)} />
      ))}
    </div>,
    document.body
  );

  return (
    <>
      {printRoot}
      <div
        className="shipping-label-modal fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        onClick={(event) => event.target === event.currentTarget && onClose()}
      >
        <div className="card w-full max-w-5xl max-h-[92vh] overflow-y-auto animate-fade-in">
          <div className="shipping-label-controls flex items-center justify-between px-6 py-4 border-b border-white/10">
            <div>
              <h2 className="text-lg font-black text-white">Set Labels</h2>
              <p className="text-xs text-slate-400">Bag labels, 150 × 100 mm landscape (same as the address label). Tick several sets to print them in one go.</p>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close set labels">
              <X size={18} />
            </button>
          </div>

          <div className="grid md:grid-cols-[320px_1fr] gap-6 p-6">
            <div className="shipping-label-controls min-w-0">
              <div className="flex gap-1.5 mb-3">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFilter(f.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold ${filter === f.id ? "bg-lego-blue text-white" : "bg-white/5 text-slate-400 hover:text-white"}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="relative mb-3">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Set number, name or theme"
                  aria-label="Search sets"
                  className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl pl-9 pr-3 py-2 focus:outline-none focus:ring-1 focus:ring-lego-blue"
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={allShownSelected} onChange={toggleShown} />
                  Select all shown ({shown.length})
                </label>
                {selected.length > 0 && (
                  <button onClick={() => setSelected([])} className="text-slate-400 hover:text-white underline">
                    Clear ({selected.length})
                  </button>
                )}
              </div>
              <ul className="max-h-[52vh] overflow-y-auto rounded-xl border border-white/10 divide-y divide-white/5">
                {shown.map((s) => (
                  <li
                    key={s.id}
                    className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer ${focus?.id === s.id ? "bg-lego-blue/25" : "hover:bg-white/5"}`}
                    onClick={() => setFocusId(s.id)}
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(s.id)}
                      onChange={() => toggle(s.id)}
                      onClick={(event) => event.stopPropagation()}
                      aria-label={`Print a label for ${s.set_number}`}
                    />
                    <span className="font-black text-white text-sm tabular-nums w-14 shrink-0">{s.set_number}</span>
                    <span className="text-xs text-slate-400 truncate">{s.name}</span>
                  </li>
                ))}
                {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">No sets match.</li>}
              </ul>
            </div>

            <div className="min-w-0 flex flex-col items-center gap-4">
              {focus && focusLabel ? (
                <>
                  <div className="set-label-preview shadow-xl" aria-label={`Label preview for set ${focusLabel.number}`}>
                    <SetLabel set={focus} label={focusLabel} />
                  </div>
                  <div className="shipping-label-controls w-full max-w-[560px] grid grid-cols-2 gap-3">
                    {[
                      ["pieces", "Pieces", focusInfo.pieces],
                      ["minifigs", "Minifigs", focusInfo.minifigs],
                    ].map(([field, title, found]) => (
                      <div key={field}>
                        <label htmlFor={`set-label-${field}`} className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
                          {title}
                        </label>
                        <input
                          id={`set-label-${field}`}
                          inputMode="numeric"
                          value={focusEdit[field] ?? ""}
                          onChange={(event) => setEdit(focus.id, field, event.target.value.replace(/\D/g, ""))}
                          placeholder={pending.has(focus.set_id) ? "Looking up…" : found ? `${found} (looked up)` : "Type if known"}
                          className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2 focus:outline-none focus:ring-1 focus:ring-lego-blue"
                        />
                      </div>
                    ))}
                    <div className="col-span-2">
                      <label htmlFor="set-label-note" className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
                        Note on label (optional)
                      </label>
                      <input
                        id="set-label-note"
                        value={focusEdit.note ?? ""}
                        maxLength={60}
                        onChange={(event) => setEdit(focus.id, "note", event.target.value)}
                        placeholder="e.g. Missing the rear wheel"
                        className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2 focus:outline-none focus:ring-1 focus:ring-lego-blue"
                      />
                    </div>
                  </div>
                  {lookupError && (
                    <p role="alert" className="shipping-label-controls w-full max-w-[560px] text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg p-3">
                      {lookupError}
                    </p>
                  )}
                  <button
                    onClick={() => window.print()}
                    disabled={!toPrint.length || lookingUp}
                    className="shipping-label-controls flex items-center justify-center gap-2 bg-lego-blue hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold px-5 py-3 rounded-xl"
                  >
                    <Printer size={16} />
                    {lookingUp ? "Looking up pieces…" : `Print ${toPrint.length} label${toPrint.length === 1 ? "" : "s"}`}
                  </button>
                  <p className="shipping-label-controls text-xs text-slate-500">Choose 100 × 150 mm paper in your printer settings.</p>
                </>
              ) : (
                <p className="text-sm text-slate-500 py-12">Pick a set to preview its label.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
