import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { FileUp, Printer, RotateCw, X } from "lucide-react";
import logoUrl from "../assets/bricker-billy-logo.png";

GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

const LABEL_WIDTH = 288;
const LABEL_HEIGHT = 432;
const LABEL_ASPECT = LABEL_WIDTH / LABEL_HEIGHT;
const MAX_PDF_SIZE = 50 * 1024 * 1024;
const CROP_HANDLES = [
  { position: "nw", className: "left-0 top-0 cursor-nwse-resize" },
  { position: "ne", className: "right-0 top-0 cursor-nesw-resize" },
  { position: "sw", className: "left-0 bottom-0 cursor-nesw-resize" },
  { position: "se", className: "right-0 bottom-0 cursor-nwse-resize" },
];

// Address label border geometry in SVG units: the 600 × 400 viewBox spans the 150 × 100 mm label (1 unit = 0.25 mm).
const BRICK_LENGTH = 44;
const BRICK_DEPTH = 22;
const BRICK_GAP = 4;
// Keeps the outward-facing studs clear of the thermal printer's unprintable edge.
const BRICK_INSET = 10;
const ADDRESS_MAX_PT = 24;
const ADDRESS_MIN_PT = 12;

function brickOffsets(span) {
  const count = Math.floor((span + BRICK_GAP) / (BRICK_LENGTH + BRICK_GAP));
  const used = count * BRICK_LENGTH + (count - 1) * BRICK_GAP;
  return Array.from({ length: count }, (_, i) => (span - used) / 2 + i * (BRICK_LENGTH + BRICK_GAP));
}

// Each brick is drawn studs-up at the origin, then rotated so its studs face outward.
const BRICK_TRANSFORMS = (() => {
  const far = BRICK_INSET + BRICK_DEPTH + BRICK_GAP;
  const transforms = [];
  for (const x of brickOffsets(600)) {
    transforms.push(`translate(${x} ${BRICK_INSET})`);
    transforms.push(`translate(${x + BRICK_LENGTH} ${400 - BRICK_INSET}) rotate(180)`);
  }
  for (const y of brickOffsets(400 - 2 * far)) {
    transforms.push(`translate(${BRICK_INSET} ${far + y + BRICK_LENGTH}) rotate(-90)`);
    transforms.push(`translate(${600 - BRICK_INSET} ${far + y}) rotate(90)`);
  }
  return transforms;
})();

function BrickBorder() {
  return (
    <svg className="shipping-label-border" viewBox="0 0 600 400" aria-hidden="true">
      <g fill="white" stroke="black" strokeWidth="2.5" strokeLinejoin="round">
        {BRICK_TRANSFORMS.map((transform) => (
          <g key={transform} transform={transform}>
            <rect x="7" y="1.5" width="11" height="6" rx="1.5" />
            <rect x="26" y="1.5" width="11" height="6" rx="1.5" />
            <rect x="1.5" y="6" width="41" height="14.5" rx="2" />
          </g>
        ))}
      </g>
    </svg>
  );
}

