import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, Search, X } from "lucide-react";
import { BorderPicker, FineTuning, LabelBorder, PrintAlignment, nudgeCss, useLabelBorder, useLabelNudge } from "./labelParts.jsx";
import { fetchSetLabelInfo } from "../lib/rebrickable.js";
import { buildSetLabel, usedEntryFor } from "../lib/setLabel.js";
import { canShow, thermalPhoto } from "../lib/thermalImage.js";
import { bareSetNo, normalizeSetId, setImageUrl } from "../lib/usedParts.js";

const NUMBER_MAX_PT = 104;
const INFO_CACHE_KEY = "set_label_info_v2";
const SET_NUMBER = /^\d{3,7}(-\d+)?$/;

const readInfoCache = () => {
  try {
    return JSON.parse(localStorage.getItem(INFO_CACHE_KEY)) || {};
  } catch {
    return {};
  }
};

const PHOTO_CONTRAST = 1.6;

function SetPhoto({ sources }) {
  // Pure black-and-white dots are what a thermal printer prints best, but the browser may only read the pixels of a
  // picture whose server allows it (BrickLink's does, Rebrickable's doesn't), so each is tried in turn. If none can be
  // converted, the first that loads is shown as boosted greyscale. Nothing at all beats a broken-image icon on a label.
  const [shown, setShown] = useState(null);
  const key = sources.join("|");
  useEffect(() => {
    let cancelled = false;
    setShown(null);
    (async () => {
      for (const src of sources) {
        try {
          const url = await thermalPhoto(src, { contrast: PHOTO_CONTRAST });
          if (!cancelled) setShown({ src: url, className: "set-photo-bw" });
          return;
        } catch {
          // this picture can't be read; try the next
        }
      }
      for (const src of sources) {
        if (await canShow(src)) {
          if (!cancelled) setShown({ src, className: "set-photo-gray" });
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // key covers sources
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!shown) return null;
  return <img src={shown.src} className={shown.className} alt="" />;
}

/** A 150 × 100 mm bag label. The set number is the biggest thing on it and shrinks only as far as it must to fit. */
function SetLabel({ label, photos, border }) {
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
      <LabelBorder style={border} />
      <div className="set-label-body">
        <div className="set-label-number" ref={bandRef}>
          <span ref={numberRef}>{label.number}</span>
        </div>
        <div className="set-label-row">
          <div className="set-label-photo">
            <SetPhoto sources={photos} />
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
            {label.note && <p className="set-label-note">{label.note}</p>}
            <div className="set-label-chips">
              {label.box && <span>Box</span>}
              {label.instructions && <span>Instructions</span>}
              {label.status && <span className={missing ? "set-label-chip-alert" : ""}>{label.status}</span>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const FIELDS = [
  { id: "name", title: "Name", wide: true },
  { id: "theme", title: "Theme" },
  { id: "year", title: "Year", numeric: true },
  { id: "pieces", title: "Pieces", numeric: true },
  { id: "minifigs", title: "Minifigs", numeric: true },
];

/** Bag labels for used sets being put back together: type a set number and the rest is looked up and filled in. */
export function SetLabelsModal({ onClose, sets, usedSets }) {
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const [infos, setInfos] = useState(readInfoCache);
  const [errors, setErrors] = useState({});
  const [edits, setEdits] = useState({});
  const [border, setBorder] = useLabelBorder();
  const [nudge, setNudge] = useLabelNudge();
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // Wait for a pause in typing before asking anyone about the number.
  useEffect(() => {
    const text = query.trim();
    const timer = setTimeout(() => setSettled(SET_NUMBER.test(text) ? normalizeSetId(text) : ""), 500);
    return () => clearTimeout(timer);
  }, [query]);

  const setId = settled;
  useEffect(() => {
    if (!setId || infos[setId]) return;
    (async () => {
      try {
        const info = await fetchSetLabelInfo(setId);
        if (!alive.current) return;
        setErrors((all) => ({ ...all, [setId]: "" }));
        setInfos((all) => {
          const next = { ...all, [setId]: info };
          try {
            localStorage.setItem(INFO_CACHE_KEY, JSON.stringify(next));
          } catch {
            // storage full or blocked: the lookup is just repeated next time
          }
          return next;
        });
      } catch (e) {
        if (alive.current) setErrors((all) => ({ ...all, [setId]: e.message }));
      }
    })();
    // infos is read only to skip numbers already known
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setId]);

  // If it's already in the dashboard, its name, theme and photo are used and its parts list says what's missing.
  const owned = useMemo(() => {
    if (!setId) return null;
    const matches = sets.filter((s) => bareSetNo(s.set_id || s.set_number) === bareSetNo(setId));
    return matches.find((s) => s.condition === "used") || matches[0] || null;
  }, [sets, setId]);

  const info = infos[setId] || {};
  const edit = edits[setId] || {};
  const set = setId
    ? { set_id: setId, set_number: bareSetNo(setId), name: owned?.name || "", theme: owned?.theme || "", condition: "used" }
    : null;
  const entry = set ? usedEntryFor(usedSets, set) : null;
  const prefill = set ? buildSetLabel({ set, entry, info }) : null;
  const label = set ? buildSetLabel({ set, entry, info, edit }) : null;
  const photos = set ? [owned?.image_url, setImageUrl(setId), info.image].filter(Boolean) : [];

  const looking = Boolean(setId) && !infos[setId] && !errors[setId];
  const setEdit = (field, value) => setEdits((all) => ({ ...all, [setId]: { ...all[setId], [field]: value } }));

  const printRoot = createPortal(
    <div className="shipping-label-print-root" aria-hidden="true">
      <style>{`@page { size: 150mm 100mm; margin: 0; } ${nudgeCss(nudge)}`}</style>
      {label && <SetLabel label={label} photos={photos} border={border} />}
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
              <p className="text-xs text-slate-400">Bag labels for used sets, 150 × 100 mm landscape (same as the address label). Type a set number and the rest fills in.</p>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close set labels">
              <X size={18} />
            </button>
          </div>

          <div className="grid md:grid-cols-[300px_1fr] gap-6 p-6">
            <div className="shipping-label-controls min-w-0 space-y-4">
              <div>
                <label htmlFor="set-label-number" className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  Set number
                </label>
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    id="set-label-number"
                    autoFocus
                    inputMode="numeric"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="e.g. 71395"
                    className="w-full bg-lego-accent/30 border border-white/10 text-white text-xl font-black tabular-nums rounded-xl pl-10 pr-3 py-3 focus:outline-none focus:ring-1 focus:ring-lego-blue"
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-500 min-h-[1rem]" aria-live="polite">
                  {looking ? "Looking it up…" : !errors[setId] && owned ? "In your dashboard, so its name, theme and photo come from there." : ""}
                </p>
                {errors[setId] && (
                  <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg p-3">
                    {errors[setId]} You can still type the details in by hand.
                  </p>
                )}
              </div>

              {label && (
                <div className="grid grid-cols-2 gap-3">
                  {FIELDS.map((f) => (
                    <div key={f.id} className={f.wide ? "col-span-2" : ""}>
                      <label htmlFor={`set-label-${f.id}`} className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
                        {f.title}
                      </label>
                      <input
                        id={`set-label-${f.id}`}
                        inputMode={f.numeric ? "numeric" : undefined}
                        value={edit[f.id] ?? (prefill[f.id] ? String(prefill[f.id]) : "")}
                        onChange={(event) => setEdit(f.id, f.numeric ? event.target.value.replace(/\D/g, "") : event.target.value)}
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
                      value={edit.note ?? ""}
                      maxLength={60}
                      onChange={(event) => setEdit("note", event.target.value)}
                      placeholder="e.g. Missing the rear wheel"
                      className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2 focus:outline-none focus:ring-1 focus:ring-lego-blue"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="min-w-0 flex flex-col items-center gap-4">
              {label ? (
                <>
                  <div className="set-label-preview shadow-xl" aria-label={`Label preview for set ${label.number}`}>
                    <SetLabel label={label} photos={photos} border={border} />
                  </div>
                  <button
                    onClick={() => window.print()}
                    disabled={looking}
                    className="shipping-label-controls flex items-center justify-center gap-2 bg-lego-blue hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold px-5 py-3 rounded-xl"
                  >
                    <Printer size={16} />
                    {looking ? "Looking it up…" : "Print label"}
                  </button>
                  <p className="shipping-label-controls text-xs text-slate-500">Choose 100 × 150 mm paper in your printer settings.</p>
                </>
              ) : (
                <p className="text-sm text-slate-500 py-24 text-center">Enter a set number to see its label.</p>
              )}
              <div className="w-full max-w-[560px]">
                <FineTuning>
                  <PrintAlignment nudge={nudge} onChange={setNudge} />
                </FineTuning>
              </div>
              <div className="w-full max-w-[560px]">
                <BorderPicker value={border} onChange={setBorder} columns="grid-cols-5" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
