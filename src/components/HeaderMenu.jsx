import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

/** A labelled button with a dropdown. items: { label, icon, onClick, hint, tone, hidden } or { divider: true } or { heading: "text" }. */
export function HeaderMenu({ label, icon, items, align = "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : !ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        className="flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-xs font-bold px-3 py-2 rounded-xl transition-colors"
      >
        {icon}
        {label}
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className={`absolute ${align === "left" ? "left-0" : "right-0"} mt-2 w-64 card p-1.5 z-50 shadow-2xl animate-fade-in`}>
          {items.filter((i) => !i.hidden).map((item, n) =>
            item.divider ? (
              <div key={n} className="my-1.5 border-t border-white/10" />
            ) : item.heading ? (
              <p key={n} className="px-3 py-1.5 text-[11px] text-slate-400 truncate">{item.heading}</p>
            ) : (
              <button
                key={n}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm transition-colors hover:bg-white/10 ${
                  item.tone === "good" ? "text-green-400" : item.tone === "danger" ? "text-red-300" : "text-slate-200"
                }`}
              >
                <span className="w-4 flex justify-center shrink-0">{item.icon}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{item.label}</span>
                  {item.hint && <span className="block text-[11px] text-slate-500 font-normal truncate">{item.hint}</span>}
                </span>
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
