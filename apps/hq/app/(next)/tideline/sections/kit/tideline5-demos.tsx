"use client";

import {
  Button,
  CourtCard,
  CourtMap,
  CrestMark,
  FloatingAction,
  FloatingBar,
  Glass,
  Icon,
  LiveFrame,
  NoticePill,
  NumberRoll,
  type PoolRow,
  PoolTable,
  ScoreStepper,
  Skeleton,
  StatusChip,
  Surface,
  type SyncState,
  SYNC_STATES,
} from "@duna/ui/tideline";
import { useRef, useState } from "react";
import styles from "./kit.module.css";

/** The floating layer inside a phone-sized frame you can scroll. */
export function FloatingLayerDemo() {
  const scroller = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState(false);
  const [covered, setCovered] = useState(false);
  return (
    <div className={styles.stack} data-demo="floating">
      <div className={styles.frame}>
        <div
          aria-label="A page to scroll"
          className={styles.frameScroll}
          ref={scroller}
          role="region"
          tabIndex={0}
        >
          <p className="td-title">Mission Bay Sand Club</p>
          {Array.from({ length: 28 }, (_, index) => (
            <span
              className={styles.filler}
              key={index}
              style={{ width: `${60 + ((index * 17) % 40)}%` }}
            />
          ))}
        </div>
        {chosen ? (
          <NoticePill
            aboveBar
            concealed={covered}
            icon={<Icon name="clock" size="inline" />}
            position="absolute"
          >
            2 courts left at 7:00 PM
          </NoticePill>
        ) : null}
        <FloatingBar
          action={<Button variant="primary">Book</Button>}
          concealed={covered}
          detail="Court 3 · 60 min"
          open={chosen}
          position="absolute"
          title="Sat, Nov 30 · 7:00 PM"
        />
        {chosen ? (
          <FloatingAction
            aboveBar
            concealed={covered}
            icon={<CrestMark className={styles.crest} micro />}
            label="Ask Duna"
            position="absolute"
            variant="quiet"
          />
        ) : (
          <FloatingAction
            concealed={covered}
            icon={<Icon name="schedule" size="nav" />}
            label="Book a court"
            onClick={() => setChosen(true)}
            position="absolute"
            scrollTarget={scroller}
          />
        )}
      </div>
      <div className={styles.row}>
        <Button onClick={() => setChosen((value) => !value)} size="sm">
          {chosen ? "Clear the time" : "Choose a time"}
        </Button>
        <Button onClick={() => setCovered((value) => !value)} size="sm">
          {covered ? "Close the sheet" : "Open a sheet"}
        </Button>
      </div>
      <p className="td-meta">
        Scroll the frame: the label collapses and returns at the top. Choosing a
        time brings the bar; the round button steps in above it. Under a sheet
        everything floating steps aside.
      </p>
    </div>
  );
}

const stateNames: Record<SyncState, string> = {
  ready: "Ready",
  loading: "Loading",
  updating: "Updating",
  changed: "Changed",
  saved: "Saved",
  offline: "Offline",
  failed: "Failed",
};

/** One answer in each of the six states. */
export function SixStatesDemo() {
  const [state, setState] = useState<SyncState>("ready");
  const [court, setCourt] = useState(7);
  const choose = (next: SyncState) => {
    setState(next);
    if (next === "changed") setCourt((value) => (value === 7 ? 9 : 7));
  };
  return (
    <div className={styles.stack} data-demo="six-states">
      <div aria-label="State" className={styles.row} role="group">
        {SYNC_STATES.map((name) => (
          <Button
            aria-pressed={state === name}
            key={name}
            onClick={() => choose(name)}
            size="sm"
            variant={state === name ? "secondary" : "ghost"}
          >
            {stateNames[name]}
          </Button>
        ))}
      </div>
      <LiveFrame
        asOf="10:32 AM"
        failedText="We couldn't reach the schedule."
        onRetry={() => setState("ready")}
        onUndo={() => setState("ready")}
        reference="ref_8Q2"
        savedText="Score saved. Bracket updated."
        skeleton={
          <span className={styles.stack}>
            <Skeleton
              height="56px"
              kind="block"
              label="Loading your court"
              width="60%"
            />
            <Skeleton height="14px" kind="block" width="85%" />
          </span>
        }
        state={state}
      >
        <p className={styles.bigNumber}>
          Court <NumberRoll announce label="Court" value={court} />
        </p>
        <p className="td-body">10:40 AM, against Haas / Brandt</p>
      </LiveFrame>
    </div>
  );
}

