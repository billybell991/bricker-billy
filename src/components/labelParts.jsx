// The border drawn around printed labels, and the picker for choosing one. Every style is black-and-white line art on
// the label's 600 × 400 viewBox (1 unit = 0.25 mm of the 150 × 100 mm label) and stays within about 8 mm of the edge,
// clear of a thermal printer's unprintable margin and of the label text.

import { useId, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from "lucide-react";

const W = 600;
const H = 400;

/** Points around the label's rectangle at `inset`, about `step` apart, each with the unit normal pointing inward. */
function ringPoints(inset, step) {
  const x0 = inset, x1 = W - inset, y0 = inset, y1 = H - inset;
  const nx = Math.max(1, Math.round((x1 - x0) / step));
  const ny = Math.max(1, Math.round((y1 - y0) / step));
  const pts = [];
  for (let i = 0; i < nx; i++) pts.push({ x: x0 + ((x1 - x0) * i) / nx, y: y0, nx: 0, ny: 1 });
  for (let j = 0; j < ny; j++) pts.push({ x: x1, y: y0 + ((y1 - y0) * j) / ny, nx: -1, ny: 0 });
  for (let i = 0; i < nx; i++) pts.push({ x: x1 - ((x1 - x0) * i) / nx, y: y1, nx: 0, ny: -1 });
  for (let j = 0; j < ny; j++) pts.push({ x: x0, y: y1 - ((y1 - y0) * j) / ny, nx: 1, ny: 0 });
  return pts;
}

/** The band between two rectangles inset `a` and `b` from the edge, as an even-odd path. */
const ringPath = (a, b) =>
  `M${a} ${a}H${W - a}V${H - a}H${a}ZM${b} ${b}H${W - b}V${H - b}H${b}Z`;

const star = (cx, cy, outer, inner) =>
  Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`;
  }).join(" ");

const line = { fill: "none", stroke: "black", strokeLinejoin: "round" };

// Each style draws the border; `id` is a unique prefix for anything that needs an SVG id.
const STYLES = [
  { id: "none", name: "No border", group: "Professional", draw: () => null },
  {
    id: "thin",
    name: "Thin line",
    group: "Professional",
    draw: () => <rect x="16" y="16" width="568" height="368" rx="8" strokeWidth="3" {...line} />,
  },
  {
    id: "bold",
    name: "Bold line",
    group: "Professional",
    draw: () => <rect x="16" y="16" width="568" height="368" rx="12" strokeWidth="9" {...line} />,
  },
  {
    id: "double",
    name: "Double line",
    group: "Professional",
    draw: () => (
      <g strokeWidth="3.5" {...line}>
        <rect x="14" y="14" width="572" height="372" rx="8" />
        <rect x="27" y="27" width="546" height="346" rx="3" />
      </g>
    ),
  },
  {
    id: "frame",
    name: "Frame",
    group: "Professional",
    draw: () => (
      <g {...line}>
        <rect x="14" y="14" width="572" height="372" strokeWidth="9" />
        <rect x="30" y="30" width="540" height="340" strokeWidth="2" />
      </g>
    ),
  },
  {
    id: "rounded",
    name: "Rounded",
    group: "Professional",
    draw: () => <rect x="16" y="16" width="568" height="368" rx="46" strokeWidth="6" {...line} />,
  },
  {
    id: "corners",
    name: "Corners",
    group: "Professional",
    draw: () => (
      <path
        d="M16 106V16H106M494 16H584V106M584 294V384H494M106 384H16V294"
        strokeWidth="8"
        strokeLinecap="square"
        {...line}
      />
    ),
  },
  {
    id: "notched",
    name: "Notched",
    group: "Professional",
    draw: () => (
      <path
        d="M46 16H554L584 46V354L554 384H46L16 354V46Z"
        strokeWidth="5"
        {...line}
      />
    ),
  },
  {
    id: "rules",
    name: "Top & bottom rules",
    group: "Professional",
    draw: () => (
      <g strokeLinecap="butt" stroke="black">
        <path d="M24 18H576M24 384H576" strokeWidth="7" />
        <path d="M24 32H576M24 370H576" strokeWidth="2" />
      </g>
    ),
  },
  {
    id: "dashed",
    name: "Coupon dashes",
    group: "Fun",
    draw: () => <rect x="16" y="16" width="568" height="368" rx="10" strokeWidth="5" strokeDasharray="22 12" {...line} />,
  },
  {
    id: "dots",
    name: "Dots",
    group: "Fun",
    draw: () => ringPoints(20, 20).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="4.5" fill="black" />),
  },
  {
    id: "studs",
    name: "Round studs",
    group: "Fun",
    draw: () =>
      ringPoints(24, 40).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="10" strokeWidth="3.5" fill="white" stroke="black" />),
  },
  {
    id: "checker",
    name: "Race checker",
    group: "Fun",
    draw: () => {
      const m = 12, cols = 48, rows = 31;
      const cw = (W - 2 * m) / cols, ch = (H - 2 * m) / rows;
      const cells = [];
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const onRing = i < 2 || i >= cols - 2 || j < 2 || j >= rows - 2;
          if (onRing && (i + j) % 2 === 0) cells.push(<rect key={`${i}-${j}`} x={m + i * cw} y={m + j * ch} width={cw + 0.2} height={ch + 0.2} fill="black" />);
        }
      return cells;
    },
  },
  {
    id: "zigzag",
    name: "Zigzag",
    group: "Fun",
    draw: () => {
      const pts = ringPoints(22, 18).map((p, k) => {
        const off = k % 2 ? 7 : -7;
        return `${(p.x + p.nx * off).toFixed(1)},${(p.y + p.ny * off).toFixed(1)}`;
      });
      return <polygon points={pts.join(" ")} strokeWidth="3.5" {...line} />;
    },
  },
  {
    id: "scallop",
    name: "Scallops",
    group: "Fun",
    draw: () => {
      const pts = ringPoints(26, 24);
      const d = pts.map((p, k) => `${k ? "A13 13 0 0 1" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("");
      return <path d={`${d}A13 13 0 0 1${pts[0].x} ${pts[0].y}Z`} strokeWidth="4" {...line} />;
    },
  },
  {
    id: "stamp",
    name: "Postage stamp",
    group: "Fun",
    draw: () => (
      <>
        <path d={ringPath(10, 30)} fill="black" fillRule="evenodd" />
        {ringPoints(20, 20).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="5" fill="white" />)}
      </>
    ),
  },
  {
    id: "film",
    name: "Film strip",
    group: "Fun",
    draw: () => (
      <>
        <path d={ringPath(10, 32)} fill="black" fillRule="evenodd" />
        {ringPoints(21, 22).map((p, i) => <rect key={i} x={p.x - 5} y={p.y - 5} width="10" height="10" rx="2" fill="white" />)}
      </>
    ),
  },
  {
    id: "stars",
    name: "Stars",
    group: "Fun",
    draw: () => ringPoints(22, 38).map((p, i) => <polygon key={i} points={star(p.x, p.y, 11, 4.5)} fill="black" />),
  },
  {
    id: "hazard",
    name: "Hazard stripes",
    group: "Fun",
    draw: (id) => (
      <>
        <defs>
          <pattern id={`${id}-hazard`} patternUnits="userSpaceOnUse" width="20" height="20" patternTransform="rotate(45)">
            <rect width="10" height="20" fill="black" />
          </pattern>
        </defs>
        <path d={ringPath(12, 30)} fill={`url(#${id}-hazard)`} fillRule="evenodd" />
        <path d={ringPath(12, 30)} fill="none" stroke="black" strokeWidth="3" fillRule="evenodd" />
      </>
    ),
  },
  {
    id: "bricks",
    name: "LEGO bricks",
    group: "Fun",
    draw: () => BRICK_TRANSFORMS.map((transform) => (
      <g key={transform} transform={transform} fill="white" stroke="black" strokeWidth="2.5" strokeLinejoin="round">
        <rect x="7" y="1.5" width="11" height="6" rx="1.5" />
        <rect x="26" y="1.5" width="11" height="6" rx="1.5" />
        <rect x="1.5" y="6" width="41" height="14.5" rx="2" />
      </g>
    )),
  },
];

