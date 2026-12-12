import { Fragment, useState, useMemo, useRef } from "react";
import { X, Plus, Trash2, ChevronDown, ChevronRight, Download, Upload, ExternalLink, ListPlus, List } from "lucide-react";
import {
  ITEM_TYPES,
  STATUSES,
  CONDITIONS,
  COLORS,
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
  parseWantedListXml,
  buildWantedIndex,
  wantedLookup,
  isOnWantedList,
  swapMinifigForParts,
} from "../lib/usedParts.js";
import { PartsPicker, inventoryRowKey, itemNote } from "./PartsPicker.jsx";
import { FigToggle, FigPartLine, FigPartsRows } from "./MinifigBreakdown.jsx";
import { AddUsedSetModal } from "./AddUsedSetModal.jsx";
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
  return (
    <>
    <tr className="border-t border-white/5">
      <td className="py-1.5 pr-2">
        <div className="flex items-center gap-2">
          {part.type === "M" && <FigToggle open={open} onClick={() => setOpen((v) => !v)} />}
          <Thumb src={itemImageUrl(part)} className="w-8 h-8" />
          <a href={itemCatalogUrl(part)} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline font-mono text-xs">
            {part.item_no}
          </a>
          <WantedBadge wanted={wanted} />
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
      <td className="py-1.5 text-right">
        <button onClick={onDelete} className="text-slate-500 hover:text-red-400" title="Remove">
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
            <div className="col-span-2 md:col-span-6">
              <label className={labelCls}>Cost / Comments</label>
              <input className={`${inputCls} w-full`} value={usedSet.notes} onChange={(e) => patch({ notes: e.target.value })} />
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

function WantedListBar({ wantedItems, viewing, onToggleView, untracked, notice, onAddAll, onImport, onClear }) {
  const fileRef = useRef(null);
  const [error, setError] = useState("");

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

  return (
    <div className="flex items-center gap-2 flex-wrap bg-white/5 border border-white/10 rounded-xl px-3 py-2">
      <p className="text-xs text-slate-300 mr-auto">
        {wantedItems.length
          ? `BrickLink wanted list loaded: ${wantedItems.length} items. Parts already on it are flagged and left out of the download.`
          : "Upload your BrickLink wanted list (Wanted → Download → XML) to flag parts you already have on it."}
        {notice && <span className="text-green-300"> {notice}</span>}
        {error && <span className="text-red-300"> {error}</span>}
      </p>
      <input ref={fileRef} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={pick} />
      {untracked > 0 && (
        <button
          onClick={onAddAll}
          title="Track these as missing parts (grouped by the set number in each remark) so you can mark them ordered or received"
          className="flex items-center gap-1.5 bg-green-600 hover:bg-green-500 text-white text-xs font-bold px-3 py-2 rounded-lg"
        >
          <ListPlus size={13} /> Add {untracked} to missing parts
        </button>
      )}
      {wantedItems.length > 0 && (
        <button
          onClick={onToggleView}
          className="flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg"
        >
          <List size={13} /> {viewing ? "Back to missing parts" : "View wanted list"}
        </button>
      )}
      <button
        onClick={() => fileRef.current?.click()}
        className="flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg"
      >
        <Upload size={13} /> {wantedItems.length ? "Replace wanted list" : "Upload wanted list"}
      </button>
      {wantedItems.length > 0 && (
        <button onClick={onClear} className="text-xs text-slate-400 hover:text-red-400">Clear</button>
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
                  <Thumb src={itemImageUrl(i)} className="w-8 h-8" />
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
  const onList = toOrder.filter((g) => isOnWantedList(wantedIndex, g));
  const toExport = toOrder.length - onList.length;
  const xml = useMemo(() => buildWantedListXml(groups, wantedIndex), [groups, wantedIndex]);
  const untracked = useMemo(() => importWantedItems(sets, wantedItems).added, [sets, wantedItems]);

  const addAllWanted = () => {
    const result = importWantedItems(sets, wantedItems);
    update((current) => importWantedItems(current, wantedItems).sets);
    setNotice(`Added ${result.added} part${result.added === 1 ? "" : "s"}${result.created ? ` (${result.created} new set${result.created === 1 ? "" : "s"} created)` : ""}.`);
    setViewWanted(false);
  };

  const downloadXml = () => {
    const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "bricklink-wanted-list.xml";
    a.click();
    URL.revokeObjectURL(url);
  };

  const viewing = viewWanted && wantedItems.length > 0;
  const bar = (
    <WantedListBar
      wantedItems={wantedItems}
      viewing={viewing}
      onToggleView={() => setViewWanted((v) => !v)}
      untracked={untracked}
      notice={notice}
      onAddAll={addAllWanted}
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
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-xs text-slate-400 mr-auto">
          {toExport} line{toExport === 1 ? "" : "s"} to add to your wanted list
          {onList.length > 0 && ` (${onList.length} already on it)`}. On BrickLink: Wanted → Upload.
        </p>
        <button onClick={downloadXml} disabled={!toExport} className="flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white text-xs font-bold px-3 py-2 rounded-lg">
          <Download size={13} /> Download XML
        </button>
        <button
          onClick={() => update((all) => setGroupStatus(all, toOrder, "ordered"))}
          disabled={!toOrder.length}
          className="bg-lego-card hover:bg-white/10 border border-white/10 disabled:opacity-40 text-slate-300 text-xs font-bold px-3 py-2 rounded-lg"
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
            {groups.map((g) => (
              <Fragment key={g.key}>
              <tr className={`border-t border-white/5 ${g.ordered ? "opacity-50" : ""}`}>
                <td className="py-1.5 pr-2">
                  <div className="flex items-center gap-2">
                    {g.type === "M" && <FigToggle open={openFigs.has(g.key)} onClick={() => toggleFig(g.key)} />}
                    <Thumb src={itemImageUrl(g)} className="w-8 h-8" />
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
                  {g.sources.map((s) => `${s.set_id || "no remark"}${g.sources.length > 1 ? ` ×${s.qty}` : ""}`).join(", ")}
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
  const [showAdd, setShowAdd] = useState(false);
  const [wantedItems, setWantedItems] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(WANTED_LOCAL_KEY) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const wantedIndex = useMemo(() => buildWantedIndex(wantedItems), [wantedItems]);

  const saveWanted = (items) => {
    setWantedItems(items);
    if (items.length) localStorage.setItem(WANTED_LOCAL_KEY, JSON.stringify(items));
    else localStorage.removeItem(WANTED_LOCAL_KEY);
  };

  const orderCount = useMemo(() => buildOrderList(sets).filter((g) => !g.ordered).length, [sets]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sets;
    return sets.filter((s) => [s.set_id, s.name, s.theme, s.from_lot, s.notes].some((v) => v.toLowerCase().includes(q)));
  }, [sets, query]);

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
          {tab === "sets" && (
            <input className={`${inputCls} ml-auto w-full sm:w-56`} placeholder="Search sets…" value={query} onChange={(e) => setQuery(e.target.value)} />
          )}
          <button
            onClick={() => setShowAdd(true)}
            className={`flex items-center gap-1.5 bg-lego-blue hover:bg-blue-600 text-white text-xs font-bold px-3 py-2 rounded-xl ${tab === "sets" ? "" : "ml-auto"}`}
          >
            <Plus size={14} /> Add Used Set
          </button>
        </div>

        {tab === "sets" ? (
          <div className="flex flex-col gap-3 overflow-y-auto flex-1">
            {visible.length === 0 && (
              <p className="text-center text-slate-500 text-sm py-12">{sets.length ? "No sets match." : "No used sets yet. Add one to start tracking missing parts."}</p>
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

      {showAdd && (
        <AddUsedSetModal
          existingSets={sets}
          wantedIndex={wantedIndex}
          onClose={() => setShowAdd(false)}
          onAdd={(usedSet) => {
            update((all) => [usedSet, ...all]);
            setShowAdd(false);
            if (usedSet.parts.length) setTab("order");
          }}
        />
      )}
    </div>
  );
}
