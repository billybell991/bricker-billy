import { useState } from "react";
import { X, Trash2, Plus } from "lucide-react";
import { DecimalField, IntField } from "./NumberFields.jsx";
import { useStampStock } from "../lib/useStampStock.js";
import { money } from "../lib/postage.js";

const cellCls = "w-full bg-lego-accent/30 border border-white/10 text-white text-sm font-bold rounded-lg px-2 h-9 focus:outline-none focus:ring-1 focus:ring-lego-blue";

/** How many of each stamp is on hand. The postage calculator picks from these and can take them off. */
export function StampInventoryModal({ onClose }) {
  const { stamps, update, add, remove } = useStampStock();
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");

  const total = stamps.reduce((sum, s) => sum + s.cents * s.qty, 0);
  const count = stamps.reduce((sum, s) => sum + s.qty, 0);
  const cents = Math.round(Number(value) * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-2xl max-h-full flex flex-col animate-fade-in">
        <div className="flex items-center justify-between p-4 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Stamp inventory</h2>
            <p className="text-xs text-slate-400 mt-0.5">{count} stamps on hand, worth {money(total)}. Saved in this browser.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5">
            <X size={16} />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3 overflow-y-auto">
          <div className="grid grid-cols-[1fr_5rem_8rem_2rem] gap-2 text-[11px] font-bold text-slate-400 px-1">
            <span>Stamp</span>
            <span>Worth ($)</span>
            <span className="text-center">On hand</span>
            <span />
          </div>
          {stamps.map((s) => (
            <div key={s.id} className="grid grid-cols-[1fr_5rem_8rem_2rem] gap-2 items-center">
              <input value={s.label} onChange={(e) => update(s.id, { label: e.target.value })} aria-label="Stamp name" className={cellCls} />
              <DecimalField
                value={s.cents / 100}
                onChange={(t) => update(s.id, { cents: Math.round(Number(t) * 100) || 0 })}
                aria-label={`${s.label} value in dollars`}
                className={cellCls}
              />
              <IntField value={s.qty} onChange={(n) => update(s.id, { qty: n })} />
              <button onClick={() => remove(s.id)} aria-label={`Remove ${s.label}`} title="Remove this stamp type" className="text-slate-500 hover:text-red-300 flex justify-center">
                <Trash2 size={14} />
              </button>
            </div>
          ))}

          <form
            className="grid grid-cols-[1fr_5rem_auto] gap-2 items-center border-t border-white/10 pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!(cents > 0)) return;
              add(label.trim(), cents);
              setLabel("");
              setValue("");
            }}
          >
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Another stamp, e.g. Flag" className={cellCls} />
            <DecimalField value={value} onChange={setValue} placeholder="0.00" className={cellCls} />
            <button type="submit" disabled={!(cents > 0)} className="flex items-center gap-1 text-xs font-bold bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/10 text-slate-200 rounded-lg px-3 h-9">
              <Plus size={14} /> Add
            </button>
          </form>

          <p className="text-[11px] text-slate-500">
            Permanent stamps are counted at the booklet rate ($1.24), so a combination is never short. Change a value here if a stamp is worth something different.
          </p>
        </div>
      </div>
    </div>
  );
}