// LEGO brick border: each brick is drawn studs-up at the origin, then rotated so its studs face outward.
const BRICK_LENGTH = 44;
const BRICK_DEPTH = 22;
const BRICK_GAP = 4;
// Keeps the outward-facing studs clear of the thermal printer's unprintable edge.
const BRICK_INSET = 10;

function brickOffsets(span) {
  const count = Math.floor((span + BRICK_GAP) / (BRICK_LENGTH + BRICK_GAP));
  const used = count * BRICK_LENGTH + (count - 1) * BRICK_GAP;
  return Array.from({ length: count }, (_, i) => (span - used) / 2 + i * (BRICK_LENGTH + BRICK_GAP));
}

const BRICK_TRANSFORMS = (() => {
  const far = BRICK_INSET + BRICK_DEPTH + BRICK_GAP;
  const transforms = [];
  for (const x of brickOffsets(W)) {
    transforms.push(`translate(${x} ${BRICK_INSET})`);
    transforms.push(`translate(${x + BRICK_LENGTH} ${H - BRICK_INSET}) rotate(180)`);
  }
  for (const y of brickOffsets(H - 2 * far)) {
    transforms.push(`translate(${BRICK_INSET} ${far + y + BRICK_LENGTH}) rotate(-90)`);
    transforms.push(`translate(${W - BRICK_INSET} ${far + y}) rotate(90)`);
  }
  return transforms;
})();

