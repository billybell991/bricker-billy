import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { inputCls } from "./usedPartsShared.jsx";

// Phones don't show spinners on <input type="number"> and fight with values that are rewritten on every keystroke
// (clearing the box snaps it back to 1, a typed "." disappears). These fields keep what's being typed as text,
// open the numeric keypad, and only tidy the value up when you leave the field.

const stepBtn =
  "w-9 flex items-center justify-center border border-white/10 bg-lego-accent/30 text-slate-200 hover:bg-white/10 disabled:opacity-30 shrink-0";

/** Whole number with tap-friendly − / + buttons. onChange gets a number once what's typed is within min..max. */
export function IntField({ value, onChange, min = 0, max = 9999, disabled, height = "h-9", inputClassName = "text-white", ...rest }) {
  const [text, setText] = useState(String(value));
  const clamp = (n) => Math.min(max, Math.max(min, n));

  // Follow outside changes (a reset, a +/− tap) but leave a half-typed value such as "05" alone
  useEffect(() => {
    setText((t) => (t !== "" && Number(t) === value ? t : String(value)));
  }, [value]);

  const commit = (n) => {
    setText(String(n));
    if (n !== value) onChange(n);
  };

  const onType = (e) => {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
    setText(digits);
    if (digits === "") return;
    const n = parseInt(digits, 10);
    if (n >= min) onChange(Math.min(max, n));
  };

  return (
    <div className="flex items-stretch w-full">
      <button type="button" onClick={() => commit(clamp(value - 1))} disabled={disabled || value <= min} className={`${stepBtn} ${height} rounded-l-lg`} aria-label="One fewer">
        <Minus size={14} />
      </button>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={text}
        disabled={disabled}
        onChange={onType}
        onFocus={(e) => e.target.select()}
        onBlur={() => commit(clamp(parseInt(text, 10) || min))}
        className={`${height} flex-1 min-w-0 w-10 text-center text-sm font-bold bg-lego-accent/30 border-y border-white/10 px-1 focus:outline-none focus:ring-1 focus:ring-lego-blue disabled:opacity-50 ${inputClassName}`}
      />
      <button type="button" onClick={() => commit(clamp(value + 1))} disabled={disabled || value >= max} className={`${stepBtn} ${height} rounded-r-lg`} aria-label="One more">
        <Plus size={14} />
      </button>
    </div>
  );
}

/** Money / decimal amount. value is a number, string, or empty; onChange gets the typed text ("" when cleared). */
export function DecimalField({ value, onChange, className = inputCls, ...rest }) {
  const outside = value == null ? "" : String(value);
  const [text, setText] = useState(outside);

  useEffect(() => {
    setText((t) => (outside === "" ? "" : t !== "" && Number(t) === Number(outside) ? t : outside));
  }, [outside]);

  const onType = (e) => {
    const next = e.target.value.replace(",", ".");
    if (!/^\d*\.?\d*$/.test(next)) return;
    setText(next);
    onChange(next);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={onType}
      onFocus={(e) => e.target.select()}
      onBlur={() => Number.isNaN(Number(text)) && setText(outside)}
      className={className}
    />
  );
}