function AddressLabel({ lines, orderNumber }) {
  const labelRef = useRef(null);
  const textRef = useRef(null);
  const linesKey = lines.join("\n");

  // Shrink the address until it fits inside the brick border.
  useLayoutEffect(() => {
    const label = labelRef.current;
    const text = textRef.current;
    if (!label || !text) return;
    const style = getComputedStyle(label);
    const available = label.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    let size = ADDRESS_MAX_PT;
    label.style.setProperty("--address-size", `${size}pt`);
    while (size > ADDRESS_MIN_PT && text.offsetHeight > available) {
      size -= 1;
      label.style.setProperty("--address-size", `${size}pt`);
    }
  }, [linesKey, orderNumber]);

  return (
    <div className="shipping-label" ref={labelRef}>
      <BrickBorder />
      <img className="shipping-label-logo" src={logoUrl} alt="Bricker Billy LEGO Store" />
      <div className="shipping-label-text" ref={textRef}>
        <div className="shipping-address-lines">
          {lines.map((line, index) => (
            <p key={`${index}-${line}`}>{line}</p>
          ))}
          {lines.length === 0 && <p className="text-gray-400">Address preview</p>}
        </div>
        {orderNumber && <p className="shipping-order-line">BrickLink Order #{orderNumber}</p>}
      </div>
    </div>
  );
}

function makeInitialCrop(width, height) {
  const cropHeight = Math.min(height * 0.6, width / LABEL_ASPECT);
  const cropWidth = cropHeight * LABEL_ASPECT;
  return {
    x: (width - cropWidth) / 2,
    y: (height - cropHeight) / 2,
    width: cropWidth,
    height: cropHeight,
  };
}

function getPageLayout(page, rotation) {
  const viewport = page.getViewport({ scale: 1, rotation });
  const scale = Math.min(1.5, 560 / viewport.width, 600 / viewport.height);
  return {
    width: viewport.width * scale,
    height: viewport.height * scale,
    scale,
    rotation,
  };
}

function cropFromDrag(start, current, pageSize) {
  const directionX = current.x < start.x ? -1 : 1;
  const directionY = current.y < start.y ? -1 : 1;
  const maxWidth = Math.min(
    directionX < 0 ? start.x : pageSize.width - start.x,
    (directionY < 0 ? start.y : pageSize.height - start.y) * LABEL_ASPECT
  );
  const width = Math.min(
    Math.abs(current.x - start.x),
    Math.abs(current.y - start.y) * LABEL_ASPECT,
    maxWidth
  );
  if (width < 12) return null;

  const height = width / LABEL_ASPECT;
  return {
    x: directionX < 0 ? start.x - width : start.x,
    y: directionY < 0 ? start.y - height : start.y,
    width,
    height,
  };
}

export function ShippingLabelsModal({ onClose }) {
  const [activeTab, setActiveTab] = useState("address");
  const [address, setAddress] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [pdfPage, setPdfPage] = useState(null);
  const [pageSize, setPageSize] = useState(null);
  const [crop, setCrop] = useState(null);
  const [interacting, setInteracting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef(null);
  const printCanvasRef = useRef(null);
  const pdfDocumentRef = useRef(null);
  const loadRequestRef = useRef(0);
  const cropInteractionRef = useRef(null);
  const cropSurfaceRef = useRef(null);

  useEffect(() => {
    if (!pdfPage || !pageSize || !canvasRef.current) return undefined;

    const canvas = canvasRef.current;
    const viewport = pdfPage.getViewport({ scale: pageSize.scale, rotation: pageSize.rotation });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const task = pdfPage.render({ canvasContext: canvas.getContext("2d"), viewport });
    task.promise.catch((renderError) => {
      if (renderError.name !== "RenderingCancelledException") {
        setError(`Could not preview this PDF: ${renderError.message}`);
      }
    });
    return () => task.cancel();
  }, [pdfPage, pageSize]);

  useEffect(() => () => {
    loadRequestRef.current += 1;
    pdfDocumentRef.current?.destroy();
    pdfDocumentRef.current = null;
  }, []);

  const loadPdf = async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    const requestId = ++loadRequestRef.current;
    pdfDocumentRef.current?.destroy();
    pdfDocumentRef.current = null;
    setError("");
    setPdfPage(null);
    setPageSize(null);
    setCrop(null);
    setFileName("");
    setLoading(false);
    if (file.size > MAX_PDF_SIZE) {
      setError("This PDF is over 50 MB. Choose a smaller file.");
      return;
    }

    setLoading(true);
    let openedDocument = null;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      openedDocument = await getDocument({ data: bytes.slice() }).promise;
      if (requestId !== loadRequestRef.current) {
        openedDocument.destroy();
        return;
      }
      const page = await openedDocument.getPage(1);
      if (requestId !== loadRequestRef.current) {
        openedDocument.destroy();
        return;
      }
      const nextPageSize = getPageLayout(page, page.rotate);
      pdfDocumentRef.current = openedDocument;
      openedDocument = null;
      setPdfPage(page);
      setPageSize(nextPageSize);
      setCrop(makeInitialCrop(nextPageSize.width, nextPageSize.height));
      setFileName(file.name);
    } catch (loadError) {
      openedDocument?.destroy();
      if (requestId === loadRequestRef.current) {
        setError(`Could not open this PDF: ${loadError.message}`);
      }
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false);
    }
  };

  const pointOnPage = (event) => {
    const bounds = cropSurfaceRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(pageSize.width, (event.clientX - bounds.left) * pageSize.width / bounds.width)),
      y: Math.max(0, Math.min(pageSize.height, (event.clientY - bounds.top) * pageSize.height / bounds.height)),
    };
  };

  const startCrop = (event) => {
    if (!pageSize || !crop) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const handle = event.target.closest("[data-crop-handle]")?.dataset.cropHandle;
    const inCrop = event.target.closest("[data-crop-selection]");
    cropInteractionRef.current = {
      mode: handle ? "resize" : inCrop ? "move" : "draw",
      handle,
      start: pointOnPage(event),
      crop: { ...crop },
    };
    setInteracting(true);
  };

  const updateCrop = (event) => {
    const interaction = cropInteractionRef.current;
    if (!interacting || !interaction || !pageSize) return;
    const current = pointOnPage(event);
    if (interaction.mode === "draw") {
      const nextCrop = cropFromDrag(interaction.start, current, pageSize);
      if (nextCrop) setCrop(nextCrop);
      return;
    }

    if (interaction.mode === "move") {
      setCrop({
        ...interaction.crop,
        x: Math.max(0, Math.min(
          pageSize.width - interaction.crop.width,
          interaction.crop.x + current.x - interaction.start.x
        )),
        y: Math.max(0, Math.min(
          pageSize.height - interaction.crop.height,
          interaction.crop.y + current.y - interaction.start.y
        )),
      });
      return;
    }

    const { crop: original, handle } = interaction;
    const directionX = handle.includes("w") ? -1 : 1;
    const directionY = handle.includes("n") ? -1 : 1;
    const anchorX = directionX < 0 ? original.x + original.width : original.x;
    const anchorY = directionY < 0 ? original.y + original.height : original.y;
    const maxWidth = Math.min(
      directionX < 0 ? anchorX : pageSize.width - anchorX,
      (directionY < 0 ? anchorY : pageSize.height - anchorY) * LABEL_ASPECT
    );
    const width = Math.min(
      Math.abs(current.x - anchorX),
      Math.abs(current.y - anchorY) * LABEL_ASPECT,
      maxWidth
    );
    if (width < 12) return;
    const height = width / LABEL_ASPECT;
    setCrop({
      x: directionX < 0 ? anchorX - width : anchorX,
      y: directionY < 0 ? anchorY - height : anchorY,
      width,
      height,
    });
  };

  const finishCrop = () => {
    setInteracting(false);
    cropInteractionRef.current = null;
  };

  const rotatePage = () => {
    if (!pdfPage || !pageSize) return;
    const nextRotation = (pageSize.rotation + 90) % 360;
    const nextPageSize = getPageLayout(pdfPage, nextRotation);
    setPageSize(nextPageSize);
    setCrop(makeInitialCrop(nextPageSize.width, nextPageSize.height));
  };

  const printCroppedLabel = async () => {
    if (!pdfPage || !pageSize || !crop || !printCanvasRef.current) return;
    setSaving(true);
    setError("");
    try {
      const canvas = printCanvasRef.current;
      canvas.width = 1200;
      canvas.height = 1800;
      // Scale so the crop box (in PDF points) exactly fills the label canvas, whatever its size.
      const outputScale = canvas.width / (crop.width / pageSize.scale);
      const viewport = pdfPage.getViewport({ scale: outputScale, rotation: pageSize.rotation });
      const task = pdfPage.render({
        canvasContext: canvas.getContext("2d"),
        viewport,
        transform: [
          1,
          0,
          0,
          1,
          -crop.x / pageSize.scale * outputScale,
          -crop.y / pageSize.scale * outputScale,
        ],
      });
      await task.promise;
      window.print();
    } catch (printError) {
      setError(`Could not prepare the cropped label for printing: ${printError.message}`);
    } finally {
      setSaving(false);
    }
  };

  const addressLines = address.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const addressLabel = <AddressLabel lines={addressLines} orderNumber={orderNumber.trim()} />;

  // Printing happens from a sibling of the app root so the dashboard can be removed from the print layout entirely.
  const printRoot = createPortal(
    <div className="shipping-label-print-root" aria-hidden="true">
      <style>{`@page { size: ${activeTab === "address" ? "150mm 100mm" : "100mm 150mm"}; margin: 0; }`}</style>
      {activeTab === "address" ? (
        addressLabel
      ) : (
        <canvas ref={printCanvasRef} className="shipping-label-pdf-print" />
      )}
    </div>,
    document.body
  );

  return (
    <>
    {printRoot}
    <div
      className="shipping-label-modal fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="card w-full max-w-4xl max-h-[92vh] overflow-y-auto animate-fade-in">
        <div className="shipping-label-controls flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="text-lg font-black text-white">Shipping Labels</h2>
            <p className="text-xs text-slate-400">Labels are 4 × 6 (100 × 150 mm): address labels print landscape; shipping PDFs are cropped portrait.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close shipping labels">
            <X size={18} />
          </button>
        </div>

        <div className="shipping-label-controls flex gap-2 px-6 pt-5">
          <button
            onClick={() => setActiveTab("address")}
            className={`px-4 py-2 rounded-lg text-sm font-bold ${activeTab === "address" ? "bg-lego-blue text-white" : "bg-white/5 text-slate-400"}`}
          >
            Address label
          </button>
          <button
            onClick={() => setActiveTab("pdf")}
            className={`px-4 py-2 rounded-lg text-sm font-bold ${activeTab === "pdf" ? "bg-lego-blue text-white" : "bg-white/5 text-slate-400"}`}
          >
            Crop shipping PDF
          </button>
        </div>

        {activeTab === "address" ? (
          <div className="grid md:grid-cols-2 gap-6 p-6">
            <div className="shipping-label-controls space-y-4">
              <div>
                <label htmlFor="shipping-order-number" className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  BrickLink order number (optional)
                </label>
                <input
                  id="shipping-order-number"
                  value={orderNumber}
                  onChange={(event) => setOrderNumber(event.target.value)}
                  placeholder="e.g. 123456"
                  className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue"
                />
              </div>
              <div>
                <label htmlFor="shipping-address" className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  Recipient and address
                </label>
                <textarea
                  id="shipping-address"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder={"Paste the recipient and address here, one line per field"}
                  rows={7}
                  className="w-full bg-lego-accent/30 border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue resize-y"
                />
              </div>
              <p className="text-xs text-slate-500">The address label is landscape. Choose 100 × 150 mm paper in your printer settings.</p>
            </div>

            <div className="flex flex-col items-center gap-4">
              <div className="shipping-label-preview shadow-xl" aria-label="150 by 100 millimetre landscape address label preview">
                {addressLabel}
              </div>
              <button
                onClick={() => window.print()}
                disabled={!addressLines.length}
                className="shipping-label-controls flex items-center justify-center gap-2 bg-lego-blue hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold px-5 py-3 rounded-xl"
              >
                <Printer size={16} />
                Print address label
              </button>
            </div>
          </div>
        ) : (
          <div className="p-6">
            <div className="shipping-label-controls flex flex-wrap items-center gap-3 mb-4">
              <label className="inline-flex items-center gap-2 bg-lego-blue hover:bg-blue-600 text-white text-sm font-bold px-4 py-2.5 rounded-xl cursor-pointer">
                <FileUp size={16} />
                Choose shipping PDF
                <input type="file" accept="application/pdf,.pdf" onChange={loadPdf} className="sr-only" />
              </label>
              {fileName && <span className="text-xs text-slate-400 truncate max-w-xs">{fileName} · first page</span>}
              {pdfPage && pageSize && (
                <>
                  <span className="text-xs text-slate-400">
                    {pageSize.width > pageSize.height ? "Landscape" : "Portrait"} · {pageSize.rotation}°
                  </span>
                  <button
                    type="button"
                    onClick={rotatePage}
                    className="inline-flex items-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-sm font-bold px-4 py-2.5 rounded-xl"
                    aria-label="Rotate PDF clockwise 90 degrees"
                    title={`Current rotation: ${pageSize.rotation}°`}
                  >
                    <RotateCw size={15} />
                    Rotate 90°
                  </button>
                </>
              )}
              {crop && (
                <button
                  onClick={printCroppedLabel}
                  disabled={saving}
                  className="inline-flex items-center gap-2 bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white text-sm font-bold px-4 py-2.5 rounded-xl"
                >
                  <Printer size={15} />
                  {saving ? "Preparing label…" : "Print cropped label"}
                </button>
              )}
            </div>
            <p className="shipping-label-controls text-xs text-slate-500 mb-4">
              Drag the crop box to move it; drag a corner to resize. Rotate the page if needed. The selection is fitted to 100 × 150 mm when printed.
            </p>
            {loading && <p className="text-sm text-slate-400 py-8 text-center">Opening PDF…</p>}
            {!loading && !pdfPage && !error && (
              <div className="border border-dashed border-white/15 rounded-xl py-12 text-center text-sm text-slate-500">
                Select a PDF to preview and crop it.
              </div>
            )}
            {pdfPage && pageSize && crop && (
              <div className="flex justify-center overflow-auto">
                <div
                  ref={cropSurfaceRef}
                  className={`relative select-none touch-none ${interacting ? "cursor-grabbing" : "cursor-crosshair"}`}
                  style={{ width: `${pageSize.width}px`, maxWidth: "100%", aspectRatio: `${pageSize.width} / ${pageSize.height}` }}
                  onPointerDown={startCrop}
                  onPointerMove={updateCrop}
                  onPointerUp={finishCrop}
                  onPointerCancel={finishCrop}
                >
                  <canvas ref={canvasRef} className="block w-full h-full rounded-lg" />
                  <div
                    data-crop-selection
                    className="absolute border-2 border-lego-yellow bg-lego-yellow/10 cursor-move touch-none"
                    style={{
                      left: `${crop.x / pageSize.width * 100}%`,
                      top: `${crop.y / pageSize.height * 100}%`,
                      width: `${crop.width / pageSize.width * 100}%`,
                      height: `${crop.height / pageSize.height * 100}%`,
                    }}
                  >
                    {CROP_HANDLES.map(({ position, className }) => (
                      <span
                        key={position}
                        data-crop-handle={position}
                        className={`absolute w-3 h-3 rounded-full bg-lego-yellow border border-white shadow ${className}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
            {error && <p role="alert" className="mt-4 text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg p-3">{error}</p>}
          </div>
        )}
      </div>
    </div>
    </>
  );
}
