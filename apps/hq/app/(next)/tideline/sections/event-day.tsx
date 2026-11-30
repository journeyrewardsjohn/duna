import {
  type BracketRoundData,
  BracketMatch,
  BracketTree,
  DayTimeline,
  PathBranch,
  PathBranches,
  Skeleton,
  StatusChip,
  SyncStatus,
  TimelineRow,
  UpdatingLine,
} from "@duna/ui/tideline";
import { type GalleryExample, type GalleryGroup } from "../gallery";
import styles from "../gallery.module.css";
import {
  CourtDeskDemo,
  CourtMapDemo,
  PoolDemo,
  ScoreStepperDemo,
  SixStatesDemo,
} from "./kit/tideline5-demos";

const group: GalleryGroup = {
  id: "event-day",
  title: "Tideline 5: live parts",
  order: 810,
};

const rounds: BracketRoundData[] = [
  {
    id: "qf",
    name: "Quarterfinals",
    matches: [
      {
        id: "qf1",
        status: "final",
        teams: [
          { name: "Ortega / Lim", score: 21, winner: true, followed: true },
          { name: "Park / Stone", score: 15 },
        ],
      },
      {
        id: "qf2",
        status: "final",
        teams: [
          { name: "Haas / Brandt", score: 21, winner: true },
          { name: "Chen / Smith", score: 18 },
        ],
      },
      {
        id: "qf3",
        status: "final",
        teams: [
          { name: "Rivera / Cruz", score: 21, winner: true },
          { name: "Nguyen / Silva", score: 19 },
        ],
      },
      {
        id: "qf4",
        status: "scheduled",
        meta: "Court 3, 3:30 PM",
        note: "Up next",
        teams: [{ name: "Brooks / Moreno" }, { name: "Gomez / Cole" }],
      },
    ],
  },
  {
    id: "sf",
    name: "Semifinals",
    matches: [
      {
        id: "sf1",
        status: "live",
        meta: "Court 1",
        note: "Set 2",
        teams: [
          { name: "Ortega / Lim", score: 18, followed: true },
          { name: "Haas / Brandt", score: 16 },
        ],
      },
      {
        id: "sf2",
        status: "tbd",
        meta: "Court 2, about 4:10 PM",
        teams: [{ name: "Rivera / Cruz" }, { name: "Winner of Court 3" }],
      },
    ],
  },
  {
    id: "f",
    name: "Final",
    matches: [
      {
        id: "f1",
        status: "tbd",
        meta: "Court 1, 5:00 PM",
        teams: [{ name: "Winner of Court 1" }, { name: "Winner of Court 2" }],
      },
    ],
  },
];

const examples: GalleryExample[] = [
  {
    group,
    order: 10,
    title: "StatusChip · neutral, live, ok, warn (always with words)",
    content: (
      <>
        <div className={styles.row}>
          <StatusChip>Up next</StatusChip>
          <StatusChip tone="live">Live, set 2</StatusChip>
          <StatusChip tone="ok">Won 21, 17</StatusChip>
          <StatusChip tone="warn">Running 12 min behind</StatusChip>
        </div>
        <div className={styles.row}>
          <StatusChip size="sm">Later</StatusChip>
          <StatusChip size="sm" tone="live">
            Live
          </StatusChip>
          <StatusChip size="sm" tone="warn">
            A small chip with a longer label than it usually has
          </StatusChip>
        </div>
      </>
    ),
  },
  {
    group,
    order: 20,
    title: "The six states · LiveFrame, Skeleton, UpdatingLine, NumberRoll",
    wide: true,
    content: <SixStatesDemo />,
  },
  {
    group,
    order: 30,
    title: "UpdatingLine, Skeleton block and state notes",
    content: (
      <div className={styles.stack}>
        <UpdatingLine />
        <Skeleton height="34px" kind="block" label="Loading" width="60%" />
        <Skeleton height="12px" kind="block" width="90%" />
        <div className={styles.row}>
          <SyncStatus state="updating" />
          <SyncStatus state="saved" />
          <SyncStatus asOf="10:32 AM" state="offline" />
          <SyncStatus reference="ref_8Q2" state="failed" />
        </div>
      </div>
    ),
  },
  {
    group,
    order: 40,
    title: "TimelineRow · a player's day",
    content: (
      <DayTimeline label="Your day">
        <TimelineRow
          detail="Court 5, Pool B"
          state="done"
          status={<StatusChip tone="ok">Won 21, 17</StatusChip>}
          time="9:00"
          title="Ortega / Lim"
        />
        <TimelineRow
          detail="Court 6, Pool B"
          state="done"
          status={<StatusChip>Lost 19, 21</StatusChip>}
          time="9:50"
          title="Park / Stone"
        />
        <TimelineRow
          detail="Court 7, Pool B"
          state="now"
          status={<StatusChip>Up next</StatusChip>}
          time="10:40"
          title="Haas / Brandt"
        />
        <TimelineRow
          detail="Court 8, Pool B"
          status={<StatusChip>Later</StatusChip>}
          time="11:30"
          title="Rivera / Cruz"
        />
        <TimelineRow
          detail="Court set when pools end"
          status={<StatusChip>To come</StatusChip>}
          time="2:30"
          title="Bracket, if you finish in the top two"
        />
      </DayTimeline>
    ),
  },
  {
    group,
    order: 50,
    title: "PathBranch · what the format guarantees",
    content: (
      <PathBranches label="What happens next">
        <PathBranch
          condition="If they win at 11:30"
          detail="Court 3, 2:30 PM, against the winner of Pool C"
          lead
          outcome="Second in Pool B. Into the quarterfinal."
          then="Win that: semifinal, Court 1, about 4:10 PM."
        />
        <PathBranch
          condition="If they lose at 11:30"
          detail="Court 12, 2:30 PM, against third in Pool D"
          outcome="Third in Pool B. Into the consolation bracket."
          then="The table decides when Pool B ends."
        />
      </PathBranches>
    ),
  },
  {
    group,
    order: 60,
    title: "CourtMap · on a surface and on the page",
    content: <CourtMapDemo />,
  },
  {
    group,
    order: 70,
    title: "CourtCard · the event-day desk",
    wide: true,
    content: <CourtDeskDemo />,
  },
  {
    group,
    order: 80,
    title: "BracketTree · the tree with drawn connectors",
    wide: true,
    content: (
      <BracketTree
        data-bracket-example="tree"
        label="Coed AA bracket"
        mode="tree"
        rounds={rounds}
      />
    ),
  },
  {
    group,
    order: 90,
    title: "BracketTree · one round at a time (phones)",
    content: (
      <BracketTree
        data-bracket-example="list"
        label="Coed AA bracket, by round"
        mode="list"
        rounds={rounds}
      />
    ),
  },
  {
    group,
    order: 100,
    title: "BracketMatch · final, live, up next, to be decided",
    content: (
      <div className={styles.stack}>
        <BracketMatch match={rounds[0]!.matches[0]!} />
        <BracketMatch match={rounds[1]!.matches[0]!} />
        <BracketMatch match={rounds[0]!.matches[3]!} />
        <BracketMatch match={rounds[2]!.matches[0]!} />
      </div>
    ),
  },
  {
    group,
    order: 110,
    title: "PoolTable · re-sorts in place",
    content: <PoolDemo />,
  },
  {
    group,
    order: 120,
    title: "ScoreStepper",
    content: <ScoreStepperDemo />,
  },
];

export default examples;
