import { useEffect, useMemo, useState } from "react";
import { X, Copy, Check, Loader2 } from "lucide-react";
import { stockKey, useStoreInventory } from "../lib/storeInventory.jsx";
import { fetchWeights } from "../lib/orderWeight.js";
import { LinkChips, MESSAGES_URL, catalogUrl, storeLotLinks } from "../lib/links.jsx";
import { inputCls, labelCls } from "./usedPartsShared.jsx";
import { DecimalField } from "./NumberFields.jsx";

const TEMPLATES = {
  shipping: {
    label: "Shipping question",
    text: ({ name, setLine, stock, ship, dest }) =>
      `Hi${name ? ` ${name}` : ""},\n\nThanks for asking about ${setLine}. ${stock}\n\n${
        ship ? `Shipping${dest ? ` to ${dest}` : ""} would be $${ship} CAD, tracked.` : `I'll work out shipping${dest ? ` to ${dest}` : ""} and get back to you.`
      }\n\nLet me know if you'd like it and I'll send you an invoice.\n\nThanks,\nBill`,
  },
  available: {
    label: "Is it still available?",
    text: ({ name, setLine, stock }) => `Hi${name ? ` ${name}` : ""},\n\n${stock}\n\nIt's ${setLine}. Let me know if you'd like it.\n\nThanks,\nBill`,
  },
  combine: {
    label: "Combine shipping",
    text: ({ name }) =>
      `Hi${name ? ` ${name}` : ""},\n\nYes, I can combine your items into one shipment. Add everything to your cart, then send me a message and I'll send you a single invoice with the shipping worked out.\n\nThanks,\nBill`,
  },
};

const kg = (g) => (g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${Math.round(g)} g`);

// Quick replies for BrickLink buyer questions. BrickLink has no way for other apps to read or send site messages, so this
// gathers the facts (your stock, the lot link, catalog weight), drafts the reply, and you paste it into BrickLink.
export function MessageHelperModal({ sets, onClose }) {
  const [setNo, setSetNo] = useState("");
  const [name, setName] = useState("");
  const [ship, setShip] = useState("");
  const [dest, setDest] = useState("");
  const [template, setTemplate] = useState("shipping");
  const [text, setText] = useState("");
  const [edited, setEdited] = useState(false);
  const [copied, setCopied] = useState(false);
  const [weight, setWeight] = useState(null); // grams, or false when unknown
  const store = useStoreInventory();

  const no = setNo.trim().replace(/^#/, "");
  const itemNo = no && /^\d+(-\d+)?$/.test(no) ? (/-\d+$/.test(no) ? no : `${no}-1`) : "";
  const mine = useMemo(() => (itemNo ? sets.find((s) => (s.set_id || s.set_number) === itemNo || s.set_number === no) : null), [sets, itemNo, no]);
  const have = itemNo ? store.inventory?.items?.[stockKey({ type: "S", item_no: itemNo, color_id: 0 })] : null;

  useEffect(() => {
    setWeight(null);
    if (!itemNo) return undefined;
    let alive = true;
    fetchWeights([{ type: "SET", item_no: itemNo }])
      .then((w) => alive && setWeight(w[`S|${itemNo}`] || false))
      .catch(() => alive && setWeight(false));
    return () => {
      alive = false;
    };
  }, [itemNo]);

  const setLine = mine ? `${mine.name} (#${mine.set_number})` : itemNo ? `set ${itemNo}` : "that set";
  const stock = have
    ? `I have ${[have.N && `${have.N} new`, have.U && `${have.U} used`].filter(Boolean).join(" and ")} in my BrickLink store.`
    : mine
    ? `I have it${mine.condition === "used" ? " used" : " new"}.`
    : "I'll check my stock and confirm.";
  const draft = TEMPLATES[template].text({ name: name.trim(), setLine, stock, ship: String(ship).trim(), dest: dest.trim() });

  useEffect(() => {
    if (!edited) setText(draft);
  }, [draft, edited]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70 backdrop-blur-sm" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-2xl max-h-full flex flex-col animate-fade-in">
        <div className="flex items-start justify-between p-4 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Reply to a buyer</h2>
            <p className="text-xs text-slate-400 mt-0.5">Drafts a reply from your stock. Copy it, then paste it into BrickLink.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-white/60 hover:text-white bg-white/5 hover:bg-white/10 rounded-full p-1.5"><X size={16} /></button>
        </div>

        <div className="p-4 flex flex-col gap-3 overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Set number</label>
              <input className={`${inputCls} w-full font-mono`} value={setNo} onChange={(e) => setSetNo(e.target.value)} placeholder="e.g. 21028" autoFocus />
            </div>
            <div>
              <label className={labelCls}>Buyer's first name</label>
              <input className={`${inputCls} w-full`} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Shipping quote (CAD)</label>
              <DecimalField className={`${inputCls} w-full`} value={ship} onChange={setShip} placeholder="from Canada Post" />
            </div>
            <div>
              <label className={labelCls}>Ship to (optional)</label>
              <input className={`${inputCls} w-full`} value={dest} onChange={(e) => setDest(e.target.value)} placeholder="e.g. Halifax, NS" />
            </div>
          </div>

          {itemNo && (
            <div className="bg-white/5 border border-white/10 rounded-xl p-2.5 text-xs text-slate-300 flex flex-col gap-1.5">
              <p className="font-bold text-white">{mine ? mine.name : itemNo}</p>
              <p>
                {have ? `In your store: ${[have.N && `${have.N} new`, have.U && `${have.U} used`].filter(Boolean).join(", ")}` : store.loading ? "Checking your store…" : "Not in your store"}
                {" · "}
                {weight === null ? <><Loader2 size={11} className="inline animate-spin" /> weight…</> : weight ? `about ${kg(weight)} (catalog, without packaging)` : "no catalog weight"}
              </p>
              <LinkChips links={[...storeLotLinks(have), { label: "Catalog", href: catalogUrl({ type: "SET", item_no: itemNo }) }]} />
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {Object.entries(TEMPLATES).map(([id, t]) => (
              <button key={id} onClick={() => { setTemplate(id); setEdited(false); }} className={`text-xs font-bold px-2.5 py-1.5 rounded-lg border ${template === id ? "bg-lego-blue/80 border-lego-blue text-white" : "bg-white/5 border-white/10 text-slate-400 hover:text-white"}`}>
                {t.label}
              </button>
            ))}
          </div>

          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setEdited(true);
            }}
            rows={9}
            className={`${inputCls} w-full text-sm leading-relaxed`}
            aria-label="Draft reply"
          />

          <div className="flex gap-2">
            <button onClick={copy} className="flex-1 flex items-center justify-center gap-2 bg-green-600 hover:bg-green-500 text-white text-sm font-bold py-2.5 rounded-xl">
              {copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy reply</>}
            </button>
            <a href={MESSAGES_URL} target="_blank" rel="noopener noreferrer" className="flex-1 flex items-center justify-center bg-lego-blue hover:bg-blue-600 text-white text-sm font-bold py-2.5 rounded-xl">
              Open BrickLink messages
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
