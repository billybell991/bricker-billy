import { useState, useEffect, useRef, useCallback } from "react";

const PUSH_DELAY_MS = 1500;

/**
 * A JSON list kept in localStorage and, when a GitHub token is connected, pushed (debounced) to a file in the repo.
 * A "dirty" flag means local edits haven't reached GitHub yet, so local wins over the remote copy on the next load.
 *
 * config: { localKey, dirtyKey, publicFile (path under the site, e.g. "used_parts.json"), sanitize(data) -> list,
 *           fetchRemote(token) -> {unauthorized}|{list}|null, persist(list, token) -> {pushed, error, unauthorized} }
 */
export function useSyncedList({ localKey, dirtyKey, publicFile, sanitize, fetchRemote, persist, token, onUnauthorized }) {
  const [list, setList] = useState(() => {
    try {
      return sanitize(JSON.parse(localStorage.getItem(localKey) || "[]"));
    } catch {
      return [];
    }
  });
  const [status, setStatus] = useState({ kind: "idle", msg: "" });
  const listRef = useRef(list);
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
    const snapshot = listRef.current;
    setStatus({ kind: "saving", msg: "Saving to GitHub…" });
    const result = await persistRef.current(snapshot, tokenRef.current);
    if (result?.pushed) {
      // Edits made while this push was in flight still need their own push.
      if (listRef.current === snapshot) localStorage.removeItem(dirtyKey);
      setStatus({ kind: "saved", msg: "Saved to GitHub." });
    } else if (result?.unauthorized) {
      onUnauthorizedRef.current?.();
      setStatus({ kind: "error", msg: result.error });
    } else {
      setStatus({ kind: "error", msg: `${result?.error || "GitHub push failed."} Kept on this device; will retry on next edit.` });
    }
  }, [dirtyKey]);

  const schedulePush = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(push, PUSH_DELAY_MS);
  }, [push]);

  const commit = useCallback(
    (next) => {
      listRef.current = next;
      setList(next);
      localStorage.setItem(localKey, JSON.stringify(next));
      localStorage.setItem(dirtyKey, "true");
      schedulePush();
    },
    [localKey, dirtyKey, schedulePush]
  );

  const update = useCallback((fn) => commit(fn(listRef.current)), [commit]);

  useEffect(() => {
    let cancelled = false;
    if (localStorage.getItem(dirtyKey) === "true") {
      if (token) schedulePush();
      return undefined;
    }
    (async () => {
      let remote = null;
      if (token) {
        const file = await fetchRemote(token);
        if (file?.unauthorized) {
          onUnauthorizedRef.current?.();
          return;
        }
        remote = file?.list ?? null;
      }
      if (remote === null) {
        try {
          const r = await fetch(`./${publicFile}?t=${Date.now()}`, { cache: "no-store" });
          if (r.ok) remote = sanitize(await r.json());
        } catch {
          // offline or file not published yet: keep the local copy
        }
      }
      if (cancelled || remote === null) return;
      if (localStorage.getItem(dirtyKey) === "true") return; // edited while loading
      listRef.current = remote;
      setList(remote);
      localStorage.setItem(localKey, JSON.stringify(remote));
    })();
    return () => {
      cancelled = true;
    };
    // sanitize/fetchRemote/publicFile are module-level constants per list; re-run only when the token changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, schedulePush]);

  return { list, update, status };
}
