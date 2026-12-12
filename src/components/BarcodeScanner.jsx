import { useEffect, useRef, useState } from "react";

const FORMATS = ["ean_13", "upc_a", "ean_8", "upc_e"];

// Chrome/Android has BarcodeDetector built in; iPhone Safari doesn't, so zxing (loaded only then) reads the frames.
async function makeReader() {
  if (typeof window !== "undefined" && "BarcodeDetector" in window) {
    const detector = new window.BarcodeDetector({ formats: FORMATS });
    return async (video) => (await detector.detect(video))[0]?.rawValue || null;
  }
  const { BrowserMultiFormatReader, DecodeHintType, BarcodeFormat, NotFoundException } = await import("@zxing/library");
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.UPC_A, BarcodeFormat.EAN_8, BarcodeFormat.UPC_E]]]);
  const reader = new BrowserMultiFormatReader(hints);
  return async (video) => {
    try {
      return reader.decode(video).getText();
    } catch (e) {
      if (e instanceof NotFoundException) return null;
      throw e;
    }
  };
}

/** Live rear-camera view that calls onScan(digits) once with the first barcode it reads. */
export function BarcodeScanner({ onScan, onError }) {
  const videoRef = useRef(null);
  const [starting, setStarting] = useState(true);
  const handlers = useRef({ onScan, onError });
  handlers.current = { onScan, onError };

  useEffect(() => {
    let stopped = false;
    let stream;
    let timer;

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't open the camera. Type the set number instead.");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        setStarting(false);
        const read = await makeReader();
        const tick = async () => {
          if (stopped) return;
          let value = null;
          try {
            if (video.readyState >= 2) value = await read(video);
          } catch {
            // a bad frame is not fatal: try the next one
          }
          if (stopped) return;
          if (value) {
            stopped = true;
            handlers.current.onScan(value);
          } else {
            timer = setTimeout(tick, 200);
          }
        };
        tick();
      } catch (e) {
        if (stopped) return;
        const denied = e?.name === "NotAllowedError";
        handlers.current.onError(denied ? "Camera permission was denied. Allow it in your browser settings, or type the set number." : e.message || "Couldn't start the camera.");
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="relative overflow-hidden rounded-xl bg-black aspect-[4/3]">
      <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
      <div className="absolute inset-x-[10%] top-1/2 -translate-y-1/2 h-0.5 bg-red-500/80 shadow-[0_0_8px_rgba(239,68,68,0.9)]" />
      <p className="absolute bottom-2 inset-x-0 text-center text-xs text-white/80 drop-shadow">
        {starting ? "Starting camera…" : "Line the barcode up with the red line"}
      </p>
    </div>
  );
}