export const BORDER_STYLES = STYLES.map(({ id, name, group }) => ({ id, name, group }));
export const DEFAULT_BORDER = "thin";

/** The border around a label. Fills its (relatively positioned) parent. */
export function LabelBorder({ style = DEFAULT_BORDER, className = "shipping-label-border" }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const found = STYLES.find((s) => s.id === style) || STYLES.find((s) => s.id === DEFAULT_BORDER);
  return (
    <svg className={className} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {found.draw(uid)}
    </svg>
  );
}

const STORAGE_KEY = "label_border";

/** The chosen border style, remembered on this device and shared by every label tool. */
export function useLabelBorder() {
  const [style, setStyle] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return STYLES.some((s) => s.id === saved) ? saved : DEFAULT_BORDER;
    } catch {
      return DEFAULT_BORDER;
    }
  });
  const choose = (id) => {
    setStyle(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // not remembered; the choice still applies until the window closes
    }
  };
  return [style, choose];
}

/** A grid of small previews, one per border style. */
export function BorderPicker({ value, onChange, columns = "grid-cols-4" }) {
  return (
    <fieldset className="shipping-label-controls">
      <legend className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Border</legend>
      {["Professional", "Fun"].map((group) => (
        <div key={group} className="mb-2">
          <p className="text-[11px] text-slate-500 mb-1">{group}</p>
          <div className={`grid ${columns} gap-1.5`}>
            {BORDER_STYLES.filter((s) => s.group === group).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onChange(s.id)}
                aria-pressed={value === s.id}
                title={s.name}
                className={`rounded-lg p-1 text-center border ${value === s.id ? "border-lego-yellow bg-lego-blue/25" : "border-white/10 bg-white/5 hover:bg-white/10"}`}
              >
                <span className="relative block bg-white rounded-sm" style={{ aspectRatio: "3 / 2" }}>
                  <LabelBorder style={s.id} className="absolute inset-0 w-full h-full" />
                  {s.id === "none" && <span className="absolute inset-0 flex items-center justify-center text-[9px] text-slate-400">none</span>}
                </span>
                <span className="block mt-0.5 text-[9px] leading-tight text-slate-400 truncate">{s.name}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
}

const NUDGE_KEY = "label_nudge";
const NUDGE_STEP = 0.5;
const NUDGE_MAX = 15;
// Measured from a test print on the LeftHans2 LH-560: it prints about 2 mm low, so every label starts 2 mm higher.
export const DEFAULT_NUDGE = { x: 0, y: -2 };

/** How far (mm) to shift everything on the page when printing, to cancel the printer's own offset. Saved on this device. */
export function useLabelNudge() {
  const [nudge, setNudge] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(NUDGE_KEY));
      return saved ? { x: Number(saved.x) || 0, y: Number(saved.y) || 0 } : DEFAULT_NUDGE;
    } catch {
      return DEFAULT_NUDGE;
    }
  });
  const change = (next) => {
    const clamp = (v) => Math.max(-NUDGE_MAX, Math.min(NUDGE_MAX, Math.round(v / NUDGE_STEP) * NUDGE_STEP));
    const value = { x: clamp(next.x), y: clamp(next.y) };
    setNudge(value);
    try {
      localStorage.setItem(NUDGE_KEY, JSON.stringify(value));
    } catch {
      // not remembered; the shift still applies until the window closes
    }
  };
  return [nudge, change];
}

