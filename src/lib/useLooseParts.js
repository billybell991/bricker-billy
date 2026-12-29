import { useCallback, useEffect, useRef, useState } from "react";
import { LOOSE_DIRTY_KEY, LOOSE_LOCAL_KEY, LOOSE_REMOVED_KEY, mergeLooseParts, sanitizeLooseParts } from "./looseParts.js";

// Loose parts stock, shared across devices through /api/loose-parts. A copy stays in localStorage so the list shows
// instantly and survives being offline; the "dirty" flag marks edits the server hasn't got yet.

const API = "/api/loose-parts";
const SAVE_DELAY_MS = 5000; // each save costs Cloudflare KV writes (daily free limit is 1,000)

const readJson = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key) || "") ?? fallback;
  } catch {
    return fallback;
  }
};

async function getRemote() {
  const resp = await fetch(API, { cache: "no-store" });
  if (!resp.ok) throw new Error(`Couldn't load loose parts (${resp.status}).`);
  const body = await resp.json();
  return { version: Number(body.version) || 0, list: Array.isArray(body.list) ? sanitizeLooseParts(body.list) : null };
}

async function putRemote(list, baseVersion) {
  const resp = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ list, baseVersion }) });
  const body = await resp.json().catch(() => ({}));
  if (resp.status === 409) return { conflict: true, version: Number(body.version) || 0, list: sanitizeLooseParts(body.list || []) };
  if (!resp.ok) throw new Error(body.error || `Saving failed (${resp.status}).`);
  return { version: Number(body.version) };
}

export function useLooseParts() {
  const [list, setList] = useState(() => sanitizeLooseParts(readJson(LOOSE_LOCAL_KEY, [])));
  const [status, setStatus] = useState({ kind: "idle", msg: "" });
  const listRef = useRef(list);
  const versionRef = useRef(null); // null until the server copy has been read
  const timerRef = useRef(null);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);

  const adopt = useCallback((next) => {
    listRef.current = next;
    setList(next);
    localStorage.setItem(LOOSE_LOCAL_KEY, JSON.stringify(next));
  }, []);

  const save = useCallback(async () => {
    timerRef.current = null;
    if (versionRef.current === null) return; // load() saves once it knows the server's version
    if (savingRef.current) {
      pendingRef.current = true;
      return;
    }
    savingRef.current = true;
    setStatus({ kind: "saving", msg: "Saving…" });
    try {
      let saved = false;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const snapshot = listRef.current;
        const result = await putRemote(snapshot, versionRef.current);
        versionRef.current = result.version;
        if (result.conflict) {
          adopt(mergeLooseParts(result.list, listRef.current, readJson(LOOSE_REMOVED_KEY, [])));
          continue;
        }
        saved = true;
        if (listRef.current === snapshot) {
          localStorage.removeItem(LOOSE_DIRTY_KEY);
          localStorage.removeItem(LOOSE_REMOVED_KEY);
        }
      }
      setStatus(saved ? { kind: "saved", msg: "Saved. Shows on all your devices." } : { kind: "error", msg: "Another device keeps changing the list. Will retry on the next change." });
    } catch (e) {
      setStatus({ kind: "error", msg: `${e.message} Kept on this device; will retry on the next change.` });
    } finally {
      savingRef.current = false;
      if (pendingRef.current) {
        pendingRef.current = false;
        save();
      }
    }
  }, [adopt]);

  const load = useCallback(async () => {
    try {
      const remote = await getRemote();
      if (savingRef.current || timerRef.current) return; // an edit is on its way; it will reconcile itself
      versionRef.current = remote.version;
      const dirty = localStorage.getItem(LOOSE_DIRTY_KEY) === "true";
      if (remote.list === null) {
        // Nothing shared yet: whatever this device has becomes the shared list.
        if (listRef.current.length) {
          localStorage.setItem(LOOSE_DIRTY_KEY, "true");
          save();
        }
      } else if (dirty) {
        adopt(mergeLooseParts(remote.list, listRef.current, readJson(LOOSE_REMOVED_KEY, [])));
        save();
      } else {
        adopt(remote.list);
      }
    } catch (e) {
      setStatus({ kind: "error", msg: `${e.message} Showing this device's copy.` });
    }
  }, [adopt, save]);

  const update = useCallback(
    (fn) => {
      const prev = listRef.current;
      const next = fn(prev);
      const kept = new Set(next.map((l) => l.id));
      const removed = prev.filter((l) => !kept.has(l.id)).map((l) => l.id);
      if (removed.length) localStorage.setItem(LOOSE_REMOVED_KEY, JSON.stringify([...readJson(LOOSE_REMOVED_KEY, []), ...removed]));
      adopt(next);
      localStorage.setItem(LOOSE_DIRTY_KEY, "true");
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(save, SAVE_DELAY_MS);
    },
    [adopt, save]
  );

  useEffect(() => {
    load();
    // Coming back to the tab (e.g. after adding parts on the phone) picks up the other device's changes.
    // Leaving the tab saves any waiting edit right away instead of waiting out the delay.
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
      else if (timerRef.current) {
        clearTimeout(timerRef.current);
        save();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, save]);

  return { stock: list, update, status };
}
