import { useState, useEffect, useMemo } from "react";
import { X, Plus, Loader2 } from "lucide-react";
import { DecimalField, IntField } from "./NumberFields.jsx";
import { PartsPicker, missingFromHave, itemNote, inventoryRowKey } from "./PartsPicker.jsx";
import { CompletionCheck } from "./CompletionCheck.jsx";
import { looseCounts, looseKey, partOutLots, addLots } from "../lib/looseParts.js";
import { inputCls, labelCls } from "./usedPartsShared.jsx";
import { createUsedSet, createPart, loadWantedItems, buildWantedIndex } from "../lib/usedParts.js";

const EMPTY_FORM = {
  set_number: "",
  cost: "",
  qty: "1",
  condition: "new",
  notes: "",
};

const EMPTY_USED = { from_lot: "", instructions: false, box: false };
const LOOKS_LIKE_SET = /^\d{3,}(-\d+)?$/;
const LOOKUP_DELAY_MS = 600;

function normalizeSetId(raw) {
  const trimmed = raw.trim();
  return /-\d+$/.test(trimmed) ? trimmed : `${trimmed}-1`;
}

function bricklinkImageUrl(setId) {
  // BrickLink's image server requires the full item number (e.g. "21028-1"),
  // not just the numeric set number — a bare number 404s.
  return `https://img.bricklink.com/ItemImage/SN/0/${setId}.png`;
}

const DRAFTS_KEY = "bl_add_set_drafts";
const OLD_DRAFT_KEY = "bl_add_set_draft";

const newDraft = () => ({
  id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  form: EMPTY_FORM,
  usedForm: EMPTY_USED,
  selected: {},
  verified: {},
  progressFor: "", // the set the counts and checks belong to, so the parts list resumes them instead of starting from full
  prefs: {}, // the parts list's filter options (hide checked, only missing, spares, filter text), kept with the set
  taken: {}, // { rowKey: [lots] } pieces used from Loose Parts for this set, so Undo can put them back
});

const hydrate = (d) => ({ ...newDraft(), ...d, form: { ...EMPTY_FORM, ...d.form }, usedForm: { ...EMPTY_USED, ...d.usedForm } });

// Every set in progress, with its used-set parts counts, survives closing the modal or reloading.
function loadDrafts() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFTS_KEY) || "null");
    if (saved?.drafts?.length) return { drafts: saved.drafts.map(hydrate), activeId: saved.activeId };
    const old = JSON.parse(localStorage.getItem(OLD_DRAFT_KEY) || "null"); // the single draft older versions kept
    if (old?.form?.set_number) return { drafts: [hydrate(old)], activeId: null };
  } catch {
    // unreadable draft: start fresh
  }
  return { drafts: [], activeId: null };
}

const hasSet = (d) => !!d.form.set_number.trim();

