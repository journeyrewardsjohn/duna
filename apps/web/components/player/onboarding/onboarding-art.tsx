/**
 * The onboarding's drawings: one line illustration per competition level
 * (podium, college, bracket, open court) on the icon grid's 1.75 stroke
 * with square ends, and the starting-range gauge on the 1–8 Duna Rating
 * scale. The native twin is
 * `apps/player/src/features/onboarding/onboarding-art.tsx` (same paths and
 * geometry).
 */
import type { CompetitionLevel } from "@duna/core";

/** Drawn on a 32 grid. */
export const LEVEL_ART: Readonly<Record<CompetitionLevel, string>> = {
  // A podium with a figure on the top step.
  professional:
    "M3 28h26M11.5 28V15h9v13M4.5 28v-8h7M20.5 28v-10.5h7V28M16 5.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
  // A college hall: pediment, four columns, steps.
  collegiate:
    "M4 12 16 5l12 7M5.5 12h21M8 12v11M13 12v11M19 12v11M24 12v11M4.5 23h23M3 27h26",
  // A tournament bracket into a final.
  "local-tournaments":
    "M3 6h7v6M3 12h7M3 20h7v6M3 26h7M10 9h6v14h-6M16 16h7M23 12v8M23 12h6M23 20h6",
  // An open court with a net and a ball.
  pickup:
    "M5 27 9 7h14l4 20zM7 17h18M16 7v20M24.5 4a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
};

export function LevelArt({ level }: { readonly level: CompetitionLevel }) {
  return (
    <svg
      aria-hidden="true"
      className="ro-level__art"
      fill="none"
      focusable="false"
      height="44"
      stroke="currentColor"
      strokeLinecap="square"
      strokeLinejoin="miter"
      strokeWidth="1.75"
      viewBox="0 0 32 32"
      width="44"
    >
      <path d={LEVEL_ART[level]} />
    </svg>
  );
}

/** The gauge's geometry, shared with the native twin. */
export const GAUGE = {
  min: 1,
  max: 8,
  cx: 100,
  cy: 100,
  r: 80,
} as const;

export function gaugePoint(value: number) {
  const clamped = Math.min(GAUGE.max, Math.max(GAUGE.min, value));
  const t = (clamped - GAUGE.min) / (GAUGE.max - GAUGE.min);
  const angle = Math.PI * (1 - t);
  return {
    x: Math.round((GAUGE.cx + GAUGE.r * Math.cos(angle)) * 100) / 100,
    y: Math.round((GAUGE.cy - GAUGE.r * Math.sin(angle)) * 100) / 100,
  };
}

/** An arc along the gauge from one rating to another. */
export function gaugeArc(from: number, to: number) {
  const a = gaugePoint(from);
  const b = gaugePoint(to);
  return `M${a.x} ${a.y}A${GAUGE.r} ${GAUGE.r} 0 0 1 ${b.x} ${b.y}`;
}

/**
 * The starting range on the 1–8 scale: the whole scale as a hairline arc,
 * the range as a thick Dune band, the centre as a tick, the Pro line at 6.
 * The numbers beside it carry the meaning; the drawing never stands alone.
 */
export function RangeGauge({
  low,
  high,
  centre,
}: {
  readonly low: number;
  readonly high: number;
  readonly centre: number;
}) {
  const mid = gaugePoint(centre);
  const inner = {
    x: GAUGE.cx + (mid.x - GAUGE.cx) * 0.78,
    y: GAUGE.cy + (mid.y - GAUGE.cy) * 0.78,
  };
  const pro = gaugePoint(6);
  const proInner = {
    x: GAUGE.cx + (pro.x - GAUGE.cx) * 0.88,
    y: GAUGE.cy + (pro.y - GAUGE.cy) * 0.88,
  };
  return (
    <svg
      aria-hidden="true"
      className="ro-gauge"
      focusable="false"
      viewBox="-6 -10 212 122"
    >
      <path className="ro-gauge__track" d={gaugeArc(GAUGE.min, GAUGE.max)} />
      <path className="ro-gauge__band" d={gaugeArc(low, high)} />
      <line
        className="ro-gauge__pro"
        x1={proInner.x}
        x2={pro.x}
        y1={proInner.y}
        y2={pro.y}
      />
      <text
        className="ro-gauge__pro-label"
        textAnchor="middle"
        x={GAUGE.cx + (pro.x - GAUGE.cx) * 1.16}
        y={GAUGE.cy + (pro.y - GAUGE.cy) * 1.16}
      >
        PRO
      </text>
      <line
        className="ro-gauge__centre"
        x1={inner.x}
        x2={mid.x}
        y1={inner.y}
        y2={mid.y}
      />
      {[1, 8].map((value) => {
        const point = gaugePoint(value);
        return (
          <text
            className="ro-gauge__label"
            key={value}
            textAnchor="middle"
            x={point.x}
            y={point.y + 12}
          >
            {value}
          </text>
        );
      })}
    </svg>
  );
}
