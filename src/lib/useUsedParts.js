import { useState, useEffect, useRef, useCallback } from "react";
import {
  USED_PARTS_LOCAL_KEY,
  USED_PARTS_DIRTY_KEY,
  fetchUsedPartsFile,
  sanitizeUsedSets,
} from "./usedParts.js";

const PUSH_DELAY_MS = 1500;

function loadLocal() {
  try {
    return sanitizeUsedSets(JSON.parse(localStorage.getItem(USED_PARTS_LOCAL_KEY) || "[]"));
  } catch {
    return [];
  }
}

// Used-set parts state. localStorage keeps edits safe on this device; with a GitHub token they are also
// pushed (debounced) to public/used_parts.json. A "dirty" flag means local edits haven't reached GitHub
// yet, so local wins over the remote copy on the next load.
export function useUsedParts({ token, persist, onUnauthorized }) {
  const [sets, setSets] = useState(loadLocal);
  const [status, setStatus] = useState({ kind: "idle", msg: "" });
  const setsRef = useRef(sets);
  const tokenRef = useRef(token);
  const timerRef = useRef(null);
  const persistRef = useRef(persist);
  const onUnauthorizedRef = useRef(onUnauthorized);
  tokenRef.current = token;
  persistRef.current = persist;
  onUnauthorizedRef.current = onUnauthorized;

  const push = useCallback(async () => {
    timerRef.current = null;
    if (!tokenRef.current) {
      setStatus({ kind: "local", msg: "Saved on this device only. Connect GitHub to sync." });
      return;
    }
    const snapshot = setsRef.current;
    setStatus({ kind: "saving", msg: "Saving to GitHub…" });
    const result = await persistRef.current(snapshot, tokenRef.current);
    if (result?.pushed) {
      // Edits made while this push was in flight still need their own push.
      if (setsRef.current === snapshot) localStorage.removeItem(USED_PARTS_DIRTY_KEY);
      setStatus({ kind: "saved", msg: "Saved to GitHub." });
    } else if (result?.unauthorized) {
      onUnauthorizedRef.current?.();
      setStatus({ kind: "error", msg: result.error });
    } else {
      setStatus({ kind: "error", msg: `${result?.error || "GitHub push failed."} Kept on this device; will retry on next edit.` });
    }
  }, []);

  const schedulePush = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(push, PUSH_DELAY_MS);
  }, [push]);

  const commit = useCallback(
    (next) => {
      setsRef.current = next;
      setSets(next);
      localStorage.setItem(USED_PARTS_LOCAL_KEY, JSON.stringify(next));
      localStorage.setItem(USED_PARTS_DIRTY_KEY, "true");
      schedulePush();
    },
    [schedulePush]
  );

  const update = useCallback((fn) => commit(fn(setsRef.current)), [commit]);

  useEffect(() => {
    let cancelled = false;
    const dirty = localStorage.getItem(USED_PARTS_DIRTY_KEY) === "true";
    if (dirty) {
      if (token) schedulePush();
      return undefined;
    }
    (async () => {
      let remote = null;
      if (token) {
        const file = await fetchUsedPartsFile(token);
        if (file?.unauthorized) {
          onUnauthorizedRef.current?.();
          return;
        }
        remote = file?.sets ?? null;
      }
      if (remote === null) {
        try {
          const r = await fetch(`./used_parts.json?t=${Date.now()}`, { cache: "no-store" });
          if (r.ok) remote = sanitizeUsedSets(await r.json());
        } catch {
          // offline or file not published yet: keep the local copy
        }
      }
      if (cancelled || remote === null) return;
      if (localStorage.getItem(USED_PARTS_DIRTY_KEY) === "true") return; // edited while loading
      setsRef.current = remote;
      setSets(remote);
      localStorage.setItem(USED_PARTS_LOCAL_KEY, JSON.stringify(remote));
    })();
    return () => {
      cancelled = true;
    };
  }, [token, schedulePush]);

  return { sets, update, status };
}
