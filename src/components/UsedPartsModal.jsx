import { Fragment, useState, useMemo, useRef } from "react";
import { X, Plus, Trash2, Check, ChevronDown, ChevronRight, Download, Upload, ExternalLink, ListPlus, List } from "lucide-react";
import {
  ITEM_TYPES,
  STATUSES,
  CONDITIONS,
  COLORS,
  loadWantedItems,
  WANTED_LOCAL_KEY,
  colorName,
  parseColor,
  createPart,
  normalizeSetId,
  setThumbUrl,
  setCatalogUrl,
  importWantedItems,
  itemImageUrl,
  itemCatalogUrl,
  itemKey,
  buildOrderList,
  setGroupStatus,
  buildWantedListXml,
  wantedEntriesToSend,
  parseWantedListXml,
  buildWantedIndex,
  wantedLookup,
  isOnWantedList,
  wantedToRemove,
  swapMinifigForParts,
  isSetNumber,
} from "../lib/usedParts.js";
import { PartsPicker, inventoryRowKey, itemNote } from "./PartsPicker.jsx";
import { FigToggle, FigPartLine, FigPartsRows } from "./MinifigBreakdown.jsx";
import { inputCls, labelCls, STATUS_STYLE, Thumb, WantedBadge } from "./usedPartsShared.jsx";
import { IntField } from "./NumberFields.jsx";

const typeLabel = (t) => ITEM_TYPES.find((x) => x.value === t)?.label || t;
const conditionLabel = (c) => CONDITIONS.find((x) => x.value === c)?.label || "Any";

