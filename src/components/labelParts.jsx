// Pieces shared by every printed label: the Bricker Billy brick border.

// Border geometry in SVG units: the 600 × 400 viewBox spans the 150 × 100 mm label (1 unit = 0.25 mm).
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

export function BrickBorder() {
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