/** Print-only CSS that applies the shift to the label (or the cropped shipping PDF) on the page. The root clips what the shift pushes off the paper so the browser doesn't shrink the page to fit it. */
export const nudgeCss = ({ x, y }) =>
  `@media print { .shipping-label-print-root { overflow: hidden; } .shipping-label-print-root .shipping-label, .shipping-label-print-root .shipping-label-pdf-print { transform: translate(${x}mm, ${y}mm); } }`;

/** Collapsed by default: the settings that are fine out of the box and only need touching if a print comes out wrong. */
export function FineTuning({ children }) {
  return (
    <details className="shipping-label-controls rounded-xl border border-white/10 bg-white/5 px-4 py-3">
      <summary className="cursor-pointer text-xs font-semibold text-slate-400 uppercase tracking-wider">
        Printer fine-tuning <span className="normal-case tracking-normal font-normal text-slate-500">(only if a print looks off)</span>
      </summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}

/** Arrow buttons that move the printed label in 0.5 mm steps. */
export function PrintAlignment({ nudge, onChange }) {
  const move = (dx, dy) => onChange({ x: nudge.x + dx, y: nudge.y + dy });
  const arrow = "p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300";
  const describe = (v, minus, plus) => (v === 0 ? "none" : `${Math.abs(v)} mm ${v < 0 ? minus : plus}`);
  return (
    <fieldset className="shipping-label-controls">
      <legend className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">Print alignment</legend>
      <p className="text-[11px] text-slate-500 mb-2">
        Starts 2 mm up to suit your label printer. Still off-centre? Move the label the opposite way (printing too low: press up). Saved on this device.
      </p>
      <div className="flex items-center gap-3">
        <div className="grid grid-cols-3 gap-1 w-fit">
          <span />
          <button type="button" className={arrow} onClick={() => move(0, -NUDGE_STEP)} aria-label="Move label up 0.5 mm"><ArrowUp size={14} /></button>
          <span />
          <button type="button" className={arrow} onClick={() => move(-NUDGE_STEP, 0)} aria-label="Move label left 0.5 mm"><ArrowLeft size={14} /></button>
          <button type="button" className={arrow} onClick={() => onChange(DEFAULT_NUDGE)} aria-label="Reset alignment to the standard setting" title="Back to standard"><RotateCcw size={14} /></button>
          <button type="button" className={arrow} onClick={() => move(NUDGE_STEP, 0)} aria-label="Move label right 0.5 mm"><ArrowRight size={14} /></button>
          <span />
          <button type="button" className={arrow} onClick={() => move(0, NUDGE_STEP)} aria-label="Move label down 0.5 mm"><ArrowDown size={14} /></button>
          <span />
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          Up/down: {describe(nudge.y, "up", "down")}
          <br />
          Left/right: {describe(nudge.x, "left", "right")}
        </p>
      </div>
    </fieldset>
  );
}
