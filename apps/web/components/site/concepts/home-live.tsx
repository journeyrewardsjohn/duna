"use client";

import { Glass, StatusChip } from "@duna/ui/tideline";
import { useStepLoop } from "./use-step-loop";

/* ------------------------------------------------------------------ */
/* Night court: a score that moves as points are called                */
/* ------------------------------------------------------------------ */

type Side = "a" | "b";
const TEAMS: Record<Side, string> = { a: "Kai / Rio", b: "Sam / Jo" };
const FIRST_SET: Record<Side, number> = { a: 21, b: 19 };
const OPENING: Record<Side, number> = { a: 14, b: 12 };
/** Who wins each rally of the example, in order. */
const RALLIES: readonly Side[] = ["a", "b", "a", "a", "b", "a"];

/** The score after each rally: step 0 is the opening, the last is at rest. */
interface ScoreState {
  readonly a: number;
  readonly b: number;
  readonly serving: Side;
}
const SCORES = RALLIES.reduce<ScoreState[]>(
  (states, side) => {
    const last = states[states.length - 1]!;
    return [
      ...states,
      {
        a: last.a + (side === "a" ? 1 : 0),
        b: last.b + (side === "b" ? 1 : 0),
        serving: side,
      },
    ];
  },
  [{ ...OPENING, serving: "a" }],
);
/** Each point is held long enough to read; the last a little longer. */
const SCORE_HOLDS = SCORES.map((_, index) =>
  index === SCORES.length - 1 ? 3200 : 1900,
);

/**
 * The live match on the home page: two panes of glass on Night court, the
 * front one a score that ticks as rallies end, with the serve mark crossing
 * to whoever won the point. An example, marked as one.
 */
