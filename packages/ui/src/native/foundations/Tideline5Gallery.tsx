import { useState } from "react";
import { View } from "react-native";
import {
  BracketRoundList,
  CourtMap,
  NumberRoll,
  PathBranch,
  PoolTable,
  ScoreStepper,
  StatusChip,
  SyncStatus,
  TimelineRow,
  UpdatingLine,
  type BracketRoundData,
  type PoolRow,
} from "../event-day";
import { Icon } from "../icons/Icon";
import { teamColour } from "../identity/team-colour";
import { OutcomeMoment } from "../outcome";
import {
  FloatingAction,
  FloatingBar,
  Glass,
  NoticePill,
  Surface,
  type SurfaceVariant,
} from "../site";
import { StateAction } from "../states/StateAction";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";

const surfaces: readonly SurfaceVariant[] = [
  "golden-hour",
  "night-court",
  "tide",
  "first-light",
];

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
];

/** The Tideline 5 parts on one screen, for the native foundations gallery. */
export function Tideline5Gallery() {
  const { tokens } = useTheme();
  const [mine, setMine] = useState(7);
  const [played, setPlayed] = useState(false);
  const [score, setScore] = useState(18);
  const [chosen, setChosen] = useState(false);
  const [replay, setReplay] = useState(0);
  const gap = tokens.space["4"];
  return (
    <View style={{ gap }} testID="tideline-5-gallery">
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: tokens.space["2"],
        }}
      >
        {surfaces.map((variant) => (
          <Surface
            key={variant}
            radius="card"
            style={{
              width: "48%",
              height: 96,
              padding: tokens.space["3"],
              justifyContent: "flex-end",
            }}
            variant={variant}
          >
            <Text variant="label" weight={600}>
              {variant}
            </Text>
          </Surface>
        ))}
      </View>
      <Surface
        style={{ padding: tokens.space["5"], gap }}
        variant="night-court"
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            gap: tokens.space["2"],
          }}
        >
          <Text variant="phone-title">Court</Text>
          <NumberRoll
            announce
            family="ui"
            label="Your court is"
            value={mine}
            variant="figure-xl"
          />
        </View>
        <Glass variant="compact">
          <Text variant="label" weight={600}>
            You&apos;re up in 2 matches
          </Text>
        </Glass>
        <CourtMap
          courts={16}
          endLabel="Check-in tent"
          live={[4, 9, 12, 14]}
          mine={mine}
          startLabel="Pier end"
        />
      </Surface>
      <Glass>
        <Text variant="label">Glass off a surface: the solid fallback</Text>
      </Glass>
      <StateAction
        kind="quiet"
        label={`Move my match to court ${mine === 7 ? 9 : 7}`}
        onPress={() => setMine(mine === 7 ? 9 : 7)}
      />
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: tokens.space["2"],
        }}
      >
        <StatusChip>Up next</StatusChip>
        <StatusChip tone="live">Live, set 2</StatusChip>
        <StatusChip tone="ok">Won 21, 17</StatusChip>
        <StatusChip tone="warn">Running 12 min behind</StatusChip>
        <SyncStatus asOf="10:32 AM" state="offline" />
        <SyncStatus state="saved" />
      </View>
      <UpdatingLine />
      <View>
        <TimelineRow
          detail="Court 5, Pool B"
          state="done"
          status={<StatusChip tone="ok">Won 21, 17</StatusChip>}
          time="9:00"
          title="Ortega / Lim"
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
          last
          status={<StatusChip>Later</StatusChip>}
          time="11:30"
          title="Rivera / Cruz"
        />
      </View>
      <PathBranch
        condition="If they win at 11:30"
        detail="Court 3, 2:30 PM, against the winner of Pool C"
        lead
        outcome="Second in Pool B. Into the quarterfinal."
        then="Win that: semifinal, Court 1, about 4:10 PM."
      />
      <BracketRoundList label="Coed AA bracket" rounds={rounds} />
      <PoolTable
        advance={2}
        caption="Pool B standings"
        rows={played ? after : before}
      />
      <StateAction
        kind="quiet"
        label={
          played ? "Take the result back" : "Ortega / Lim beat Haas / Brandt"
        }
        onPress={() => setPlayed(!played)}
      />
      <ScoreStepper
        max={30}
        onChange={setScore}
        savedText="Score saved."
        state={score === 18 ? "ready" : "saved"}
        team="Ortega / Lim"
        value={score}
      />
      <OutcomeMoment
        crossTo={teamColour("tide", tokens).ground}
        kind="won"
        radius="panel"
        style={{ padding: tokens.space["5"], gap: tokens.space["3"] }}
        testID="gallery-outcome"
        trigger={replay}
      >
        <Text variant="phone-heading">A moment lands</Text>
        <Text variant="phone-meta">
          The mark builds, one rally of rings, one throw of sand, then the
          ground crosses to a second colour.
        </Text>
      </OutcomeMoment>
      <StateAction
        kind="quiet"
        label="Replay the moment"
        onPress={() => setReplay((value) => value + 1)}
      />
      <View style={{ height: 200 }}>
        <NoticePill aboveBar={chosen}>2 courts left at 7:00 PM</NoticePill>
        <FloatingBar
          action={{ label: "Book", onPress: () => setChosen(false) }}
          detail="Court 3 · 60 min"
          open={chosen}
          title="Sat, Nov 30 · 7:00 PM"
        />
        {chosen ? null : (
          <FloatingAction
            icon={<Icon name="schedule" size="nav" tone="on-action" />}
            label="Book a court"
            onPress={() => setChosen(true)}
          />
        )}
      </View>
    </View>
  );
}