function AddPartForm({ onAdd }) {
  const empty = { type: "P", item_no: "", color: "", qty: "1", condition: "", note: "" };
  const [form, setForm] = useState(empty);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const isPart = form.type === "P";
  const colorId = parseColor(form.color);
  const colorInvalid = isPart && form.color.trim() !== "" && colorId === 0;

  const submit = (e) => {
    e.preventDefault();
    if (!form.item_no.trim() || colorInvalid) return;
    onAdd(createPart({ ...form, color_id: isPart ? colorId : 0 }));
    // Keep type/color/condition: the next missing part is often the same kind.
    setForm((f) => ({ ...f, item_no: "", qty: "1", note: "" }));
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-2 md:grid-cols-[110px_1fr_1.2fr_120px_90px_1.2fr_auto] gap-2 items-end">
      <div>
        <label className={labelCls}>Type</label>
        <select className={`${inputCls} w-full`} value={form.type} onChange={set("type")}>
          {ITEM_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>
      <div>
        <label className={labelCls}>{isPart ? "Part #" : "Item #"}</label>
        <input className={`${inputCls} w-full`} value={form.item_no} onChange={set("item_no")} placeholder={isPart ? "3001" : "75092-1"} />
      </div>
      <div>
        <label className={labelCls}>Color (name or ID)</label>
        <input
          className={`${inputCls} w-full ${colorInvalid ? "ring-1 ring-red-500" : ""}`}
          list="bl-colors"
          disabled={!isPart}
          value={isPart ? form.color : ""}
          onChange={set("color")}
          placeholder={isPart ? "Light Bluish Gray" : "n/a"}
        />
      </div>
      <div>
        <label className={labelCls}>Qty</label>
        <IntField min={1} value={parseInt(form.qty, 10) || 1} onChange={(n) => setForm((f) => ({ ...f, qty: String(n) }))} />
      </div>
      <div>
        <label className={labelCls}>Cond.</label>
        <select className={`${inputCls} w-full`} value={form.condition} onChange={set("condition")}>
          {CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div>
        <label className={labelCls}>Note</label>
        <input className={`${inputCls} w-full`} value={form.note} onChange={set("note")} placeholder="sticker sheet…" />
      </div>
      <button
        type="submit"
        disabled={!form.item_no.trim() || colorInvalid}
        className="flex items-center justify-center gap-1 bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white text-xs font-bold px-3 py-2 rounded-lg"
      >
        <Plus size={14} /> Add
      </button>
    </form>
  );
}

function PartRow({ part, wanted, onChange, onDelete, onSwapForParts }) {
  const [open, setOpen] = useState(false);
  const found = part.status === "received";
  return (
    <>
    <tr className={`border-t border-white/5 ${found ? "opacity-60" : ""}`}>
      <td className="py-1.5 pr-2">
        <div className="flex items-center gap-2">
          {part.type === "M" && <FigToggle open={open} onClick={() => setOpen((v) => !v)} />}
          <Thumb src={itemImageUrl(part)} className="w-14 h-14" />
          <a href={itemCatalogUrl(part)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono text-xs">
            {part.item_no}
          </a>
          {found && wanted ? (
            <span className="text-[10px] font-bold rounded-full px-1.5 py-0.5 border whitespace-nowrap bg-amber-500/15 text-amber-300 border-amber-500/30" title="Found, but still on your BrickLink wanted list. Remove it there.">
              Found · still on BL list
            </span>
          ) : (
            <WantedBadge wanted={wanted} />
          )}
        </div>
      </td>
      <td className="py-1.5 pr-2 text-xs text-slate-300">{typeLabel(part.type)}</td>
      <td className="py-1.5 pr-2 text-xs text-slate-300">{part.type === "P" ? colorName(part.color_id) || "—" : "—"}</td>
      <td className="py-1.5 pr-2 text-xs text-slate-400">{conditionLabel(part.condition)}</td>
      <td className="py-1.5 pr-2 w-32">
        <IntField min={1} value={part.qty} onChange={(qty) => onChange({ qty })} />
      </td>
      <td className="py-1.5 pr-2 text-xs text-slate-400">{part.note}</td>
      <td className="py-1.5 pr-2">
        <select
          value={part.status}
          onChange={(e) => onChange({ status: e.target.value })}
          className={`text-xs font-bold rounded-full px-2 py-1 border capitalize ${STATUS_STYLE[part.status]} bg-transparent`}
        >
          {STATUSES.map((s) => <option key={s} value={s} className="bg-lego-card text-white">{s}</option>)}
        </select>
      </td>
      <td className="py-1.5 text-right whitespace-nowrap">
        {!found && (
          <button onClick={() => onChange({ status: "received" })} className="text-slate-500 hover:text-green-400 mr-2" title="Found it: keeps the line, marks it received">
            <Check size={16} />
          </button>
        )}
        <button
          onClick={() => {
            if (!wanted || window.confirm("Remove this line from the dashboard? It stays on your BrickLink wanted list. Use the check mark instead if you found the part.")) onDelete();
          }}
          className="text-slate-500 hover:text-red-400"
          title={wanted ? "Remove from the dashboard only (not from BrickLink)" : "Remove"}
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
    {part.type === "M" && open && <MissingFigParts part={part} onSwap={(parts) => { onSwapForParts(parts); setOpen(false); }} />}
    </>
  );
}

// Under a missing minifigure: pick which of its parts you actually need, then swap the figure line for just those.
function MissingFigParts({ part, onSwap }) {
  const [need, setNeed] = useState({}); // "item|color" → qty
  const key = (p) => `${p.item_no}|${p.color_id}`;
  return (
    <FigPartsRows
      itemNo={part.item_no}
      count={part.qty}
      colSpan={8}
      renderRow={(p, qty) => (
        <tr key={key(p)} className="bg-black/10">
          <td colSpan={3} className="py-1 pl-8 pr-2"><FigPartLine part={p} qty={qty} /></td>
          <td colSpan={2} className="py-1 pr-2 w-32">
            <IntField
              min={0}
              max={qty}
              value={need[key(p)] ?? 0}
              onChange={(n) => setNeed((s) => ({ ...s, [key(p)]: n }))}
              inputClassName={(need[key(p)] ?? 0) > 0 ? "ring-1 ring-green-500 text-green-300" : "text-slate-400"}
              title="How many of this part you need"
            />
          </td>
          <td colSpan={3} className="py-1 pr-2 text-[11px] text-slate-500">of {qty} in the figure</td>
        </tr>
      )}
      footer={(parts) => {
        const picked = parts.filter((p) => (need[key(p)] ?? 0) > 0);
        return (
          <tr className="bg-black/10">
            <td colSpan={8} className="py-2 pl-8 pr-2">
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => setNeed(Object.fromEntries(parts.map((p) => [key(p), p.qty * part.qty])))}
                  className="text-xs text-slate-300 hover:text-white underline"
                >
                  Need all
                </button>
                <button type="button" onClick={() => setNeed({})} className="text-xs text-slate-300 hover:text-white underline">Clear</button>
                <button
                  type="button"
                  disabled={!picked.length}
                  onClick={() =>
                    onSwap(
                      picked.map((p) =>
                        createPart({ type: "P", item_no: p.item_no, color_id: p.color_id, qty: need[key(p)], condition: part.condition, note: `from ${part.item_no}` })
                      )
                    )
                  }
                  title="Removes the minifigure line and keeps only the parts you picked"
                  className="flex items-center gap-1.5 bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-xs font-bold px-3 py-1.5 rounded-lg"
                >
                  <ListPlus size={13} /> Replace minifigure with {picked.length || ""} selected part{picked.length === 1 ? "" : "s"}
                </button>
              </div>
            </td>
          </tr>
        );
      }}
    />
  );
}

function SetPicker({ usedSet, wantedIndex, onAdd, onClose }) {
  const [selected, setSelected] = useState({}); // rowKey -> qty to add
  const [inventory, setInventory] = useState(null);
  const tracked = useMemo(() => new Set(usedSet.parts.map(itemKey)), [usedSet.parts]);
  const selectedItems = (inventory?.items || []).filter((i) => inventoryRowKey(i) in selected);

  const addSelected = () => {
    onAdd(
      selectedItems.map((i) =>
        createPart({ type: i.type, item_no: i.item_no, color_id: i.color_id, qty: selected[inventoryRowKey(i)], note: itemNote(i) })
      )
    );
    setSelected({});
  };

  return (
    <div className="border border-green-500/30 bg-green-500/5 rounded-xl p-3 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-white">Parts list for {usedSet.set_id}{inventory?.name ? ` — ${inventory.name}` : ""}</p>
        <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={16} /></button>
      </div>
      <PartsPicker
        setId={usedSet.set_id}
        wantedIndex={wantedIndex}
        tracked={tracked}
        selected={selected}
        setSelected={setSelected}
        onInventory={setInventory}
      />
      {inventory && (
        <div className="flex justify-end">
          <button
            onClick={addSelected}
            disabled={!selectedItems.length}
            className="flex items-center gap-1.5 bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white text-xs font-bold px-3 py-2 rounded-lg"
          >
            <ListPlus size={14} /> Add {selectedItems.length || ""} selected to missing parts
          </button>
        </div>
      )}
    </div>
  );
}

function SetRow({ usedSet, wantedIndex, expanded, pickerOpen, onTogglePicker, onToggle, onUpdate, onDelete }) {
  const outstanding = usedSet.parts.filter((p) => p.status !== "received").length;
  const patch = (fields) => onUpdate((s) => ({ ...s, ...fields }));
  const patchPart = (partId, fields) =>
    onUpdate((s) => ({ ...s, parts: s.parts.map((p) => (p.id === partId ? { ...p, ...fields } : p)) }));

  return (
    <div className="bg-white/5 border border-white/10 rounded-xl">
      <div className="flex items-center gap-3 p-3 cursor-pointer" onClick={onToggle}>
        {expanded ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
        <Thumb src={setThumbUrl(usedSet.set_id)} className="w-12 h-12" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold text-white truncate">{usedSet.name || `Set ${usedSet.set_id}`}</span>
            {usedSet.set_id && (
              <a
                href={setCatalogUrl(usedSet.set_id)}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-xs text-sky-300 hover:underline font-mono"
              >
                {usedSet.set_id}
              </a>
            )}
            {usedSet.theme && <span className="text-[10px] uppercase tracking-wider text-slate-400 bg-white/5 rounded-full px-2 py-0.5">{usedSet.theme}</span>}
            {usedSet.value > 0 && <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/10 rounded-full px-2 py-0.5">${usedSet.value} complete</span>}
          </div>
          <p className="text-xs text-slate-400 truncate">
            {[usedSet.from_lot, usedSet.instructions ? "Instructions" : "No instructions", usedSet.box ? "Box" : "No box", usedSet.notes]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <span
          className={`text-xs font-bold rounded-full px-2.5 py-1 border ${
            outstanding ? STATUS_STYLE.needed : "bg-white/5 text-slate-500 border-white/10"
          }`}
        >
          {outstanding ? `${outstanding} part${outstanding === 1 ? "" : "s"} to get` : "Complete"}
        </span>
      </div>

      {expanded && (
        <div className="border-t border-white/10 p-3 flex flex-col gap-4">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
            <div>
              <label className={labelCls}>Set #</label>
              <input className={`${inputCls} w-full`} value={usedSet.set_id} onChange={(e) => patch({ set_id: e.target.value })} onBlur={(e) => patch({ set_id: /^\d+$/.test(e.target.value.trim()) ? normalizeSetId(e.target.value) : e.target.value.trim() })} />
            </div>
            <div className="md:col-span-2">
              <label className={labelCls}>Set Name</label>
              <input className={`${inputCls} w-full`} value={usedSet.name} onChange={(e) => patch({ name: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Theme</label>
              <input className={`${inputCls} w-full`} value={usedSet.theme} onChange={(e) => patch({ theme: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>From Lot</label>
              <input className={`${inputCls} w-full`} value={usedSet.from_lot} onChange={(e) => patch({ from_lot: e.target.value })} />
            </div>
            <div className="flex items-center gap-3 pb-1.5 text-xs text-slate-300">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={usedSet.instructions} onChange={(e) => patch({ instructions: e.target.checked })} />Instr.</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={usedSet.box} onChange={(e) => patch({ box: e.target.checked })} />Box</label>
            </div>
            <div className="col-span-2 md:col-span-5">
              <label className={labelCls}>Cost / Comments</label>
              <input className={`${inputCls} w-full`} value={usedSet.notes} onChange={(e) => patch({ notes: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Worth complete ($)</label>
              <input type="number" min="0" step="0.5" className={`${inputCls} w-full`} value={usedSet.value || ""} onChange={(e) => patch({ value: Math.max(0, Number(e.target.value) || 0) })} />
            </div>
          </div>

          {usedSet.parts.length > 0 && (
            <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500">
                  <th className="pb-1">Item</th><th className="pb-1">Type</th><th className="pb-1">Color</th><th className="pb-1">Cond.</th>
                  <th className="pb-1">Qty</th><th className="pb-1">Note</th><th className="pb-1">Status</th><th />
                </tr>
              </thead>
              <tbody>
                {usedSet.parts.map((p) => (
                  <PartRow
                    key={p.id}
                    part={p}
                    wanted={wantedLookup(wantedIndex, p, usedSet.set_id)}
                    onChange={(fields) => patchPart(p.id, fields)}
                    onDelete={() => onUpdate((s) => ({ ...s, parts: s.parts.filter((x) => x.id !== p.id) }))}
                    onSwapForParts={(parts) => onUpdate((s) => ({ ...s, parts: swapMinifigForParts(s.parts, p.id, parts) }))}
                  />
                ))}
              </tbody>
            </table>
            </div>
          )}

          {pickerOpen ? (
            <SetPicker
              usedSet={usedSet}
              wantedIndex={wantedIndex}
              onAdd={(parts) => onUpdate((s) => ({ ...s, parts: [...s.parts, ...parts] }))}
              onClose={onTogglePicker}
            />
          ) : (
            <button
              onClick={onTogglePicker}
              className="self-start flex items-center gap-1.5 bg-green-600 hover:bg-green-500 text-white text-xs font-bold px-3 py-2 rounded-lg"
              title="Load the full parts list for this set and tick what's missing"
            >
              <ListPlus size={14} /> Pick from full parts list
            </button>
          )}

          <AddPartForm onAdd={(part) => onUpdate((s) => ({ ...s, parts: [...s.parts, part] }))} />

          <div className="flex justify-end">
            <button
              onClick={() => {
                if (window.confirm(`Remove ${usedSet.name || usedSet.set_id} and its parts list?`)) onDelete();
              }}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-400"
            >
              <Trash2 size={13} /> Remove set
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// wantedMoreID=0 is the wanted list you keep these in.
const BL_WANTED_URL = "https://www.bricklink.com/v2/wanted/search.page?wantedMoreID=0";
const BL_UPLOAD_URL = "https://www.bricklink.com/v2/wanted/upload.page?wantedMoreID=0";

// The one place to get new missing parts onto your BrickLink wanted list. BrickLink has no wanted-list API, so this
// copies the new parts as BrickLink XML and opens BrickLink's upload page; you paste and upload there, then confirm here
// and the parts are recorded as being on your list.
function WantedSyncPanel({ entries, xml, wantedCount, untracked, toRemove, stats, onRemoved, notice, viewing, onToggleView, onMarkSent, onImport, onClear, onAddAll, onDownload }) {
  const fileRef = useRef(null);
  const [batch, setBatch] = useState(null); // { entries, xml, copied } while a send is under way
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");

  const start = async () => {
    const snapshot = { entries, xml, copied: false };
    window.open(BL_UPLOAD_URL, "_blank", "noopener");
    try {
      await navigator.clipboard.writeText(xml);
      snapshot.copied = true;
    } catch {
      // the steps below offer a file instead
    }
    setBatch(snapshot);
  };

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      onImport(parseWantedListXml(await file.text()));
      setError("");
    } catch (err) {
      setError(err.message || "Could not read that file.");
    }
  };

  const plural = (n) => `${n} part${n === 1 ? "" : "s"}`;
  const step = "flex items-start gap-2 text-xs text-slate-200";
  const num = "shrink-0 w-5 h-5 rounded-full bg-lego-blue/80 text-white text-[11px] font-black flex items-center justify-center";

  let main;
  if (batch) {
    main = (
      <div className="flex flex-col gap-2">
        <p className="text-sm font-bold text-white">Adding {plural(batch.entries.length)} to your BrickLink wanted list</p>
        <div className={step}>
          <span className={num}>1</span>
          <span>
            {batch.copied ? "The list is copied." : "Couldn't copy automatically."}{" "}
            {!batch.copied && (
              <button onClick={() => onDownload(batch.xml)} className="underline font-bold">Save it as a file instead</button>
            )}
          </span>
        </div>
        <div className={step}>
          <span className={num}>2</span>
          <span>
            On the BrickLink page that just opened, click in the big XML box, press <b>Ctrl+V</b> (paste), then click <b>Upload</b>.{" "}
            <a href={BL_UPLOAD_URL} target="_blank" rel="noreferrer" className="underline font-bold">Open it again</a>
          </span>
        </div>
        <div className={step}>
          <span className={num}>3</span>
          <span>
            When BrickLink says they were added, check them on{" "}
            <a href={BL_WANTED_URL} target="_blank" rel="noreferrer" className="underline font-bold">your wanted list</a>, then click Done here.
          </span>
        </div>
        <div className="flex gap-2 mt-1">
          <button
            onClick={() => {
              onMarkSent(batch.entries);
              setBatch(null);
            }}
            className="bg-green-600 hover:bg-green-500 text-white text-xs font-bold px-4 py-2 rounded-lg"
          >
            Done, they're on BrickLink
          </button>
          <button onClick={() => setBatch(null)} className="text-xs text-slate-400 hover:text-white px-3 py-2">Cancel</button>
        </div>
      </div>
    );
  } else if (entries.length > 0) {
    main = (
      <div className="flex items-center gap-3 flex-wrap">
        <div className="mr-auto">
          <p className="text-sm font-bold text-white">{plural(entries.length)} not on your BrickLink wanted list yet</p>
          {wantedCount === 0 && (
            <p className="text-xs text-amber-300 mt-0.5">
              This browser doesn't know what's on your BrickLink list yet, so this would send every missing part. To avoid
              duplicates, first open More and choose "Update from BrickLink".
            </p>
          )}
        </div>
        <button onClick={start} className="flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 text-white text-sm font-bold px-4 py-2.5 rounded-xl">
          <Upload size={15} /> Add to BrickLink wanted list
        </button>
      </div>
    );
  } else {
    main = (
      <p className="text-sm font-bold text-green-300">
        ✓ {wantedCount ? "Everything you're missing is on your BrickLink wanted list." : "Nothing to add to your BrickLink wanted list."}
      </p>
    );
  }

  const small = "flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg";
  return (
    <div className="bg-white/5 border border-white/10 rounded-xl px-4 py-3 flex flex-col gap-2">
      {wantedCount > 0 && (
        <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold">
          <span className="rounded-full px-2.5 py-1 border bg-green-500/15 text-green-300 border-green-500/30">{stats.inSync} on BrickLink</span>
          <span className={`rounded-full px-2.5 py-1 border ${stats.notYet ? "bg-blue-500/15 text-blue-300 border-blue-500/30" : "bg-white/5 text-slate-500 border-white/10"}`}>{stats.notYet} not on BrickLink yet</span>
          <span className={`rounded-full px-2.5 py-1 border ${toRemove.length ? "bg-amber-500/15 text-amber-300 border-amber-500/30" : "bg-white/5 text-slate-500 border-white/10"}`}>{toRemove.length} found, remove from BrickLink</span>
        </div>
      )}
      {main}
      {toRemove.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 flex flex-col gap-2">
          <p className="text-sm font-bold text-amber-200">You found these, but they're still on your BrickLink wanted list</p>
          <div className="flex flex-col gap-1">
            {toRemove.map((w, n) => (
              <div key={`${w.type}|${w.item_no}|${w.color_id}|${n}`} className="flex items-center gap-3">
                <Thumb src={itemImageUrl(w)} className="w-14 h-14" />
                <a href={itemCatalogUrl(w)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono text-xs">{w.item_no}</a>
                <span className="text-xs text-slate-300">{w.type === "P" ? colorName(w.color_id) : "Minifig"} · ×{w.minqty} · for {w.remarks || "no remark"}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">BrickLink has no way for this app to delete them. Open your wanted list, tick these, and delete.</p>
          <div className="flex gap-2 flex-wrap">
            <a href={BL_WANTED_URL} target="_blank" rel="noreferrer" className="bg-lego-blue hover:bg-blue-600 text-white text-xs font-bold px-3 py-2 rounded-lg inline-flex items-center gap-1.5">
              <ExternalLink size={13} /> Open my BrickLink wanted list
            </a>
            <button onClick={() => onRemoved(toRemove)} className="bg-green-600 hover:bg-green-500 text-white text-xs font-bold px-3 py-2 rounded-lg">
              Done, I removed them on BrickLink
            </button>
          </div>
        </div>
      )}
      {(notice || error) && (
        <p className="text-xs">
          {notice && <span className="text-green-300">{notice} </span>}
          {error && <span className="text-red-300">{error}</span>}
        </p>
      )}
      <div>
        <button onClick={() => setMore((m) => !m)} className="text-[11px] text-slate-400 hover:text-white underline">
          {more ? "Hide" : "More"}
        </button>
      </div>
      {more && (
        <div className="flex items-center gap-2 flex-wrap">
          <input ref={fileRef} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={pick} />
          <button
            onClick={() => fileRef.current?.click()}
            title="On BrickLink choose Wanted → Download → XML, then pick that file here. Use it after you change your wanted list on BrickLink."
            className={small}
          >
            <Upload size={13} /> Update from BrickLink
          </button>
          {untracked > 0 && (
            <button
              onClick={onAddAll}
              title="Track the parts on your BrickLink list that you haven't added here (grouped by the set number in each remark)"
              className="flex items-center gap-1.5 bg-green-600 hover:bg-green-500 text-white text-xs font-bold px-3 py-2 rounded-lg"
            >
              <ListPlus size={13} /> Add {untracked} from BrickLink list to missing parts
            </button>
          )}
          {wantedCount > 0 && (
            <button onClick={onToggleView} className={small}>
              <List size={13} /> {viewing ? "Back to missing parts" : `View BrickLink list (${wantedCount})`}
            </button>
          )}
          {entries.length > 0 && (
            <button onClick={() => onDownload(xml)} className={small}>
              <Download size={13} /> Download XML
            </button>
          )}
          {wantedCount > 0 && (
            <button onClick={onClear} className="text-xs text-slate-400 hover:text-red-400">Forget BrickLink list</button>
          )}
          <a href={BL_WANTED_URL} target="_blank" rel="noreferrer" className={small}>
            <ExternalLink size={13} /> Open my BrickLink wanted list
          </a>
        </div>
      )}
    </div>
  );
}

// Read-only view of the uploaded BrickLink wanted list. REMARKS usually holds the set number each part is for.
function WantedListTable({ items }) {
  const sorted = useMemo(
    () => [...items].sort((a, b) => a.type.localeCompare(b.type) || a.item_no.localeCompare(b.item_no, undefined, { numeric: true }) || a.color_id - b.color_id),
    [items]
  );
  return (
    <div className="overflow-y-auto overflow-x-auto flex-1">
      <table className="w-full text-sm min-w-[560px]">
        <thead className="sticky top-0 bg-lego-card">
          <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/10">
            <th className="pb-2">Item</th><th className="pb-2">Type</th><th className="pb-2">Color</th>
            <th className="pb-2 text-right pr-3">Qty wanted</th><th className="pb-2">Remarks (set)</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((i, n) => (
            <tr key={`${i.type}|${i.item_no}|${i.color_id}|${n}`} className="border-t border-white/5">
              <td className="py-1.5 pr-2">
                <div className="flex items-center gap-2">
                  <Thumb src={itemImageUrl(i)} className="w-14 h-14" />
                  <a href={itemCatalogUrl(i)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono text-xs inline-flex items-center gap-1">
                    {i.item_no} <ExternalLink size={10} />
                  </a>
                </div>
              </td>
              <td className="py-1.5 pr-2 text-xs text-slate-300">{typeLabel(i.type)}</td>
              <td className="py-1.5 pr-2 text-xs text-slate-300">{i.type === "P" ? colorName(i.color_id) || "—" : "—"}</td>
              <td className="py-1.5 pr-3 text-right font-bold text-white">{i.minqty}</td>
              <td className="py-1.5 text-xs text-slate-400">{i.remarks || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrderList({ sets, update, wantedItems, wantedIndex, onImportWanted, onClearWanted }) {
  const [viewWanted, setViewWanted] = useState(false);
  const [notice, setNotice] = useState("");
  const [openFigs, setOpenFigs] = useState(() => new Set()); // order-list keys of minifigures shown part by part
  const toggleFig = (key) =>
    setOpenFigs((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const groups = useMemo(() => buildOrderList(sets), [sets]);
  const toOrder = groups.filter((g) => !g.ordered);
  const entries = useMemo(() => wantedEntriesToSend(groups, wantedIndex), [groups, wantedIndex]);
  const xml = useMemo(() => buildWantedListXml(groups, wantedIndex), [groups, wantedIndex]);
  const untracked = useMemo(() => importWantedItems(sets, wantedItems).added, [sets, wantedItems]);
  const toRemove = useMemo(() => wantedToRemove(sets, wantedItems), [sets, wantedItems]);
  const stats = useMemo(() => {
    const inSync = groups.filter((g) => isOnWantedList(wantedIndex, g)).length;
    return { inSync, notYet: groups.length - inSync };
  }, [groups, wantedIndex]);
  const [onlyNew, setOnlyNew] = useState(false);
  const [hideOrdered, setHideOrdered] = useState(false);
  const shown = groups.filter(
    (g) => !(onlyNew && (g.ordered || isOnWantedList(wantedIndex, g))) && !(hideOrdered && g.ordered)
  );

  const addAllWanted = () => {
    const result = importWantedItems(sets, wantedItems);
    update((current) => importWantedItems(current, wantedItems).sets);
    setNotice(`Added ${result.added} part${result.added === 1 ? "" : "s"}${result.created ? ` (${result.created} new set${result.created === 1 ? "" : "s"} created)` : ""}.`);
    setViewWanted(false);
  };

  const downloadXml = (text) => {
    const url = URL.createObjectURL(new Blob([text], { type: "application/xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "bricklink-wanted-list.xml";
    a.click();
    URL.revokeObjectURL(url);
  };

  // Once the parts are on BrickLink, remember that here so they stop showing as new.
  const markSent = (sent) => {
    onImportWanted([...wantedItems, ...sent.map(({ type, item_no, color_id, minqty, remarks }) => ({ type, item_no, color_id, minqty, remarks }))]);
    setNotice(`${sent.length} part${sent.length === 1 ? "" : "s"} recorded as on your BrickLink wanted list.`);
  };

  const viewing = viewWanted && wantedItems.length > 0;
  const bar = (
    <WantedSyncPanel
      entries={entries}
      xml={xml}
      wantedCount={wantedItems.length}
      untracked={untracked}
      toRemove={toRemove}
      stats={stats}
      onRemoved={(gone) => {
        const drop = new Set(gone);
        onImportWanted(wantedItems.filter((w) => !drop.has(w)));
        setNotice(`${gone.length} part${gone.length === 1 ? "" : "s"} taken off the BrickLink list here.`);
      }}
      notice={notice}
      viewing={viewing}
      onToggleView={() => setViewWanted((v) => !v)}
      onMarkSent={markSent}
      onAddAll={addAllWanted}
      onDownload={downloadXml}
      onImport={(items) => {
        setNotice("");
        onImportWanted(items);
      }}
      onClear={onClearWanted}
    />
  );

  if (viewing) {
    return (
      <div className="flex flex-col gap-3 min-h-0 flex-1">
        {bar}
        <WantedListTable items={wantedItems} />
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="flex flex-col gap-3 flex-1">
        {bar}
        <div className="flex-1 flex items-center justify-center py-16 text-slate-500 text-center">
          <div>
            <div className="text-5xl mb-3">🧩</div>
            <p className="font-semibold">No missing parts.</p>
            <p className="text-xs mt-1">Add missing parts to a used set and they'll be combined here.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 min-h-0 flex-1">
      {bar}
      <div className="flex items-center gap-4 flex-wrap text-xs text-slate-300">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Only new (not on BrickLink yet)
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={hideOrdered} onChange={(e) => setHideOrdered(e.target.checked)} /> Hide ordered
        </label>
        <span className="text-slate-500">{shown.length === groups.length ? `${groups.length} lines` : `${shown.length} of ${groups.length} lines`}</span>
        <button
          onClick={() => update((all) => setGroupStatus(all, toOrder, "ordered"))}
          disabled={!toOrder.length}
          title="Mark every line on this list as ordered"
          className="ml-auto bg-lego-card hover:bg-white/10 border border-white/10 disabled:opacity-40 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg"
        >
          Mark all ordered
        </button>
      </div>

      <div className="overflow-y-auto overflow-x-auto flex-1">
        <table className="w-full text-sm min-w-[640px]">
          <thead className="sticky top-0 bg-lego-card">
            <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/10">
              <th className="pb-2">Item</th><th className="pb-2">Type</th><th className="pb-2">Color</th><th className="pb-2">Cond.</th>
              <th className="pb-2 text-right pr-3">Qty</th><th className="pb-2">For</th><th className="pb-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((g) => (
              <Fragment key={g.key}>
              <tr className={`border-t border-white/5 ${g.ordered ? "opacity-50" : ""}`}>
                <td className="py-1.5 pr-2">
                  <div className="flex items-center gap-2">
                    {g.type === "M" && <FigToggle open={openFigs.has(g.key)} onClick={() => toggleFig(g.key)} />}
                    <Thumb src={itemImageUrl(g)} className="w-14 h-14" />
                    <a href={itemCatalogUrl(g)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono text-xs inline-flex items-center gap-1">
                      {g.item_no} <ExternalLink size={10} />
                    </a>
                    {isOnWantedList(wantedIndex, g) && <WantedBadge wanted={{ forSet: true, forSetQty: wantedLookup(wantedIndex, g)?.qty }} />}
                  </div>
                </td>
                <td className="py-1.5 pr-2 text-xs text-slate-300">{typeLabel(g.type)}</td>
                <td className="py-1.5 pr-2 text-xs text-slate-300">{g.type === "P" ? colorName(g.color_id) || "—" : "—"}</td>
                <td className="py-1.5 pr-2 text-xs text-slate-400">{conditionLabel(g.condition)}</td>
                <td className="py-1.5 pr-3 text-right font-bold text-white">{g.qty}</td>
                <td className="py-1.5 pr-2 text-xs text-slate-400">
                  {g.sources.map((s) => `${s.set_id || "no remark"}${s.name ? ` (${s.name})` : ""}${g.sources.length > 1 ? ` ×${s.qty}` : ""}`).join(", ")}
                  {g.notes.length > 0 && <span className="text-slate-500"> — {g.notes.join("; ")}</span>}
                </td>
                <td className="py-1.5 pr-2">
                  <select
                    value={g.ordered ? "ordered" : "needed"}
                    onChange={(e) => update((all) => setGroupStatus(all, [g], e.target.value))}
                    title="Choosing received removes the line from this list"
                    className={`text-xs font-bold rounded-full px-2 py-1 border capitalize ${STATUS_STYLE[g.ordered ? "ordered" : "needed"]} bg-transparent`}
                  >
                    {STATUSES.map((s) => <option key={s} value={s} className="bg-lego-card text-white">{s}</option>)}
                  </select>
                </td>
              </tr>
              {g.type === "M" && openFigs.has(g.key) && <FigPartsRows itemNo={g.item_no} count={g.qty} colSpan={7} />}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function UsedPartsModal({ sets, update, status, onClose }) {
  const [tab, setTab] = useState("sets");
  const [expandedId, setExpandedId] = useState(null);
  const [pickerId, setPickerId] = useState(null);
  const [query, setQuery] = useState("");
  const [wantedItems, setWantedItems] = useState(loadWantedItems);
  const wantedIndex = useMemo(() => buildWantedIndex(wantedItems), [wantedItems]);

  const saveWanted = (items) => {
    setWantedItems(items);
    if (items.length) localStorage.setItem(WANTED_LOCAL_KEY, JSON.stringify(items));
    else localStorage.removeItem(WANTED_LOCAL_KEY);
  };

  const orderCount = useMemo(() => buildOrderList(sets).filter((g) => !g.ordered).length, [sets]);
  const [kind, setKind] = useState("all"); // all | sets | figs
  const isFig = (s) => !!s.set_id && !isSetNumber(s.set_id);
  const figCount = useMemo(() => sets.filter(isFig).length, [sets]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sets.filter(
      (s) =>
        (kind === "all" || (kind === "figs") === isFig(s)) &&
        (!q || [s.set_id, s.name, s.theme, s.from_lot, s.notes].some((v) => v.toLowerCase().includes(q)))
    );
  }, [sets, query, kind]);

  const statusColor = { saved: "text-green-400", saving: "text-slate-400", error: "text-red-400", local: "text-amber-300", idle: "text-slate-500" }[status.kind];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-5xl h-[88vh] flex flex-col gap-4 p-4 sm:p-6">
        <datalist id="bl-colors">
          {COLORS.map((c) => <option key={c.id} value={c.name} />)}
        </datalist>

        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-black text-white">Used Sets — Parts Needed</h2>
            <p className={`text-xs ${statusColor}`}>{status.msg || "Track what's missing from used sets and order it from BrickLink."}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: "sets", label: `Used Sets (${sets.length})` },
            { id: "order", label: `Missing Parts (${orderCount})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`text-xs font-bold px-3 py-2 rounded-xl border transition-colors ${
                tab === t.id ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-lego-accent/30 border-white/10 text-slate-400 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
          {tab === "sets" && figCount > 0 &&
            [
              { id: "all", label: "All" },
              { id: "sets", label: `Sets (${sets.length - figCount})` },
              { id: "figs", label: `Minifigs (${figCount})` },
            ].map((k) => (
              <button
                key={k.id}
                onClick={() => setKind(k.id)}
                className={`text-xs font-bold px-2.5 py-1.5 rounded-full border transition-colors ${
                  kind === k.id ? "bg-white/15 border-white/30 text-white" : "border-white/10 text-slate-400 hover:text-white"
                }`}
              >
                {k.label}
              </button>
            ))}
          {tab === "sets" && (
            <input className={`${inputCls} ml-auto w-full sm:w-56`} placeholder="Search sets…" value={query} onChange={(e) => setQuery(e.target.value)} />
          )}
        </div>

        {tab === "sets" ? (
          <div className="flex flex-col gap-3 overflow-y-auto flex-1">
            {visible.length === 0 && (
              <p className="text-center text-slate-500 text-sm py-12">{sets.length ? "No sets match." : "No used sets yet. Use Add Set with condition Used to start tracking missing parts."}</p>
            )}
            {visible.map((s) => (
              <SetRow
                key={s.id}
                usedSet={s}
                wantedIndex={wantedIndex}
                expanded={expandedId === s.id}
                pickerOpen={pickerId === s.id}
                onTogglePicker={() => setPickerId(pickerId === s.id ? null : s.id)}
                onToggle={() => setExpandedId(expandedId === s.id ? null : s.id)}
                onUpdate={(fn) => update((all) => all.map((x) => (x.id === s.id ? fn(x) : x)))}
                onDelete={() => update((all) => all.filter((x) => x.id !== s.id))}
              />
            ))}
          </div>
        ) : (
          <OrderList
            sets={sets}
            update={update}
            wantedItems={wantedItems}
            wantedIndex={wantedIndex}
            onImportWanted={saveWanted}
            onClearWanted={() => saveWanted([])}
          />
        )}
      </div>
    </div>
  );
}
