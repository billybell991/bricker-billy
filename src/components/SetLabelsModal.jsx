import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, Search, X } from "lucide-react";
import { BorderPicker, LabelBorder, PrintAlignment, nudgeCss, useLabelBorder, useLabelNudge } from "./labelParts.jsx";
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

const PHOTO_KEY = "label_photo";
const PHOTO_MODES = [
  { id: "bw", name: "Crisp B&W", hint: "Pure black dots, best for label printers" },
  { id: "gray", name: "Gray boost", hint: "Greyscale with extra contrast" },
  { id: "original", name: "Original", hint: "Left to the printer driver" },
];

/** How the set photo is prepared for printing, remembered on this device. */
function useLabelPhoto() {
  const [photo, setPhoto] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PHOTO_KEY)) || {};
      return {
        mode: PHOTO_MODES.some((m) => m.id === saved.mode) ? saved.mode : "bw",
        contrast: Math.min(2.5, Math.max(1, Number(saved.contrast) || 1.6)),
      };
    } catch {
      return { mode: "bw", contrast: 1.6 };
    }
  });
  const change = (next) => {
    const value = { ...photo, ...next };
    setPhoto(value);
    try {
      localStorage.setItem(PHOTO_KEY, JSON.stringify(value));
    } catch {
      // not remembered; the choice still applies until the window closes
    }
  };
  return [photo, change];
}

function PhotoControls({ photo, onChange }) {
  return (
    <fieldset className="shipping-label-controls">
      <legend className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Set photo</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {PHOTO_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onChange({ mode: m.id })}
            aria-pressed={photo.mode === m.id}
            title={m.hint}
            className={`rounded-lg px-2 py-2 text-xs font-bold border ${photo.mode === m.id ? "border-lego-yellow bg-lego-blue/25 text-white" : "border-white/10 bg-white/5 hover:bg-white/10 text-slate-300"}`}
          >
            {m.name}
          </button>
        ))}
      </div>
      {photo.mode === "bw" && (
        <label className="flex items-center gap-3 mt-2 text-xs text-slate-400">
          Punch
          <input
            type="range"
            min="1"
            max="2.5"
            step="0.1"
            value={photo.contrast}
            onChange={(event) => onChange({ contrast: Number(event.target.value) })}
            className="flex-1"
            aria-label="Photo contrast"
          />
          <span className="w-8 tabular-nums text-right">{photo.contrast.toFixed(1)}</span>
        </label>
      )}
    </fieldset>
  );
}

function SetPhoto({ sources, mode, contrast }) {
  // Crisp B&W needs the browser to be allowed to read the picture's pixels; where it isn't (BrickLink's pictures), the
  // greyscale-boost version of the same picture is used instead. Nothing at all beats a broken-image icon on a label.
  const [shown, setShown] = useState(null);
  const key = `${sources.join("|")}|${mode}|${contrast}`;
  useEffect(() => {
    let cancelled = false;
    setShown(null);
    (async () => {
      for (const src of sources) {
        if (mode === "bw") {
          try {
            const url = await thermalPhoto(src, { contrast });
            if (!cancelled) setShown({ src: url, className: "set-photo-bw" });
            return;
          } catch {
            // fall through to the plain picture
          }
        }
        if (await canShow(src)) {
          if (!cancelled) setShown({ src, className: mode === "original" ? "" : "set-photo-gray" });
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // key covers sources, mode and contrast
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!shown) return null;
  return <img src={shown.src} className={shown.className} alt="" />;
}

/** A 150 × 100 mm bag label. The set number is the biggest thing on it and shrinks only as far as it must to fit. */
function SetLabel({ label, photos, border, photo }) {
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
            <SetPhoto sources={photos} mode={photo.mode} contrast={photo.contrast} />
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
  const [photo, setPhoto] = useLabelPhoto();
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
  const photos = set ? [owned?.image_url, info.image, setImageUrl(setId)].filter(Boolean) : [];

  const looking = Boolean(setId) && !infos[setId] && !errors[setId];
  const setEdit = (field, value) => setEdits((all) => ({ ...all, [setId]: { ...all[setId], [field]: value } }));

  const printRoot = createPortal(
    <div className="shipping-label-print-root" aria-hidden="true">
      <style>{`@page { size: 150mm 100mm; margin: 0; } ${nudgeCss(nudge)}`}</style>
      {label && <SetLabel label={label} photos={photos} border={border} photo={photo} />}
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
                    <SetLabel label={label} photos={photos} border={border} photo={photo} />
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
                <PhotoControls photo={photo} onChange={setPhoto} />
              </div>
              <div className="w-full max-w-[560px]">
                <PrintAlignment nudge={nudge} onChange={setNudge} />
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
