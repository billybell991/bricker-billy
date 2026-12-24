import { useCallback, useEffect, useRef, useState } from "react";

// Hands-free paging: say "next" or "previous" and the list scrolls a screenful. Uses the browser's speech recognition
// (Chrome on Android and desktop; not Firefox). It needs the microphone, so it only listens while it's switched on.

const NEXT = ["next", "down", "forward", "page down", "next page", "more"];
const PREVIOUS = ["previous", "back", "up", "page up", "previous page", "last page", "go back"];
const TOP = ["top", "start", "beginning", "go to top"];
const BOTTOM = ["bottom", "end", "go to bottom"];

/** "Next." → "next", "go to top" → "top", anything else → null. Only the whole phrase counts, so ordinary talk doesn't scroll. */
export function voiceCommand(text) {
  const said = String(text || "").toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  if (NEXT.includes(said)) return "next";
  if (PREVIOUS.includes(said)) return "previous";
  if (TOP.includes(said)) return "top";
  if (BOTTOM.includes(said)) return "bottom";
  return null;
}

const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;
export const voiceSupported = !!Recognition;

/** The scrolling area to move: the one marked data-voice-scroll inside `rootRef`. */
export function scrollPage(root, command) {
  const el = root?.querySelector("[data-voice-scroll]");
  if (!el) return;
  const page = Math.max(120, el.clientHeight * 0.85);
  const to = { next: el.scrollTop + page, previous: el.scrollTop - page, top: 0, bottom: el.scrollHeight }[command];
  el.scrollTo({ top: to, behavior: "smooth" });
}

export function useVoicePaging(rootRef) {
  const [on, setOn] = useState(false);
  const [heard, setHeard] = useState("");
  const [error, setError] = useState("");
  const recRef = useRef(null);
  const wantedRef = useRef(false);

  const stop = useCallback(() => {
    wantedRef.current = false;
    setOn(false);
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recRef.current = null;
  }, []);

  const start = useCallback(() => {
    if (!Recognition) {
      setError("This browser can't do voice control. Use Chrome.");
      return;
    }
    setError("");
    wantedRef.current = true;
    setOn(true);
    const listen = () => {
      const rec = new Recognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";
      const done = new Set(); // results already acted on, so an interim "next" that later finalises doesn't scroll twice
      rec.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i];
          const text = result[0].transcript;
          setHeard(text.trim());
          const command = voiceCommand(text);
          if (command && !done.has(i)) {
            done.add(i);
            scrollPage(rootRef.current, command);
          }
        }
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setError("Allow the microphone for this site to use voice control.");
          stop();
        }
      };
      // The browser ends a session every so often; start another while voice control is still switched on.
      rec.onend = () => {
        if (wantedRef.current) setTimeout(() => wantedRef.current && listen(), 250);
      };
      recRef.current = rec;
      try {
        rec.start();
      } catch {
        /* already starting */
      }
    };
    listen();
  }, [rootRef, stop]);

  useEffect(() => stop, [stop]);

  return { on, heard, error, supported: voiceSupported, toggle: () => (on ? stop() : start()) };
}
