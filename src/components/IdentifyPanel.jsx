import { useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, Plus, Trash2, X, Check, AlertTriangle } from "lucide-react";
import { COLORS, itemImageUrl } from "../lib/usedParts.js";
import { REBRICKABLE_KEY_STORAGE } from "../lib/rebrickable.js";
import { GEMINI_KEY_STORAGE, prepareImage, askGemini, verifyParts } from "../lib/identify.js";
import { createLot } from "../lib/looseParts.js";
import { inputCls, labelCls, Thumb } from "./usedPartsShared.jsx";

const MAX_PHOTOS = 4;

function KeyForm({ label, help, href, storageKey, onSaved }) {
  const [value, setValue] = useState("");
  const save = () => {
    const key = value.trim();
    if (!key) return;
    localStorage.setItem(storageKey, key);
    onSaved(key);
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-slate-300">
        {help}{" "}
        <a href={href} target="_blank" rel="noreferrer" className="text-sky-300 underline">{href.replace("https://", "")}</a>. It's saved only in this browser.
      </p>
      <div className="flex gap-2">
        <input
          className={`${inputCls} flex-1`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), save())}
          placeholder={label}
        />
        <button type="button" onClick={save} disabled={!value.trim()} className="bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white text-xs font-bold px-3 py-2 rounded-lg">
          Save
        </button>
      </div>
    </div>
  );
}

