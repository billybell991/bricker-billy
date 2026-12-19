import { useCallback, useState } from "react";

const KEY = "stamp_stock";

// Permanent stamps are counted at the booklet rate ($1.24) so a combination is never short.
export const DEFAULT_STAMPS = [
  { id: "permanent", label: "Permanent (booklet)", cents: 124, qty: 50 },
  { id: "oversize", label: "Oversize rate", cents: 261, qty: 30 },
  { id: "c130", label: "$1.30 stamp", cents: 130, qty: 0 },
  { id: "c5", label: "5¢ stamp", cents: 5, qty: 0 },
];

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(saved) && saved.length) {
      return saved
        .filter((s) => s && typeof s.id === "string")
        .map((s) => ({ id: s.id, label: String(s.label || "Stamp"), cents: Math.max(0, Math.round(Number(s.cents)) || 0), qty: Math.max(0, Math.floor(Number(s.qty)) || 0) }));
    }
  } catch {
    // fall through to the defaults
  }
  return DEFAULT_STAMPS;
}

/** Stamps on hand, kept in this browser's localStorage. */
export function useStampStock() {
  const [stamps, setStamps] = useState(load);

  const save = useCallback((next) => {
    setStamps(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  }, []);

  const update = useCallback((id, patch) => save(stamps.map((s) => (s.id === id ? { ...s, ...patch } : s))), [stamps, save]);
  const add = useCallback((label, cents) => save([...stamps, { id: `custom-${Date.now()}`, label: label || "Stamp", cents, qty: 0 }]), [stamps, save]);
  const remove = useCallback((id) => save(stamps.filter((s) => s.id !== id)), [stamps, save]);
  const use = useCallback(
    (picks) => save(stamps.map((s) => ({ ...s, qty: Math.max(0, s.qty - (picks.find((p) => p.id === s.id)?.count || 0)) }))),
    [stamps, save]
  );

  return { stamps, update, add, remove, use };
}
