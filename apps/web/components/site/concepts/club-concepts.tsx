"use client";

import { CrestMark, Glass, GlassCard, StatusChip } from "@duna/ui/tideline";
import type { CSSProperties, ReactNode } from "react";
import { useStepLoop } from "./use-step-loop";

/**
 * What Duna runs for a club, each as the live object it produces rather than
 * a screenshot: a table that re-sorts when a result lands, a bracket that
 * advances, a tryout list that becomes teams. Every one is an example and
 * says so; the server renders each at rest and the loop only plays on
 * screen (`useStepLoop`). Names of juniors are a first name and an initial.
 */

function Head({
  title,
  children,
}: {
  readonly title: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <p className="site-card-head dp-head">
      <b>{title}</b>
      <span className="dp-head__end">
        {children}
        <span className="site-example">Example</span>
      </span>
    </p>
  );
}

const vars = (values: Record<string, string | number>) =>
  values as CSSProperties;

/** A drawn tick: Tideline's icon line (1.75, square ends). */
function Tick() {
  return (
    <svg
      aria-hidden="true"
      className="dp-check"
      fill="none"
      focusable="false"
      viewBox="0 0 16 16"
    >
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Hero: an open game filling and being paid for                       */
/* ------------------------------------------------------------------ */

const FILL = [
  { taken: 9, collected: 108 },
  { taken: 10, collected: 120 },
  { taken: 12, collected: 144 },
] as const;
const FILL_HOLDS = [1800, 2000, 3200] as const;

export function ConceptGameFill() {
  const { ref, step } = useStepLoop<HTMLDivElement>(FILL.length, {
    hold: FILL_HOLDS,
    rest: 1,
  });
  const now = FILL[step]!;
  const full = now.taken === 12;
  return (
    <Glass className="site-gamecard dp-fill" ref={ref} variant="frame">
      <GlassCard>
        <p className="site-card-head">
          <b>
            Open gym, Thu <span className="td-num">6:30 PM</span>
          </b>
          <span className="site-example">Example</span>
        </p>
        <p className="site-meta">
          Intermediate,{" "}
          <span className="td-num dp-tick" key={now.taken}>
            {full ? "full" : `${now.taken} of 12 places taken`}
          </span>
        </p>
        <div
          aria-hidden="true"
          className="site-capbar"
          style={vars({ "--site-cap": `${(now.taken / 12) * 100}%` })}
        >
          <i />
        </div>
        <p className="site-card-foot">
          <span>Collected</span>
          <b className="td-num">
            <span className="dp-tick" key={now.collected}>
              ${now.collected}
            </span>{" "}
            of $144
          </b>
        </p>
      </GlassCard>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* Leagues: a result lands and the table re-sorts                      */
/* ------------------------------------------------------------------ */

const LEAGUE_TEAMS = ["Sandstorm", "Net Gain", "Dig Deep", "Side Out"] as const;
const LEAGUE = [
  { order: [0, 1, 2, 3], record: ["5–0", "4–1", "3–2", "1–4"], final: false },
  { order: [0, 1, 2, 3], record: ["5–0", "4–1", "3–2", "1–4"], final: true },
  { order: [1, 0, 2, 3], record: ["5–1", "5–1", "3–2", "1–4"], final: true },
] as const;
const LEAGUE_HOLDS = [2000, 1700, 3600] as const;

export function ConceptLeague() {
  const { ref, step } = useStepLoop<HTMLDivElement>(LEAGUE.length, {
    hold: LEAGUE_HOLDS,
  });
  const now = LEAGUE[step]!;
  return (
    <Glass className="dp-league" ref={ref}>
      <Head title="Thursday coed 4s · Week 6" />
      <ol className="dp-table" style={vars({ "--dp-rows": 4 })}>
        {LEAGUE_TEAMS.map((team, index) => {
          const position = now.order[index]!;
          return (
            <li
              data-lead={position === 0 ? "" : undefined}
              key={team}
              style={vars({ "--dp-pos": position })}
            >
              <span className="td-num dp-table__rank">{position + 1}</span>
              <span className="dp-table__team">{team}</span>
              <span className="td-num">
                <span className="dp-tick" key={now.record[index]}>
                  {now.record[index]}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="dp-result" data-on={now.final ? "" : undefined}>
        <Tick />
        <span>
          Final: Net Gain beat Sandstorm{" "}
          <span className="td-num">21–18, 21–19</span>
        </span>
      </p>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* Tournaments: a semifinal ends and the winner crosses to the final   */
/* ------------------------------------------------------------------ */

const BRACKET = [
  { score: [19, 18], done: false, through: false },
  { score: [20, 18], done: false, through: false },
  { score: [21, 18], done: true, through: false },
  { score: [21, 18], done: true, through: true },
] as const;
const BRACKET_HOLDS = [1700, 1500, 1700, 3600] as const;

function Tie({
  court,
  rows,
  live,
}: {
  readonly court: string;
  readonly rows: ReadonlyArray<{
    readonly name: ReactNode;
    readonly score?: number;
    readonly won?: boolean;
    readonly quiet?: boolean;
  }>;
  readonly live?: boolean;
}) {
  return (
    <div className="dp-tie">
      <p className="dp-tie__court">
        {live ? <StatusChip tone="live">Live</StatusChip> : null}
        <span>{court}</span>
      </p>
      {rows.map((row, index) => (
        <p
          className="dp-tie__row"
          data-quiet={row.quiet ? "" : undefined}
          data-won={row.won ? "" : undefined}
          key={index}
        >
          <span>{row.name}</span>
          {row.score === undefined ? null : (
            <b className="td-num">
              <span className="dp-tick" key={row.score}>
                {row.score}
              </span>
            </b>
          )}
        </p>
      ))}
    </div>
  );
}

export function ConceptBracket() {
  const { ref, step } = useStepLoop<HTMLDivElement>(BRACKET.length, {
    hold: BRACKET_HOLDS,
  });
  const now = BRACKET[step]!;
  return (
    <Glass className="dp-bracket" ref={ref}>
      <Head title="Coed AA · Semifinals" />
      <div className="dp-bracket__grid">
        <div className="dp-bracket__round">
          <Tie
            court="Court 1 · Final score"
            rows={[
              { name: "Kai / Rio", score: 21, won: true },
              { name: "Sam / Jo", score: 17, quiet: true },
            ]}
          />
          <Tie
            court={now.done ? "Court 2 · Final score" : "Court 2"}
            live={!now.done}
            rows={[
              { name: "Mia / Lu", score: now.score[0], won: now.done },
              { name: "Ana / Bea", score: now.score[1], quiet: now.done },
            ]}
          />
        </div>
        <div
          aria-hidden="true"
          className="dp-bracket__join"
          data-on={now.through ? "" : undefined}
        />
        <div className="dp-bracket__round dp-bracket__round--final">
          <Tie
            court="Final · Court 1, 2:40 PM"
            rows={[
              { name: "Kai / Rio" },
              {
                name: (
                  <span className="dp-tick" key={String(now.through)}>
                    {now.through ? "Mia / Lu" : "Winner of Court 2"}
                  </span>
                ),
                quiet: !now.through,
              },
            ]}
          />
        </div>
      </div>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* Programs: a clinic's roster fills and the waitlist opens            */
/* ------------------------------------------------------------------ */

const ROSTER = [
  { booked: 10, waiting: 0 },
  { booked: 11, waiting: 0 },
  { booked: 12, waiting: 0 },
  { booked: 12, waiting: 2 },
] as const;
const ROSTER_HOLDS = [1500, 1400, 1700, 3400] as const;

export function ConceptRoster() {
  const { ref, step } = useStepLoop<HTMLDivElement>(ROSTER.length, {
    hold: ROSTER_HOLDS,
  });
  const now = ROSTER[step]!;
  return (
    <Glass className="dp-frame" ref={ref} variant="frame">
      <GlassCard className="dp-roster">
        <Head title="Serve and pass clinic" />
        <p className="site-meta">
          Saturdays <span className="td-num">9:00 AM</span>, six weeks, with
          Coach Dana
        </p>
        <ul aria-hidden="true" className="dp-seats">
          {Array.from({ length: 12 }, (_, index) => (
            <li data-on={index < now.booked ? "" : undefined} key={index} />
          ))}
        </ul>
        <p className="site-card-foot">
          <span>
            <b className="td-num">
              <span className="dp-tick" key={now.booked}>
                {now.booked}
              </span>{" "}
              of 12
            </b>{" "}
            booked and paid
          </span>
          <span className="dp-pill" data-on={now.waiting > 0 ? "" : undefined}>
            Waitlist <span className="td-num">{Math.max(now.waiting, 2)}</span>
          </span>
        </p>
      </GlassCard>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* Tryouts and teams: a scored list becomes two teams                  */
/* ------------------------------------------------------------------ */

const PLAYERS = [
  { name: "Ava M.", score: "8.6", team: 0, slot: 0 },
  { name: "Zoe K.", score: "8.1", team: 1, slot: 0 },
  { name: "Mia T.", score: "7.9", team: 1, slot: 1 },
  { name: "Lily P.", score: "7.4", team: 0, slot: 1 },
  { name: "Emma S.", score: "7.2", team: 0, slot: 2 },
  { name: "Nora B.", score: "6.8", team: 1, slot: 2 },
] as const;
const TEAMS_HOLDS = [2400, 2200, 3800] as const;

/**
 * The page's one large gesture: six players ranked by the coaches' score
 * Cross into two balanced teams, then the reveal is published.
 */
export function ConceptTeams() {
  const { ref, step } = useStepLoop<HTMLDivElement>(3, { hold: TEAMS_HOLDS });
  const placed = step >= 1;
  return (
    <Glass className="dp-teams" data-placed={placed ? "" : undefined} ref={ref}>
      <Head title="16U tryouts">
        <span className="dp-pill" data-on={step === 2 ? "" : undefined}>
          <Tick /> Teams published
        </span>
      </Head>
      <div className="dp-teams__cols">
        <p>
          <span className="dp-tick" key={String(placed)}>
            {placed ? "16U Navy" : "Coach score"}
          </span>
        </p>
        <p>
          <span className="dp-tick" key={String(placed)}>
            {placed ? "16U Sand" : "Staff only"}
          </span>
        </p>
      </div>
      <ul className="dp-teams__board" style={vars({ "--dp-rows": 3 })}>
        {PLAYERS.map((player, index) => (
          <li
            key={player.name}
            style={vars({
              "--dp-col": placed ? player.team : index % 2,
              "--dp-pos": placed ? player.slot : Math.floor(index / 2),
            })}
          >
            <span>{player.name}</span>
            <b className="td-num">{player.score}</b>
          </li>
        ))}
      </ul>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* Private lessons: a time is picked, booked and paid                  */
/* ------------------------------------------------------------------ */

const SLOTS = ["Tue 4:00 PM", "Tue 5:00 PM", "Wed 7:00 AM"] as const;
const LESSON_HOLDS = [1900, 1500, 3400] as const;

export function ConceptLesson() {
  const { ref, step } = useStepLoop<HTMLDivElement>(3, { hold: LESSON_HOLDS });
  return (
    <Glass className="dp-frame" ref={ref} variant="frame">
      <GlassCard className="dp-lesson">
        <Head title="Private lesson, 60 minutes" />
        <p className="dp-lesson__coach">
          <span aria-hidden="true" className="dp-mono">
            DR
          </span>
          <span>
            <b>Coach Dana R.</b>
            <span className="site-meta">Open times this week</span>
          </span>
        </p>
        <ul className="dp-slots">
          {SLOTS.map((slot, index) => (
            <li
              className="td-num"
              data-picked={index === 1 && step >= 1 ? "" : undefined}
              key={slot}
            >
              {slot}
            </li>
          ))}
        </ul>
        <p className="dp-result" data-on={step === 2 ? "" : undefined}>
          <Tick />
          <span>Booked and paid. It is on Dana’s day in Duna Pro.</span>
        </p>
      </GlassCard>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* Empty court time: Ask Duna proposes, you approve, the court fills   */
/* ------------------------------------------------------------------ */

const HOURS = ["5", "6", "7", "8"] as const;
/** Courts by hour: `b` booked, `o` open, `x` the empty block in question. */
const GRID = ["bbbb", "bbxx", "bobb"] as const;
const COURTS_HOLDS = [2600, 1500, 1700, 3400] as const;
const JOINED = [0, 0, 3, 6] as const;

export function ConceptCourts() {
  const { ref, step } = useStepLoop<HTMLDivElement>(4, { hold: COURTS_HOLDS });
  const approved = step >= 1;
  return (
    <Glass className="dp-courts" ref={ref}>
      <Head title="Thursday evening" />
      <div aria-hidden="true" className="dp-grid">
        <span />
        {HOURS.map((hour) => (
          <span className="td-num dp-grid__hour" key={hour}>
            {hour} PM
          </span>
        ))}
        {GRID.map((row, court) => (
          <div className="dp-grid__row" key={court}>
            <span className="dp-grid__court">Court {court + 1}</span>
            {[...row].map((cell, hour) => (
              <i
                data-cell={cell === "x" ? (approved ? "new" : "empty") : cell}
                key={hour}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="dp-ask">
        <p className="dp-ask__who">
          <CrestMark className="site-convo__crest" /> Ask Duna
        </p>
        <p className="site-bubble">
          <span className="dp-tick" key={String(approved)}>
            {approved ? (
              <>
                Open play is listed on Court 2,{" "}
                <span className="td-num">7 to 9 PM</span>.{" "}
                <b className="td-num">{JOINED[step]} of 8</b> places taken.
              </>
            ) : (
              <>
                Court 2 is empty Thursday{" "}
                <span className="td-num">7 to 9 PM</span>. Open it for pickup?
              </>
            )}
          </span>
        </p>
        <ul aria-hidden="true" className="site-gchips">
          <li data-picked={approved ? "" : undefined}>
            {approved ? <Tick /> : null}
            {approved ? "Approved" : "Approve"}
          </li>
          <li data-quiet="">Not now</li>
        </ul>
      </div>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* The shop: memberships, passes and gear, sold in one place           */
/* ------------------------------------------------------------------ */

const SHELF = [
  { name: "Monthly membership", detail: "Unlimited open play", price: "$89" },
  {
    name: "Ten-visit pass",
    detail: "Credits on the member card",
    price: "$120",
  },
  { name: "Club jersey", detail: "S to XL, pick up at the desk", price: "$38" },
] as const;
const SHOP_HOLDS = [1800, 1800, 1800, 3000] as const;

export function ConceptShop() {
  const { ref, step } = useStepLoop<HTMLDivElement>(4, { hold: SHOP_HOLDS });
  return (
    <Glass className="dp-frame" ref={ref} variant="frame">
      <GlassCard className="dp-shop">
        <Head title="Your club’s shop" />
        <ul className="dp-shelf">
          {SHELF.map((item, index) => (
            <li data-sold={step > index ? "" : undefined} key={item.name}>
              <span
                aria-hidden="true"
                className="dp-shelf__art"
                data-art={index}
              />
              <span className="dp-shelf__text">
                <b>{item.name}</b>
                <span className="site-meta">{item.detail}</span>
              </span>
              <span className="dp-shelf__price">
                <b className="td-num">{item.price}</b>
                <span className="dp-shelf__sold">
                  <Tick /> Sold
                </span>
              </span>
            </li>
          ))}
        </ul>
      </GlassCard>
    </Glass>
  );
}

/* ------------------------------------------------------------------ */
/* Duna Pay: what came in, where from, and when it pays out            */
/* ------------------------------------------------------------------ */

const LEDGER = [
  { what: "Open doubles, 4 players", amount: 48 },
  { what: "Private lesson, Coach Dana", amount: 90 },
  { what: "Thursday coed 4s, team fee", amount: 240 },
  { what: "Club jersey, M", amount: 38 },
] as const;
const PAY_START = 3840;
const PAY_HOLDS = [1500, 1500, 1500, 1500, 3400] as const;
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function ConceptPayout() {
  const { ref, step } = useStepLoop<HTMLDivElement>(LEDGER.length + 1, {
    hold: PAY_HOLDS,
  });
  const total = LEDGER.slice(0, step).reduce(
    (sum, line) => sum + line.amount,
    PAY_START,
  );
  return (
    <Glass className="dp-pay" ref={ref}>
      <Head title="Collected this week" />
      <p className="dp-pay__total td-num">
        <span className="dp-tick" key={total}>
          {money.format(total)}
        </span>
      </p>
      <ul className="dp-ledger">
        {LEDGER.map((line, index) => (
          <li data-on={step > index ? "" : undefined} key={line.what}>
            <span>{line.what}</span>
            <b className="td-num">+{money.format(line.amount)}</b>
          </li>
        ))}
      </ul>
      <p className="dp-pay__foot">
        <span>Next payout</span>
        <b>Friday, to your bank</b>
      </p>
    </Glass>
  );
}