/** The court map on a Night court surface; the viewer's court can move. */
export function CourtMapDemo() {
  const [mine, setMine] = useState(7);
  return (
    <div className={styles.stack} data-demo="court-map">
      <Surface className={styles.surfacePad} variant="night-court">
        <p className={styles.bigNumber}>
          Court <NumberRoll announce label="Your court is" value={mine} />
        </p>
        <Glass className={styles.fill} variant="compact">
          You&apos;re up in 2 matches · about 8 min
        </Glass>
        <CourtMap
          caption="Courts 1 to 8, north row. 9 to 16, south row."
          className={styles.fill}
          courts={16}
          endLabel="Check-in tent"
          live={[4, 9, 12, 14]}
          mine={mine}
          startLabel="Pier end"
        />
      </Surface>
      <CourtMap courts={8} live={[2, 5]} mine={3} />
      <div className={styles.row}>
        <Button onClick={() => setMine(mine === 7 ? 9 : 7)} size="sm">
          Move my match to court {mine === 7 ? 9 : 7}
        </Button>
      </div>
    </div>
  );
}

const desk = [
  {
    court: 1,
    tone: "live",
    label: "Live, set 2",
    a: 18,
    b: 16,
    note: "Coed AA semifinal",
  },
  {
    court: 2,
    tone: "neutral",
    label: "Up next",
    note: "Rivera / Cruz v winner of Court 3",
  },
  {
    court: 3,
    tone: "live",
    label: "Live, set 1",
    a: 12,
    b: 9,
    note: "Men QF 4",
  },
  {
    court: 4,
    tone: "warn",
    label: "Running 12 min behind",
    note: "Women SF 1",
    look: "delayed",
  },
  {
    court: 5,
    tone: "neutral",
    label: "Open",
    note: "Free until 4:10 PM",
    look: "open",
  },
  { court: 6, tone: "ok", label: "Finished", note: "Park / Stone won 21, 19" },
] as const;

/** Six courts of the event-day desk; choosing one outlines it. */
export function CourtDeskDemo() {
  const [selected, setSelected] = useState(1);
  return (
    <div className={styles.desk} data-demo="court-desk">
      {desk.map((item) => (
        <CourtCard
          court={item.court}
          key={item.court}
          look={"look" in item ? item.look : "default"}
          note={item.note}
          onSelect={() => setSelected(item.court)}
          selected={selected === item.court}
          status={{ tone: item.tone, label: item.label }}
          teams={
            "a" in item
              ? [
                  { name: "Ortega / Lim", score: item.a },
                  { name: "Haas / Brandt", score: item.b },
                ]
              : []
          }
        />
      ))}
    </div>
  );
}

const before: PoolRow[] = [
  {
    id: "ol",
    team: "Ortega / Lim",
    wins: 1,
    losses: 1,
    diff: 2,
    followed: true,
  },
  { id: "hb", team: "Haas / Brandt", wins: 2, losses: 0, diff: 9 },
  { id: "ps", team: "Park / Stone", wins: 1, losses: 1, diff: 2 },
  { id: "rc", team: "Rivera / Cruz", wins: 0, losses: 2, diff: -13 },
];
const after: PoolRow[] = [
  {
    id: "ol",
    team: "Ortega / Lim",
    wins: 2,
    losses: 1,
    diff: 6,
    followed: true,
  },
  { id: "hb", team: "Haas / Brandt", wins: 2, losses: 1, diff: 5 },
  { id: "ps", team: "Park / Stone", wins: 1, losses: 1, diff: 2 },
  { id: "rc", team: "Rivera / Cruz", wins: 0, losses: 2, diff: -13 },
];

/** A pool that re-sorts when a result comes in. */
export function PoolDemo() {
  const [played, setPlayed] = useState(false);
  return (
    <div className={styles.stack} data-demo="pool">
      <PoolTable
        advance={2}
        caption="Pool B standings"
        rows={played ? after : before}
      />
      <div className={styles.row}>
        <Button onClick={() => setPlayed((value) => !value)} size="sm">
          {played ? "Take the result back" : "Ortega / Lim beat Haas / Brandt"}
        </Button>
      </div>
    </div>
  );
}

/** Two steppers scoring one set, with the saved, offline and failed notes. */
export function ScoreStepperDemo() {
  const [score, setScore] = useState<[number, number]>([18, 16]);
  const [state, setState] = useState<SyncState>("ready");
  const set = (side: 0 | 1) => (next: number) => {
    setScore((current) =>
      side === 0 ? [next, current[1]] : [current[0], next],
    );
    setState("saved");
  };
  return (
    <div className={styles.stack} data-demo="score-stepper">
      <ScoreStepper
        max={30}
        onChange={set(0)}
        savedText="Score saved."
        state={state}
        team="Ortega / Lim"
        value={score[0]}
      />
      <ScoreStepper
        max={30}
        onChange={set(1)}
        team="Haas / Brandt"
        value={score[1]}
      />
      <div className={styles.row}>
        <StatusChip tone="live">Live, set 2</StatusChip>
        <Button onClick={() => setState("offline")} size="sm" variant="ghost">
          Go offline
        </Button>
        <Button onClick={() => setState("failed")} size="sm" variant="ghost">
          Fail the save
        </Button>
      </div>
      <ScoreStepper
        onChange={() => undefined}
        size="lg"
        team="Large, for a phone in the sun"
        value={7}
      />
    </div>
  );
}