export function ManualEntryModal({ onClose, onAdd, onAddUsedSets, onPartOut, onLooseUpdate, onConnectToken, hasGhToken, existingSets = [], looseStock = [] }) {
  const [initial] = useState(loadDrafts);
  const [drafts, setDrafts] = useState(() => (initial.drafts.length ? initial.drafts : [newDraft()]));
  const [activeId, setActiveId] = useState(() => (initial.drafts.find((d) => d.id === initial.activeId) || initial.drafts[0] || {}).id);
  const active = drafts.find((d) => d.id === activeId) || drafts[0];
  const { form, usedForm, selected, verified, progressFor } = active;
  const [lookup, setLookup] = useState({ forDraft: null, id: "" }); // debounced parts-list lookup for one draft
  const [inventory, setInventory] = useState(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState(null);
  const wantedIndex = useMemo(() => buildWantedIndex(loadWantedItems()), []);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(null); // { kind: 'ok'|'warn'|'err', msg }
  const [confirmedDuplicate, setConfirmedDuplicate] = useState(false);
  const [confirmPartOut, setConfirmPartOut] = useState(false);
  const isUsed = form.condition === "used";

  // Setters for one draft's field; they take a value or an updater like useState's.
  const setField = (id, key) => (v) =>
    setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, [key]: typeof v === "function" ? v(d[key]) : v } : d)));
  const setForm = setField(active.id, "form");
  const setUsedForm = setField(active.id, "usedForm");

  const switchTo = (id) => {
    if (id === active.id) return;
    setActiveId(id);
    setInventory(null);
    setErrors({});
    setStatus(null);
    setConfirmedDuplicate(false);
    setConfirmRemoveId(null);
    setConfirmPartOut(false);
  };

  const addAnother = () => {
    const d = newDraft();
    setDrafts((ds) => [...ds, d]);
    switchTo(d.id);
  };

  const removeDraft = (id) => {
    const rest = drafts.filter((d) => d.id !== id);
    const next = rest.length ? rest : [newDraft()];
    setDrafts(next);
    setConfirmRemoveId(null);
    if (id === active.id) {
      setActiveId(next[0].id);
      setInventory(null);
      setErrors({});
      setStatus(null);
      setConfirmedDuplicate(false);
    }
  };

  useEffect(() => {
    const saved = drafts.filter(hasSet);
    localStorage.removeItem(OLD_DRAFT_KEY);
    if (saved.length) localStorage.setItem(DRAFTS_KEY, JSON.stringify({ drafts: saved, activeId: active.id }));
    else localStorage.removeItem(DRAFTS_KEY);
  }, [drafts, active.id]);

  // The parts list only loads for used sets, once the number looks complete. Switching sets loads at once.
  const wantedId = isUsed && LOOKS_LIKE_SET.test(form.set_number.trim()) ? normalizeSetId(form.set_number) : "";
  const lookupId = lookup.forDraft === active.id ? lookup.id : wantedId;
  useEffect(() => {
    if (lookup.forDraft === active.id && lookup.id === wantedId) return;
    const delay = lookup.forDraft !== active.id || !wantedId ? 0 : LOOKUP_DELAY_MS;
    const timer = setTimeout(() => setLookup({ forDraft: active.id, id: wantedId }), delay);
    return () => clearTimeout(timer);
  }, [wantedId, active.id, lookup]);

  useEffect(() => {
    if (lookupId && progressFor !== lookupId) setField(active.id, "progressFor")(lookupId);
  });

  const missingItems = useMemo(() => missingFromHave(inventory?.items || [], selected), [inventory, selected]);
  const missingPieces = missingItems.reduce((n, m) => n + m.qty, 0);
  const loose = useMemo(() => looseCounts(looseStock), [looseStock]);

  // Uses short pieces from Loose Parts without leaving this list: they come out of stock and count as in the set.
  const setSelected = setField(active.id, "selected");
  const setTaken = setField(active.id, "taken");
  const takeFromLoose = (item, qty) => {
    const key = inventoryRowKey(item);
    let need = qty;
    const took = [];
    for (const lot of looseStock.filter((l) => looseKey(l) === looseKey(item)).sort((a, b) => b.qty - a.qty)) {
      if (need <= 0) break;
      const n = Math.min(need, lot.qty);
      took.push({ ...lot, qty: n });
      need -= n;
    }
    const got = qty - need;
    if (!got) return;
    const byId = new Map(took.map((l) => [l.id, l.qty]));
    onLooseUpdate((all) => all.map((l) => (byId.has(l.id) ? { ...l, qty: l.qty - byId.get(l.id) } : l)).filter((l) => l.qty > 0));
    setSelected((s) => ({ ...s, [key]: Math.min(item.qty, (s[key] ?? item.qty) + got) }));
    setTaken((t) => ({ ...t, [key]: [...(t[key] || []), ...took] }));
  };
  const undoTake = (item) => {
    const key = inventoryRowKey(item);
    const lots = active.taken?.[key];
    if (!lots) return;
    const back = lots.reduce((n, l) => n + l.qty, 0);
    onLooseUpdate((all) => addLots(all, lots));
    setSelected((s) => ({ ...s, [key]: Math.max(0, (s[key] ?? item.qty) - back) }));
    setTaken(({ [key]: _gone, ...rest }) => rest);
  };

  // Checked rows with a count above zero are the parts to keep; nothing else from the set is saved.
  const partOutRows = useMemo(
    () =>
      (inventory?.items || [])
        .filter((item) => verified[inventoryRowKey(item)] && !item.colorUnmapped)
        .map((item) => ({ item, qty: Math.min(item.qty, selected[inventoryRowKey(item)] ?? item.qty) })),
    [inventory, verified, selected]
  );
  const partOutPieces = partOutRows.reduce((n, r) => n + r.qty, 0);

  const handlePartOut = () => {
    const setId = normalizeSetId(form.set_number);
    const lots = partOutLots(setId, inventory?.name || "", partOutRows);
    onPartOut(lots);
    setConfirmPartOut(false);
    const others = drafts.filter((d) => d.id !== active.id && hasSet(d));
    removeDraft(active.id);
    if (others.length) {
      switchTo(others[0].id);
      setStatus({ kind: "ok", msg: `${setId} parted out: ${lots.length} lots in Loose Parts. ${others.length} more in progress.` });
    } else {
      setStatus({ kind: "ok", msg: `${setId} parted out: ${lots.length} lots (${partOutPieces} pieces) are in Loose Parts, in the collection "${setId} ${inventory?.name || ""}".` });
      setTimeout(() => onClose(), 2500);
    }
  };

  const validate = () => {
    const e = {};
    if (!form.set_number.trim()) e.set_number = "Set number is required.";
    if (form.cost === "" || isNaN(parseFloat(form.cost)))
      e.cost = "Cost is required.";
    const qtyNum = parseInt(form.qty, 10);
    if (!Number.isFinite(qtyNum) || qtyNum < 1) e.qty = "Quantity must be ≥ 1.";
    return e;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    const setId = normalizeSetId(form.set_number);
    const unitCost = parseFloat(parseFloat(form.cost).toFixed(2));
    const qty = parseInt(form.qty, 10) || 1;
    const baseTime = Date.now();

    // Build one entry per copy so each gets its own card (same as how the
    // Google-Sheet sync produces separate cards for duplicate set rows).
    const entries = Array.from({ length: qty }, (_, i) => ({
      id: `manual_${baseTime + i}`,
      set_id: setId,
      set_number: form.set_number.trim(),
      name: `Set ${form.set_number.trim()}`,
      theme: "",
      cost: unitCost,
      unit_cost: unitCost,
      qty_owned: 1,
      current_value: 0,
      profit: 0,
      roi: 0,
      signal: "No Data",
      qty_sold_6m: 0,
      bl_min_price: 0,
      bl_max_price: 0,
      selling_on: "",
      condition: form.condition,
      notes: form.notes.trim(),
      image_url: bricklinkImageUrl(setId),
      ad_copy: "",
      last_updated: new Date().toISOString(),
      isManual: true,
    }));

    setSubmitting(true);
    setStatus(null);
    try {
      // Single batched call \u2014 one GitHub commit for all copies, avoids 409
      // conflicts from CDN-cached sha values between sequential PUTs.
      const result = await onAdd(entries);
      if (result?.pushed) {
        if (isUsed && onAddUsedSets) {
          // One used set per copy, each starting with the same shortfall list.
          onAddUsedSets(
            entries.map(() => ({
              ...createUsedSet({ ...usedForm, set_id: setId, name: inventory?.name || "", notes: form.notes }),
              parts: missingItems.map(({ item: i, qty: short }) =>
                createPart({ type: i.type, item_no: i.item_no, color_id: i.color_id, qty: short, note: itemNote(i) })
              ),
            }))
          );
        }
        const others = drafts.filter((d) => d.id !== active.id && hasSet(d));
        removeDraft(active.id);
        if (others.length) {
          switchTo(others[0].id);
          setStatus({ kind: "ok", msg: `${setId} saved. ${others.length} more in progress.` });
        } else {
          setStatus({ kind: "ok", msg: qty > 1 ? `${qty} copies saved & pushed to GitHub.` : "Saved & pushed to GitHub. Sync will run in ~1 min." });
          setTimeout(() => onClose(), 1200);
        }
      } else if (!hasGhToken) {
        setStatus({
          kind: "warn",
          msg: "Connect a GitHub token first. Nothing was saved.",
        });
      } else {
        setStatus({
          kind: "err",
          msg: result?.error || "GitHub push failed. Check token scopes.",
        });
      }
    } catch (err) {
      setStatus({ kind: "err", msg: err.message || "Failed to save." });
    } finally {
      setSubmitting(false);
    }
  };

  const fieldCls =
    "w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600";

  // type: "text", "decimal" (money) or "int" (quantity, with − / + buttons)
  const field = (key, label, placeholder, type = "text", extraProps = {}) => {
    const update = (value) => {
      setForm((f) => ({ ...f, [key]: value }));
      setErrors((ev) => ({ ...ev, [key]: undefined }));
      if (key === "set_number") setConfirmedDuplicate(false);
    };
    return (
      <div>
        <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
          {label}
        </label>
        {type === "int" ? (
          <IntField min={1} height="h-10" value={parseInt(form[key], 10) || 1} onChange={(n) => update(String(n))} />
        ) : type === "decimal" ? (
          <DecimalField value={form[key]} onChange={update} placeholder={placeholder} className={fieldCls} {...extraProps} />
        ) : (
          <input type="text" value={form[key]} onChange={(e) => update(e.target.value)} placeholder={placeholder} {...extraProps} className={fieldCls} />
        )}
        {errors[key] && (
          <p className="text-xs text-red-400 mt-1">{errors[key]}</p>
        )}
      </div>
    );
  };

  const setIdPreview = form.set_number.trim() ? normalizeSetId(form.set_number) : null;
  const unitCostNum = parseFloat(form.cost);
  const qtyNum = parseInt(form.qty, 10) || 0;
  const totalPreview =
    Number.isFinite(unitCostNum) && qtyNum > 0 ? unitCostNum * qtyNum : null;

  // How many copies of this set, in this condition, are already on the dashboard (no condition on file means new)
  const conditionLabel = isUsed ? "used" : "new";
  const existingCount = setIdPreview
    ? existingSets.filter((s) => s.set_id === setIdPreview && (s.condition || "new") === form.condition).length
    : 0;
  const isDuplicate = existingCount > 0;

  // One card per set in progress; tapping a card switches the form and parts list to that set.
  const renderCard = (d) => {
    const id = normalizeSetId(d.form.set_number);
    const isActive = d.id === active.id;
    const checked = Object.values(d.verified).filter(Boolean).length;
    return (
      <div
        key={d.id}
        role="button"
        tabIndex={0}
        onClick={() => switchTo(d.id)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), switchTo(d.id))}
        className={`relative flex items-center gap-3 rounded-xl border p-3 pr-10 cursor-pointer transition-colors ${
          isActive ? "bg-lego-blue/15 border-lego-blue" : "bg-white/5 border-white/10 hover:bg-white/10"
        }`}
      >
        {LOOKS_LIKE_SET.test(d.form.set_number.trim()) ? (
          // keyed so a number typed digit by digit gets a fresh image once it is complete, not the failed one
          <img
            key={id}
            src={bricklinkImageUrl(id)}
            alt=""
            referrerPolicy="no-referrer"
            className="w-14 h-14 object-contain bg-black/20 rounded-lg"
            onError={(e) => {
              if (e.target.src.endsWith(".png")) {
                e.target.src = e.target.src.replace(".png", ".jpg");
              } else {
                e.target.style.visibility = "hidden";
              }
            }}
          />
        ) : (
          <div className="w-14 h-14 bg-black/20 rounded-lg" />
        )}
        <div className="flex-1 min-w-0 text-xs">
          <p className="text-slate-200 font-semibold truncate">Set {id}</p>
          {isActive && totalPreview !== null && (
            <p className="text-slate-400 mt-0.5">
              Total cost: <span className="text-white font-bold">${totalPreview.toFixed(2)}</span>
              {qtyNum > 1 && <span className="text-slate-500"> ({qtyNum} × ${unitCostNum.toFixed(2)})</span>}
            </p>
          )}
          {isActive && isDuplicate && <p className="text-amber-400 font-bold mt-1">⚠️ You already have {existingCount} {conditionLabel} of this set</p>}
          {!isActive && (
            <p className="text-slate-400 mt-0.5 capitalize">
              {d.form.condition}
              {d.form.condition === "used" && checked > 0 ? ` · ${checked} checked` : ""}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setConfirmRemoveId(d.id);
          }}
          title="Remove this set"
          className="absolute top-2 right-2 text-white/50 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1 transition-colors"
        >
          <X size={14} />
        </button>
        {confirmRemoveId === d.id && (
          <div
            className="absolute inset-0 rounded-xl bg-lego-card/95 border border-red-500/40 flex items-center justify-between gap-3 px-3"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs text-red-200">Remove set {id} and everything you've counted or checked?</p>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setConfirmRemoveId(null)} className="text-xs font-bold bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg transition-colors">
                Keep
              </button>
              <button type="button" onClick={() => removeDraft(d.id)} className="text-xs font-bold bg-red-500/80 hover:bg-red-500 text-white px-3 py-1.5 rounded-lg transition-colors">
                Remove
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={`card w-full ${isUsed ? "max-w-5xl" : "max-w-xl"} max-h-[92vh] overflow-y-auto relative animate-fade-in`}>
        {/* Header */}
        <div className="flex items-center justify-between p-6 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Add Set</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Just the set number, what you paid, and how many. BrickLink + BrickEconomy data fills in on the next sync.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {field("set_number", "Set Number *", "e.g. 10307", "text", { autoFocus: true })}

          {drafts.some(hasSet) && (
            <div className="flex flex-col gap-2">
              {drafts.filter(hasSet).map(renderCard)}
              {hasSet(active) && (
                <button type="button" onClick={addAnother} className="flex items-center justify-center gap-1.5 text-xs font-bold text-slate-300 hover:text-white border border-dashed border-white/20 hover:border-white/40 rounded-xl py-2 transition-colors">
                  <Plus size={14} /> Work on another set
                </button>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {field("cost", "Cost Paid Each (CAD) *", "e.g. 259.99", "decimal")}
            {field("qty", "Quantity *", "1", "int")}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
              Condition
            </label>
            <div className="flex gap-2">
              {["new", "used"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setForm((f) => ({ ...f, condition: c }));
                    setConfirmedDuplicate(false);
                  }}
                  className={`flex-1 text-xs font-bold px-3 py-2 rounded-xl border capitalize transition-colors ${
                    form.condition === c
                      ? "bg-lego-blue/80 border-lego-blue text-white"
                      : "bg-lego-accent/30 border-white/10 text-slate-400 hover:text-white"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {isUsed && (
            <>
              <div>
                <label className={labelCls}>Parts You Have</label>
                <div className="bg-white/5 border border-white/10 rounded-xl p-3">
                  {lookupId ? (
                    <PartsPicker
                      key={active.id}
                      setId={lookupId}
                      wantedIndex={wantedIndex}
                      selected={selected}
                      setSelected={setField(active.id, "selected")}
                      onInventory={setInventory}
                      verified={verified}
                      setVerified={setField(active.id, "verified")}
                      prefs={active.prefs}
                      setPrefs={setField(active.id, "prefs")}
                      onTakeLoose={onLooseUpdate ? takeFromLoose : undefined}
                      taken={active.taken}
                      onUndoTake={undoTake}
                      resumeFor={progressFor}
                      mode="have"
                      loose={loose}
                    />
                  ) : (
                    <p className="text-xs text-slate-500">Enter the set number to load its parts list, then tap − for anything that's short.</p>
                  )}
                </div>
                {lookupId && (
                  <p className="text-xs text-slate-400 mt-1.5">
                    {missingItems.length
                      ? `${missingItems.length} part${missingItems.length === 1 ? "" : "s"} (${missingPieces} pieces) short: will go on your wanted list`
                      : "Nothing short: the set looks complete."}
                  </p>
                )}
                {lookupId && <CompletionCheck setId={lookupId} missing={missingItems} loose={loose} costPaid={parseFloat(form.cost) || 0} />}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300">
                <input
                  className={`${inputCls} flex-1 min-w-40`}
                  value={usedForm.from_lot}
                  onChange={(e) => setUsedForm((u) => ({ ...u, from_lot: e.target.value }))}
                  placeholder="From lot (e.g. Westboro Lot)"
                />
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={usedForm.instructions} onChange={(e) => setUsedForm((u) => ({ ...u, instructions: e.target.checked }))} />Has instructions</label>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={usedForm.box} onChange={(e) => setUsedForm((u) => ({ ...u, box: e.target.checked }))} />Has box</label>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
              Notes
            </label>
            <textarea
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Optional — storage location, box condition, etc."
              rows={2}
              className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600 resize-none"
            />
          </div>

          {isDuplicate && !confirmedDuplicate && (
            <div className="flex items-center justify-between bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
              <p className="text-xs text-amber-300">
                You already own {existingCount} {conditionLabel} cop{existingCount === 1 ? "y" : "ies"} of this set. Add {qtyNum > 1 ? `${qtyNum} more` : "another"}?
              </p>
              <button
                type="button"
                onClick={() => setConfirmedDuplicate(true)}
                className="ml-3 shrink-0 text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 px-3 py-1.5 rounded-lg transition-colors"
              >
                Yes, add
              </button>
            </div>
          )}

          {!hasGhToken && (
            <p className="flex items-center justify-between gap-3 text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
              <span>No GitHub token connected in this browser. Connect one before adding sets so inventory stays synced across devices. Your entries here are kept while you do.</span>
              {onConnectToken && (
                <button
                  type="button"
                  onClick={onConnectToken}
                  className="shrink-0 font-bold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 px-3 py-1.5 rounded-lg transition-colors"
                >
                  Connect
                </button>
              )}
            </p>
          )}

          {status && (
            <p
              className={`text-xs rounded-lg p-2.5 border ${
                status.kind === "ok"
                  ? "text-green-300 bg-green-500/10 border-green-500/30"
                  : status.kind === "warn"
                  ? "text-amber-300 bg-amber-500/10 border-amber-500/30"
                  : "text-red-300 bg-red-500/10 border-red-500/30"
              }`}
            >
              {status.msg}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || (isDuplicate && !confirmedDuplicate)}
            className="flex items-center justify-center gap-2 bg-lego-blue hover:bg-blue-600 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold py-3 rounded-xl transition-colors mt-1"
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <Plus size={16} />
                Add Set
              </>
            )}
          </button>

          {isUsed && onPartOut && lookupId && inventory && (
            <div className="border-t border-white/10 pt-3 flex flex-col gap-2">
              {confirmPartOut ? (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-amber-200">
                    Send {partOutRows.filter((r) => r.qty > 0).length} checked parts ({partOutPieces} pieces) to Loose Parts as “{normalizeSetId(form.set_number)} {inventory.name}”? The set itself won't be added.
                  </p>
                  <span className="flex gap-2">
                    <button type="button" onClick={() => setConfirmPartOut(false)} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-white/10 text-slate-300 hover:text-white">Cancel</button>
                    <button type="button" onClick={handlePartOut} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-500/30 border border-amber-500/50 text-amber-100 hover:bg-amber-500/40">Yes, part it out</button>
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={partOutPieces === 0}
                  onClick={() => setConfirmPartOut(true)}
                  title={partOutPieces ? "Give up on completing this set: the parts you've checked go to Loose Parts" : "Check the parts you have first"}
                  className="text-sm font-bold py-2.5 rounded-xl border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Give up on this set: part it out{partOutPieces ? ` (${partOutPieces} checked pieces → Loose Parts)` : ""}
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