export function LiveScoreLoop() {
  const { ref, step } = useStepLoop<HTMLDivElement>(SCORES.length, {
    hold: SCORE_HOLDS,
  });
  const score = SCORES[step]!;
  const winner = step === 0 ? null : RALLIES[step - 1]!;
  return (
    <div
      aria-label={`Example of a live match on Court 1: ${TEAMS.a} lead ${TEAMS.b} ${FIRST_SET.a}–${FIRST_SET.b}, ${score.a}–${score.b}.`}
      className="site-panel__side site-panes dp-live"
      ref={ref}
      role="img"
    >
      <Glass className="site-panes__back" variant="compact">
        <span>Coed AA semifinal</span>
        <span className="site-example">Example</span>
      </Glass>
      <Glass className="site-panes__front">
        <p className="site-panes__state dp-live__state">
          <StatusChip tone="live">Live on Court 1</StatusChip>
          <span className="td-num">Set 2</span>
        </p>
        <dl className="site-score">
          {(["a", "b"] as const).map((side) => (
            <div data-trailing={side === "b" ? "" : undefined} key={side}>
              <dt>
                <i
                  className="dp-serve"
                  data-on={score.serving === side ? "" : undefined}
                />
                {TEAMS[side]}
              </dt>
              <dd className="td-num" data-dim="">
                {FIRST_SET[side]}
              </dd>
              <dd className="td-num">
                <span
                  className={winner === side ? "dp-tick" : undefined}
                  key={score[side]}
                >
                  {score[side]}
                </span>
              </dd>
            </div>
          ))}
        </dl>
        <p className="dp-live__log">
          <span className="dp-tick" key={step}>
            {winner
              ? `Point ${TEAMS[winner]} · ${score.a}–${score.b}`
              : "Rally in play"}
          </span>
        </p>
      </Glass>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Golden hour: the sun on its arc, and a court booked for it          */
/* ------------------------------------------------------------------ */

const CX = 200;
const CY = 160;
const RX = 160;
const RY = 130;

/** A point on the day's arc: 0 is sunrise (left), 1 is sunset (right). */
function onArc(u: number): readonly [number, number] {
  const angle = Math.PI * (1 - u);
  return [CX + RX * Math.cos(angle), CY - RY * Math.sin(angle)];
}

/** How much of the arc's length lies before `u` (the drawn part). */
function drawnTo(u: number): number {
  const parts = 240;
  let total = 0;
  let before = 0;
  let [px, py] = onArc(0);
  for (let index = 1; index <= parts; index += 1) {
    const t = index / parts;
    const [x, y] = onArc(t);
    const length = Math.hypot(x - px, y - py);
    total += length;
    if (t <= u + 1e-9) before += length;
    px = x;
    py = y;
  }
  return Math.round((before / total) * 10_000) / 10_000;
}

const MOMENTS = [
  { time: "3:45", u: 0.68, court: "open" },
  { time: "4:00", u: 0.74, court: "picked" },
  { time: "4:15", u: 0.8, court: "booked" },
  { time: "4:30", u: 0.86, court: "booked" },
  { time: "4:45", u: 0.92, court: "booked" },
].map((moment) => {
  const [x, y] = onArc(moment.u);
  return {
    ...moment,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    drawn: drawnTo(moment.u),
  };
});
/** At rest the pane reads as the board drew it: 4:15, a court booked. */
const SUN_REST = 2;
const SUN_HOLDS = [2000, 1700, 2200, 1700, 2600] as const;

/**
 * The sun travelling the last hour of its arc while a court is picked and
 * booked for it. Decoration with real words beside it: the time, the line
 * under it and the chips are text.
 */
export function SunArcLoop() {
  const { ref, step } = useStepLoop<HTMLDivElement>(MOMENTS.length, {
    hold: SUN_HOLDS,
    rest: SUN_REST,
  });
  const moment = MOMENTS[step]!;
  return (
    <Glass className="site-panel__side site-sunpane dp-sun" ref={ref}>
      <svg
        aria-hidden="true"
        className="site-sunarc"
        fill="none"
        focusable="false"
        viewBox="0 0 400 190"
      >
        <defs>
          <clipPath id="dp-sun-sky">
            <rect height={CY} width="400" x="0" y="0" />
          </clipPath>
          <radialGradient id="dp-sun-halo">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.5" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path className="site-sunarc__faint" d={`M20 ${CY}H380`} />
        <path
          className="site-sunarc__faint"
          d={`M${CX - RX} ${CY}A${RX} ${RY} 0 0 1 ${CX + RX} ${CY}`}
          strokeDasharray="2 7"
        />
        <path
          className="site-sunarc__path dp-sun__path"
          d={`M${CX - RX} ${CY}A${RX} ${RY} 0 0 1 ${CX + RX} ${CY}`}
          pathLength={1}
          strokeDasharray="1 1"
          strokeDashoffset={1 - moment.drawn}
        />
        <g clipPath="url(#dp-sun-sky)">
          <g
            className="dp-sun__body"
            style={{ transform: `translate(${moment.x}px, ${moment.y}px)` }}
          >
            <path
              className="site-sunarc__faint"
              d="M0 0V200"
              strokeDasharray="2 5"
            />
            <circle className="dp-sun__halo" fill="url(#dp-sun-halo)" r="30" />
            <circle className="site-sunarc__sun" r="11" />
          </g>
        </g>
      </svg>
      <p className="site-sunpane__time">
        <span className="td-num dp-tick" key={moment.time}>
          {moment.time}
        </span>{" "}
        <small>PM</small>
      </p>
      <p className="site-sunpane__line">
        <span>Golden hour today</span>
        <span className="site-example">Example</span>
      </p>
      <ul className="site-gchips dp-sun__chips">
        <li className="td-num" data-court={moment.court}>
          <span>Court 3, 4:00</span>
          <b>{moment.court === "booked" ? "Booked" : "Open"}</b>
        </li>
        <li className="td-num">Court 5, 4:00</li>
        <li className="td-num">Sunset 4:47</li>
      </ul>
    </Glass>
  );
}