function ResultRow({ row, onChange, onRemove }) {
  const patch = (fields) => onChange({ ...row, ...fields });
  const pickAlternative = (itemNo) => {
    const alt = row.alternatives.find((a) => a.item_no === itemNo);
    if (!alt) return;
    patch({
      item_no: alt.item_no,
      name: alt.name,
      img: alt.img,
      verified: true,
      alternatives: [{ item_no: row.item_no, name: row.name, img: row.img }, ...row.alternatives.filter((a) => a.item_no !== itemNo)].filter((a) => a.item_no),
    });
  };
  const lowConfidence = !row.verified && row.confidence < 0.5;

  return (
    <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <Thumb src={row.item_no ? itemImageUrl(row) : ""} fallback={row.img} className="w-14 h-14" />
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm text-white font-semibold truncate">{row.name || "Unnamed piece"}</p>
            {row.verified ? (
              <span className="text-[10px] font-bold rounded-full px-1.5 py-0.5 border bg-green-500/15 text-green-300 border-green-500/30 flex items-center gap-1"><Check size={10} /> in catalog</span>
            ) : (
              <span className="text-[10px] font-bold rounded-full px-1.5 py-0.5 border bg-amber-500/15 text-amber-300 border-amber-500/30 flex items-center gap-1" title="Gemini's part number wasn't found. Compare the picture with your piece.">
                <AlertTriangle size={10} /> check match{lowConfidence ? " (unsure)" : ""}
              </span>
            )}
          </div>
          <div className="flex items-end gap-2 flex-wrap">
            <div>
              <label className={labelCls}>Part #</label>
              <input className={`${inputCls} w-28 font-mono`} value={row.item_no} onChange={(e) => patch({ item_no: e.target.value, verified: false })} />
            </div>
            {row.type === "P" && (
              <div>
                <label className={labelCls}>Color</label>
                <select
                  className={`${inputCls} w-44 ${row.color_id ? "" : "ring-1 ring-amber-500"}`}
                  value={row.color_id}
                  onChange={(e) => patch({ color_id: Number(e.target.value) })}
                >
                  <option value={0}>{row.colorGuess ? `Pick a color (saw "${row.colorGuess}")` : "Pick a color"}</option>
                  {COLORS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className={labelCls}>Qty</label>
              <input
                className={`${inputCls} w-16`}
                type="number"
                min="1"
                value={row.qty}
                onChange={(e) => patch({ qty: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              />
            </div>
            <div>
              <label className={labelCls}>Condition</label>
              <div className="flex gap-1">
                {[["U", "Used"], ["N", "New"]].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => patch({ condition: value })}
                    className={`text-xs font-bold px-2.5 py-1.5 rounded-lg border transition-colors ${
                      row.condition === value ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-400 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {row.alternatives.length > 0 && (
            <select className={`${inputCls} text-xs max-w-md`} value="" onChange={(e) => pickAlternative(e.target.value)}>
              <option value="">Not it? Other catalog matches…</option>
              {row.alternatives.map((a) => <option key={a.item_no} value={a.item_no}>{a.item_no} — {a.name}</option>)}
            </select>
          )}
        </div>
        <button type="button" onClick={onRemove} className="text-slate-500 hover:text-red-400 shrink-0" title="Remove this row">
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
}

// Photos → proposed parts → review → add to stock.
export function IdentifyPanel({ onAdd }) {
  const [geminiKey, setGeminiKey] = useState(() => localStorage.getItem(GEMINI_KEY_STORAGE) || "");
  const [rbKey, setRbKey] = useState(() => localStorage.getItem(REBRICKABLE_KEY_STORAGE) || "");
  const [photos, setPhotos] = useState([]); // { name, base64, preview }
  const [phase, setPhase] = useState({ kind: "idle", msg: "" });
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  // Phones and tablets get a "Take photo" button that opens the camera directly; desktops just choose a file.
  const [canUseCamera] = useState(() => !!window.matchMedia?.("(pointer: coarse)").matches);
  const busy = phase.kind === "working";
  const missingColor = rows.filter((r) => r.type === "P" && !r.color_id).length;
  const ready = rows.filter((r) => r.item_no.trim() && (r.type === "M" || r.color_id));

  const addFiles = async (fileList) => {
    setError("");
    const files = [...fileList].slice(0, MAX_PHOTOS - photos.length);
    try {
      const prepared = await Promise.all(files.map(async (f) => ({ name: f.name, ...(await prepareImage(f)) })));
      setPhotos((p) => [...p, ...prepared].slice(0, MAX_PHOTOS));
    } catch {
      setError("Couldn't read that image. Try a JPG or PNG photo.");
    }
  };

  const identify = async () => {
    setError("");
    setRows([]);
    try {
      setPhase({ kind: "working", msg: "Looking at your photos…" });
      const guesses = await askGemini(photos.map((p) => p.base64), geminiKey);
      if (!guesses.length) throw new Error("No LEGO pieces were found. Try a closer, brighter photo with the pieces spread out.");
      const verified = await verifyParts(guesses, rbKey, (i, n) => setPhase({ kind: "working", msg: `Checking part ${i} of ${n} against the catalog…` }));
      setRows(verified);
      setPhase({ kind: "idle", msg: "" });
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        localStorage.removeItem(REBRICKABLE_KEY_STORAGE);
        setRbKey("");
      } else if (/Gemini rejected/.test(e.message)) {
        localStorage.removeItem(GEMINI_KEY_STORAGE);
        setGeminiKey("");
      }
      setError(e.message || "Something went wrong.");
      setPhase({ kind: "idle", msg: "" });
    }
  };

  const addToStock = () => {
    onAdd(ready.map((r) => createLot({ type: r.type, item_no: r.item_no, color_id: r.color_id, name: r.name, qty: r.qty, condition: r.condition })));
    setRows([]);
    setPhotos([]);
  };

  if (!geminiKey) {
    return <KeyForm label="Gemini API key" help="Photo identification uses Google Gemini. Get a free key at" href="https://aistudio.google.com/apikey" storageKey={GEMINI_KEY_STORAGE} onSaved={setGeminiKey} />;
  }
  if (!rbKey) {
    return <KeyForm label="Rebrickable API key" help="Matches are checked against Rebrickable's parts catalog. Get your free key at" href="https://rebrickable.com/api/" storageKey={REBRICKABLE_KEY_STORAGE} onSaved={setRbKey} />;
  }

  return (
    <div className="flex flex-col gap-4 overflow-y-auto flex-1 min-h-0">
      <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex flex-col gap-3">
        <p className="text-xs text-slate-300">
          Spread the pieces out on a plain surface in good light, with nothing overlapping, and take one or two clear photos (up to {MAX_PHOTOS}).
        </p>
        <div className="flex gap-2 flex-wrap items-center">
          {photos.map((p, i) => (
            <div key={i} className="relative">
              <img src={p.preview} alt={p.name} className="w-24 h-24 object-cover rounded-lg border border-white/10" />
              <button type="button" onClick={() => setPhotos((all) => all.filter((_, n) => n !== i))} disabled={busy} className="absolute -top-1.5 -right-1.5 bg-black/80 hover:bg-red-600 rounded-full p-0.5 text-white">
                <X size={12} />
              </button>
            </div>
          ))}
          {photos.length < MAX_PHOTOS && canUseCamera && (
            <button
              type="button"
              onClick={() => cameraRef.current?.click()}
              disabled={busy}
              className="w-24 h-24 flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-lego-blue/60 bg-lego-blue/10 text-sky-300 hover:text-white hover:border-lego-blue text-xs font-bold"
            >
              <Camera size={22} /> Take photo
            </button>
          )}
          {photos.length < MAX_PHOTOS && (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="w-24 h-24 flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/20 text-slate-400 hover:text-white hover:border-white/40 text-xs"
            >
              <ImagePlus size={20} /> {photos.length ? "Add photo" : "Choose photo"}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
          {/* capture="environment" opens the rear camera on phones; one shot at a time */}
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={identify}
            disabled={!photos.length || busy}
            className="flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-bold px-4 py-2 rounded-xl"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />} Identify parts
          </button>
          {busy && <p className="text-xs text-slate-400">{phase.msg}</p>}
        </div>
        {error && <p className="text-xs text-red-300" role="alert">{error}</p>}
      </div>

      {rows.length > 0 && (
        <>
          <p className="text-xs text-slate-400">
            Found {rows.length} kind{rows.length === 1 ? "" : "s"} of piece. Compare each picture with your piece, fix anything that's off, and set New or Used.
            {missingColor > 0 && <span className="text-amber-300"> {missingColor} still need a color.</span>}
          </p>
          <div className="flex flex-col gap-2">
            {rows.map((r) => (
              <ResultRow key={r.key} row={r} onChange={(next) => setRows((all) => all.map((x) => (x.key === r.key ? next : x)))} onRemove={() => setRows((all) => all.filter((x) => x.key !== r.key))} />
            ))}
            <button
              type="button"
              onClick={() => setRows((all) => [...all, { key: `m${Date.now()}`, type: "P", item_no: "", name: "", img: "", color_id: 0, colorGuess: "", qty: 1, condition: "U", verified: false, confidence: 1, alternatives: [] }])}
              className="self-start flex items-center gap-1.5 text-xs text-slate-300 hover:text-white"
            >
              <Plus size={13} /> Add a row by hand
            </button>
          </div>
          <div className="sticky bottom-0 bg-lego-card/95 backdrop-blur py-3 flex items-center justify-between gap-3 border-t border-white/10">
            <p className="text-xs text-slate-400">{ready.length} of {rows.length} ready · {ready.reduce((n, r) => n + r.qty, 0)} pieces</p>
            <button
              type="button"
              onClick={addToStock}
              disabled={!ready.length}
              className="flex items-center gap-1.5 bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-sm font-bold px-4 py-2 rounded-xl"
            >
              <Plus size={15} /> Add {ready.length || ""} to loose parts
            </button>
          </div>
        </>
      )}
    </div>
  );
}
