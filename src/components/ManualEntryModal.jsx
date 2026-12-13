import { useState, useEffect, useMemo, useRef } from "react";
import { X, Plus, Loader2 } from "lucide-react";
import { DecimalField, IntField } from "./NumberFields.jsx";
import { PartsPicker, missingFromHave, itemNote } from "./PartsPicker.jsx";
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

const DRAFT_KEY = "bl_add_set_draft";

// The in-progress Add Set form, including the used-set parts count, survives closing the modal or reloading.
function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
    return d && typeof d === "object" && d.form?.set_number ? d : null;
  } catch {
    return null;
  }
}

export function ManualEntryModal({ onClose, onAdd, onAddUsedSets, onConnectToken, hasGhToken, existingSets = [] }) {
  const [draft] = useState(loadDraft);
  const [restored, setRestored] = useState(!!draft);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [form, setForm] = useState(draft?.form ? { ...EMPTY_FORM, ...draft.form } : EMPTY_FORM);
  const [usedForm, setUsedForm] = useState(draft?.usedForm ? { ...EMPTY_USED, ...draft.usedForm } : EMPTY_USED);
  const [lookupId, setLookupId] = useState(() =>
    draft?.form?.condition === "used" && LOOKS_LIKE_SET.test(draft.form.set_number.trim()) ? normalizeSetId(draft.form.set_number) : ""
  );
  const [inventory, setInventory] = useState(null);
  const [selected, setSelected] = useState(draft?.selected || {});
  const [verified, setVerified] = useState(draft?.verified || {});
  // The set the counts and checks belong to, so the parts list resumes them instead of starting from full.
  const [progressFor, setProgressFor] = useState(draft?.progressFor || "");
  const saved = useRef(false);
  const wantedIndex = useMemo(() => buildWantedIndex(loadWantedItems()), []);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(null); // { kind: 'ok'|'warn'|'err', msg }
  const [confirmedDuplicate, setConfirmedDuplicate] = useState(false);
  const isUsed = form.condition === "used";

  useEffect(() => {
    if (lookupId) setProgressFor(lookupId);
  }, [lookupId]);

  useEffect(() => {
    if (saved.current) return;
    if (form.set_number.trim()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, usedForm, selected, verified, progressFor }));
    else localStorage.removeItem(DRAFT_KEY);
  }, [form, usedForm, selected, verified, progressFor]);

  const startOver = () => {
    localStorage.removeItem(DRAFT_KEY);
    setForm(EMPTY_FORM);
    setUsedForm(EMPTY_USED);
    setLookupId("");
    setInventory(null);
    setSelected({});
    setVerified({});
    setProgressFor("");
    setRestored(false);
  };

  // The parts list only loads for used sets, once the number looks complete.
  useEffect(() => {
    const text = form.set_number.trim();
    const id = isUsed && LOOKS_LIKE_SET.test(text) ? normalizeSetId(text) : "";
    const timer = setTimeout(() => setLookupId(id), id ? LOOKUP_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [form.set_number, isUsed]);

  const missingItems = useMemo(() => missingFromHave(inventory?.items || [], selected), [inventory, selected]);
  const missingPieces = missingItems.reduce((n, m) => n + m.qty, 0);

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
        setStatus({ kind: "ok", msg: qty > 1 ? `${qty} copies saved & pushed to GitHub.` : "Saved & pushed to GitHub. Sync will run in ~1 min." });
        saved.current = true;
        localStorage.removeItem(DRAFT_KEY);
        setTimeout(() => onClose(), 1200);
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

  // How many copies of this set are already on the dashboard
  const existingCount = setIdPreview
    ? existingSets.filter((s) => s.set_id === setIdPreview).length
    : 0;
  const isDuplicate = existingCount > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={`card w-full ${isUsed ? "max-w-2xl" : "max-w-md"} max-h-[92vh] overflow-y-auto relative animate-fade-in`}>
        {/* Header */}
        <div className="flex items-center justify-between p-6 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Add Set</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Just the set number, what you paid, and how many. BrickLink + BrickEconomy data fills in on the next sync.
            </p>
            {restored && (
              <p className="text-xs text-amber-300 mt-1">
                Picked up where you left off.{" "}
                <button type="button" onClick={() => window.confirm("Start over? This clears everything you've entered and checked for this set.") && startOver()} className="underline hover:text-white">Start over</button>
              </p>
            )}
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
                  onClick={() => setForm((f) => ({ ...f, condition: c }))}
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
                      setId={lookupId}
                      wantedIndex={wantedIndex}
                      selected={selected}
                      setSelected={setSelected}
                      onInventory={setInventory}
                      verified={verified}
                      setVerified={setVerified}
                      resumeFor={progressFor}
                      mode="have"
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

          {/* Preview */}
          {setIdPreview && (
            <div className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl p-3">
              <img
                src={bricklinkImageUrl(setIdPreview)}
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
              <div className="flex-1 min-w-0 text-xs">
                <p className="text-slate-300 font-semibold truncate">Set {setIdPreview}</p>
                {totalPreview !== null && (
                  <p className="text-slate-400 mt-0.5">
                    Total cost:{" "}
                    <span className="text-white font-bold">${totalPreview.toFixed(2)}</span>
                    {qtyNum > 1 && (
                      <span className="text-slate-500"> ({qtyNum} × ${unitCostNum.toFixed(2)})</span>
                    )}
                  </p>
                )}
                {isDuplicate && (
                  <p className="text-amber-400 font-bold mt-1">
                    ⚠️ You already have {existingCount} of this set
                  </p>
                )}
              </div>
            </div>
          )}

          {isDuplicate && !confirmedDuplicate && (
            <div className="flex items-center justify-between bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
              <p className="text-xs text-amber-300">
                You already own {existingCount} cop{existingCount === 1 ? "y" : "ies"} of this set. Add {qtyNum > 1 ? `${qtyNum} more` : "another"}?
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

          {form.set_number.trim() && !submitting && !saved.current && (
            confirmDiscard ? (
              <div className="flex items-center justify-between gap-3 bg-red-500/10 border border-red-500/30 rounded-xl p-3">
                <p className="text-xs text-red-200">Are you sure? This throws away {form.set_number.trim()} and everything you've counted or checked.</p>
                <div className="flex gap-2 shrink-0">
                  <button type="button" onClick={() => setConfirmDiscard(false)} className="text-xs font-bold bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg transition-colors">
                    Keep going
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      startOver();
                      setConfirmDiscard(false);
                      onClose();
                    }}
                    className="text-xs font-bold bg-red-500/80 hover:bg-red-500 text-white px-3 py-1.5 rounded-lg transition-colors"
                  >
                    Yes, discard
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDiscard(true)} className="text-xs text-slate-400 hover:text-red-300 underline self-center">
                Cancel this set
              </button>
            )
          )}
        </form>
      </div>
    </div>
  );
}
