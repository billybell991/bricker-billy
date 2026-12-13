import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, HelpCircle, Loader2, Plus, RefreshCw, Users, X } from "lucide-react";
import { checkFigureParts } from "../lib/identify.js";
import { useMinifigParts, FigPartLine } from "./MinifigBreakdown.jsx";
import { missingToOrder } from "../lib/minifigParts.js";

const STATUS_STYLE = {
  present: { cls: "bg-green-500/15 text-green-300 border-green-500/30", label: "Looks present", Icon: Check },
  missing: { cls: "bg-red-500/15 text-red-300 border-red-500/30", label: "Missing", Icon: X },
  unsure: { cls: "bg-slate-500/15 text-slate-300 border-slate-500/30", label: "Can't tell", Icon: HelpCircle },
};
const NEXT = { present: "missing", missing: "unsure", unsure: "present" };

/**
 * For an identified minifigure: its catalog parts, which ones the photo seems to show, and what's missing.
 * Tap a status to correct it. Missing parts can go on the Wanted list and the figure into the Minifigures inventory.
 */
export function FigureCheck({ row, onPatch, onAddWanted, onAddInventory }) {
  const itemNo = row.item_no.trim();
  const { status, parts, error, retry } = useMinifigParts(itemNo);
  const [checks, setChecks] = useState({}); // part index → { status, reason }
  const [run, setRun] = useState({ state: "idle", error: "" }); // idle | loading | done | error
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const ranFor = useRef("");

  const check = async () => {
    setRun({ state: "loading", error: "" });
    try {
      setChecks(await checkFigureParts(row.crop, parts));
      setRun({ state: "done", error: "" });
    } catch (e) {
      setRun({ state: "error", error: e.message || "Couldn't check the photo." });
    }
  };

  // Check once per figure, as soon as its parts list arrives.
  useEffect(() => {
    if (status !== "ready" || !row.crop || ranFor.current === itemNo) return;
    ranFor.current = itemNo;
    check();
  }, [status, itemNo]);

  if (status === "loading") return <p className="text-xs text-slate-400 flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading this figure's parts…</p>;
  if (status === "error") return <p className="text-xs text-red-300">{error} <button type="button" onClick={retry} className="underline">Retry</button></p>;
  if (status === "empty") return <p className="text-xs text-slate-400">BrickLink has no parts breakdown for this figure.</p>;

  const verdict = (i) => checks[i]?.status || "unsure";
  const isMissing = (i) => verdict(i) === "missing";
  const missing = parts.filter((_, i) => isMissing(i));
  const toOrder = missingToOrder(parts, isMissing);
  const present = parts.filter((_, i) => verdict(i) === "present").length;
  const unsure = parts.length - present - missing.length;
  const cycle = (i) => setChecks((c) => ({ ...c, [i]: { ...(c[i] || { reason: "" }), status: NEXT[verdict(i)] } }));
  const wholeMissing = (of) => parts.every((p, i) => !p.of || p.of.item_no !== of.item_no || p.of.color_id !== of.color_id || isMissing(i));

  const wantedNote = (n) => `${n} part${n === 1 ? "" : "s"}`;
  const sendToWanted = () => {
    const { added, skipped } = onAddWanted({ item_no: itemNo, name: row.name, parts: toOrder });
    onPatch({ onWanted: true });
    setNotice(added ? `Added ${wantedNote(added)} to Wanted${skipped ? ` (${skipped} already there)` : ""}.` : "Those parts are already on the Wanted list.");
  };
  const sendToInventory = async () => {
    setBusy(true);
    setNotice("");
    const result = await onAddInventory({
      item_no: itemNo,
      name: row.name,
      condition: row.condition === "N" ? "new" : "used",
      notes: toOrder.length ? `Missing: ${toOrder.map((p) => p.name || p.item_no).join(", ")}` : "",
    });
    setBusy(false);
    if (result?.pushed) {
      onPatch({ inInventory: true });
      setNotice("Added to Minifigures. It won't be added to loose parts.");
    } else {
      setNotice(result?.error || "Couldn't add it to your inventory.");
    }
  };

  return (
    <div className="rounded-lg bg-black/20 px-2.5 py-2 flex flex-col gap-2">
      <div className="flex items-center gap-2 flex-wrap text-xs">
        <span className="font-bold text-white">Parts in this figure</span>
        {run.state === "loading" && <span className="text-slate-400 flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> Checking your photo…</span>}
        {run.state === "done" && (
          <span className="text-slate-300">
            <span className="text-green-300 font-bold">{present} present</span>
            {" · "}
            <span className={missing.length ? "text-red-300 font-bold" : ""}>{missing.length} missing</span>
            {unsure > 0 && <span className="text-slate-400"> · {unsure} can't tell</span>}
          </span>
        )}
        {row.crop && run.state !== "loading" && (
          <button type="button" onClick={check} className="ml-auto text-slate-400 hover:text-white flex items-center gap-1" title="Look at the photo again">
            <RefreshCw size={11} /> {run.state === "idle" ? "Check my photo" : "Recheck"}
          </button>
        )}
      </div>
      {run.state === "error" && <p className="text-xs text-red-300 flex items-center gap-1.5"><AlertTriangle size={12} /> {run.error}</p>}
      {!row.crop && <p className="text-[11px] text-slate-500">No photo for this one, so set each part yourself.</p>}

      <div className="flex flex-col gap-1">
        {parts.map((p, i) => {
          const v = verdict(i);
          const { cls, label, Icon } = STATUS_STYLE[v];
          const startsGroup = p.of && (i === 0 || parts[i - 1].of?.item_no !== p.of.item_no || parts[i - 1].of?.color_id !== p.of.color_id);
          return (
            <div key={`${p.item_no}|${p.color_id}`} className="flex flex-col gap-1">
              {startsGroup && (
                <p className="text-[10px] uppercase tracking-wider text-slate-500 mt-1">
                  {p.of.name || p.of.item_no} <span className="font-mono normal-case">{p.of.item_no}</span>
                  {wholeMissing(p.of) && <span className="text-red-300 normal-case"> · all missing: lists as one part</span>}
                </p>
              )}
              <div className={`flex items-center gap-2 justify-between ${p.of ? "pl-2 border-l border-white/10" : ""}`}>
                <FigPartLine part={p} qty={p.qty} />
                <button
                  type="button"
                  onClick={() => cycle(i)}
                  title={checks[i]?.reason ? `${checks[i].reason} (tap to change)` : "Tap to change"}
                  className={`shrink-0 text-[10px] font-bold rounded-full px-2 py-1 border flex items-center gap-1 ${cls}`}
                >
                  <Icon size={10} /> {label}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-white/10">
        <button
          type="button"
          onClick={sendToWanted}
          disabled={!toOrder.length}
          className="flex items-center gap-1.5 text-xs font-bold bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 text-amber-200 border border-amber-500/30 px-3 py-1.5 rounded-lg"
          title="Put the missing parts on your Wanted list, under this figure (a fully missing torso or legs goes on as the whole BrickLink part)"
        >
          <Plus size={12} /> Add {toOrder.length || ""} missing to Wanted
        </button>
        <button
          type="button"
          onClick={sendToInventory}
          disabled={busy || row.inInventory}
          className="flex items-center gap-1.5 text-xs font-bold bg-lego-blue/15 hover:bg-lego-blue/25 disabled:opacity-40 text-sky-200 border border-lego-blue/40 px-3 py-1.5 rounded-lg"
          title="Keep this figure in your Minifigures inventory instead of listing it as loose parts"
        >
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Users size={12} />} {row.inInventory ? "In Minifigures" : "Add figure to Minifigures"}
        </button>
        {notice && <span className="text-xs text-slate-300">{notice}</span>}
      </div>
    </div>
  );
}
