import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BracketTree } from "./bracket";
import { CourtMap } from "./court";
import {
  type BracketRoundData,
  bracketLayout,
  bracketMatchLabel,
  courtMapSummary,
  defaultBracketRound,
  floatingLabelCollapsed,
  numberRollText,
  poolChanges,
  type PoolRow,
  poolRowLabel,
  poolStandings,
  SKELETON_DELAY_MS,
  SKELETON_HOLD_MS,
  stepScore,
  SYNC_STATES,
  syncNote,
} from "./event-day-core";
import { LiveFrame } from "./live-frame";
import { NumberRoll } from "./number-roll";
import { PoolTable } from "./pool-table";
import { ScoreStepper } from "./score-stepper";
import { StatusChip } from "./status-chip";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function render(element: React.ReactElement): ReactTestRenderer {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(element);
  });
  return renderer!;
}

const classed = (renderer: ReactTestRenderer, name: string) =>
  renderer.root.findAll(
    (node) =>
      typeof node.type === "string" &&
      typeof node.props.className === "string" &&
      (node.props.className as string).split(/\s+/).includes(name),
  );

const textOf = (node: { children: unknown[] }): string =>
  node.children
    .map((child) =>
      typeof child === "string"
        ? child
        : textOf(child as { children: unknown[] }),
    )
    .join("");

const team = (name: string, score?: number, flags = {}) => ({
  name,
  score,
  ...flags,
});

const rounds: BracketRoundData[] = [
  {
    id: "qf",
    name: "Quarterfinals",
    matches: [
      {
        id: "qf1",
        status: "final",
        teams: [
          team("Ortega / Lim", 21, { winner: true, followed: true }),
          team("Park / Stone", 15),
        ],
      },
      {
        id: "qf2",
        status: "final",
        teams: [
          team("Haas / Brandt", 21, { winner: true }),
          team("Chen / Smith", 18),
        ],
      },
      {
        id: "qf3",
        status: "final",
        teams: [
          team("Rivera / Cruz", 21, { winner: true }),
          team("Nguyen / Silva", 19),
        ],
      },
      {
        id: "qf4",
        status: "scheduled",
        meta: "Court 3, 3:30 PM",
        note: "Up next",
        teams: [team("Brooks / Moreno"), team("Gomez / Cole")],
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
          team("Ortega / Lim", 18, { followed: true }),
          team("Haas / Brandt", 16),
        ],
      },
      {
        id: "sf2",
        status: "tbd",
        meta: "Court 2, about 4:10 PM",
        teams: [team("Rivera / Cruz"), team("Winner of Court 3")],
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
        teams: [team("Winner of Court 1"), team("Winner of Court 2")],
      },
    ],
  },
];

describe("bracket", () => {
  it("draws its connectors from the data: pairs feed the next round by position", () => {
    const layout = bracketLayout(rounds);
    expect(layout.connectors).toEqual([
      { from: ["qf1", "qf2"], to: "sf1", won: true },
      { from: ["qf3", "qf4"], to: "sf2", won: false },
      { from: ["sf1", "sf2"], to: "f1", won: false },
    ]);
    // The last round feeds nothing, so it draws no connector.
    expect(layout.rounds[2]!.pairs).toEqual([
      { matches: rounds[2]!.matches, feeds: undefined, won: false },
    ]);
  });

  it("a match without a partner still runs on to the match it feeds", () => {
    const odd = bracketLayout([
      { ...rounds[0]!, matches: rounds[0]!.matches.slice(0, 3) },
      rounds[1]!,
    ]);
    expect(odd.connectors[1]).toEqual({ from: ["qf3"], to: "sf2", won: false });
  });

  it("renders one drawn connector per pair that feeds a match, dark on the followed path", () => {
    const renderer = render(<BracketTree label="Coed AA" rounds={rounds} />);
    const joined = classed(renderer, "td-bracket__pair--joined");
    expect(joined.map((node) => node.props["data-feeds"])).toEqual([
      "sf1",
      "sf2",
      "f1",
    ]);
    expect(
      classed(renderer, "td-bracket__pair--won").map(
        (node) => node.props["data-feeds"],
      ),
    ).toEqual(["sf1"]);
  });

  it("outlines the followed team's matches and rings the live one", () => {
    const renderer = render(
      <BracketTree label="Coed AA" mode="tree" rounds={rounds} />,
    );
    const tree = classed(renderer, "td-bracket__tree")[0]!;
    const inTree = (name: string) =>
      tree
        .findAll(
          (node) =>
            typeof node.type === "string" &&
            String(node.props.className ?? "")
              .split(/\s+/)
              .includes(name),
        )
        .map((node) => node.props["data-match"]);
    expect(inTree("td-match--followed")).toEqual(["qf1", "sf1"]);
    expect(inTree("td-match--live")).toEqual(["sf1"]);
  });

  it("a match with an address is one link named by its sentence; others have none", () => {
    const linked = rounds.map((round, index) =>
      index === 1
        ? {
            ...round,
            matches: round.matches.map((match) => ({
              ...match,
              href: `/events/open/matches/${match.id}`,
            })),
          }
        : round,
    );
    const renderer = render(
      <BracketTree label="Coed AA" mode="tree" rounds={linked} />,
    );
    const tree = classed(renderer, "td-bracket__tree")[0]!;
    const links = tree.findAll(
      (node) => node.type === "a" && node.props.className === "td-match__link",
    );
    expect(links.map((link) => link.props.href)).toEqual([
      "/events/open/matches/sf1",
      "/events/open/matches/sf2",
    ]);
    expect(textOf(links[0]!)).toBe(
      bracketMatchLabel(linked[1]!.matches[0]!, "Semifinals"),
    );
  });

  it("says each match in one sentence", () => {
    expect(bracketMatchLabel(rounds[1]!.matches[0]!, "Semifinals")).toBe(
      "Semifinals. Ortega / Lim (following) 18 against Haas / Brandt 16. Live, Set 2. Court 1",
    );
    expect(bracketMatchLabel(rounds[0]!.matches[0]!)).toBe(
      "Ortega / Lim (following) 21, won against Park / Stone 15. Final",
    );
  });

  it("the phone list opens on the round in play", () => {
    expect(defaultBracketRound(rounds)).toBe(1);
    expect(defaultBracketRound([rounds[0]!])).toBe(0);
    const renderer = render(
      <BracketTree label="Coed AA" mode="list" rounds={rounds} />,
    );
    const tabs = renderer.root.findAll(
      (node) => typeof node.type === "string" && node.props.role === "tab",
    );
    expect(tabs.map(textOf)).toEqual(["Quarterfinals", "Semifinals", "Final"]);
    const selected = tabs.filter((tab) =>
      [true, "true"].includes(tab.props["aria-selected"]),
    );
    expect(selected.map(textOf)).toEqual(["Semifinals"]);
  });
});

const pool: PoolRow[] = [
  {
    id: "a",
    team: "Ortega / Lim",
    wins: 1,
    losses: 1,
    diff: 2,
    followed: true,
  },
  { id: "b", team: "Haas / Brandt", wins: 2, losses: 0, diff: 9 },
  { id: "c", team: "Park / Stone", wins: 1, losses: 1, diff: 2 },
  { id: "d", team: "Rivera / Cruz", wins: 0, losses: 2, diff: -13 },
];

describe("pool table", () => {
  it("sorts by wins, losses and point difference; level teams share a place in name order", () => {
    const standings = poolStandings(pool, { advance: 2 });
    expect(standings.map((row) => [row.team, row.rankLabel])).toEqual([
      ["Haas / Brandt", "1"],
      ["Ortega / Lim", "T2"],
      ["Park / Stone", "T2"],
      ["Rivera / Cruz", "4"],
    ]);
    // Both level teams hold place 2, so both are inside the top 2.
    expect(standings.map((row) => row.advances)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(poolRowLabel(standings[1]!)).toBe(
      "Tied for place 2: Ortega / Lim (following), 1 win, 1 loss, point difference +2, advances",
    );
  });

  it("shows the tie and says it", () => {
    const renderer = render(
      <PoolTable advance={2} caption="Pool B" rows={pool} />,
    );
    const ranks = classed(renderer, "td-pool__rank").map(textOf);
    expect(ranks).toEqual([
      "1Place 1",
      "T2Tied for place 2",
      "T2Tied for place 2",
      "4Place 4",
    ]);
  });

  it("re-sorts in place when a result comes in, and only the rows that changed warm", () => {
    const renderer = render(
      <PoolTable advance={2} caption="Pool B" rows={pool} />,
    );
    expect(classed(renderer, "td-pool__row--changed")).toEqual([]);
    const after: PoolRow[] = [
      { ...pool[0]!, wins: 2, diff: 6 },
      pool[1]!,
      pool[2]!,
      { ...pool[3]!, losses: 3, diff: -17 },
    ];
    act(() =>
      renderer.update(<PoolTable advance={2} caption="Pool B" rows={after} />),
    );
    const order = classed(renderer, "td-pool__row").map(
      (node) => node.props["data-row"],
    );
    expect(order).toEqual(["b", "a", "c", "d"]);
    // Ortega / Lim changed record; Park / Stone moved from T2 to 3; the
    // leader did not change and stays cool.
    expect(
      classed(renderer, "td-pool__row--changed").map(
        (node) => node.props["data-row"],
      ),
    ).toEqual(["a", "c", "d"]);
    const spoken = textOf(
      renderer.root.findByProps({ "data-pool-announcement": "" }),
    );
    expect(spoken).toContain("Standings updated.");
    expect(spoken).toContain(
      "Place 2: Ortega / Lim (following), 2 wins, 1 loss",
    );
    expect(spoken).toContain("Place 3: Park / Stone");
  });

  it("poolChanges ignores a team that is new to the pool", () => {
    const before = poolStandings(pool.slice(0, 3));
    expect(poolChanges(before, poolStandings(pool.slice(0, 3)))).toEqual([]);
    expect(poolChanges(before, poolStandings(pool))).toEqual([]);
  });
});

describe("number roll", () => {
  it("gives screen readers the number with its words", () => {
    expect(numberRollText(7, { label: "Court" })).toBe("Court 7");
    expect(numberRollText(18, { unit: "points" })).toBe("18 points");
    expect(numberRollText(4.6, { format: (v) => Number(v).toFixed(2) })).toBe(
      "4.60",
    );
    const renderer = render(<NumberRoll announce label="Court" value={7} />);
    const spoken = renderer.root.findByProps({ "aria-live": "polite" });
    expect(textOf(spoken)).toBe("Court 7");
    expect(spoken.props.className).toBe("td-sr");
    // The rolling digits are decoration for a screen reader.
    expect(
      renderer.root.findAll(
        (node) =>
          typeof node.type === "string" && node.props["aria-hidden"] === "true",
      ).length,
    ).toBeGreaterThan(0);
    act(() => renderer.update(<NumberRoll announce label="Court" value={9} />));
    expect(textOf(renderer.root.findByProps({ "aria-live": "polite" }))).toBe(
      "Court 9",
    );
  });

  it("is silent unless asked to announce", () => {
    const renderer = render(<NumberRoll value={18} />);
    expect(renderer.root.findAllByProps({ "aria-live": "polite" })).toEqual([]);
  });
});

describe("the six states", () => {
  it("every state that shows a note says it in words", () => {
    expect(SYNC_STATES).toHaveLength(7);
    expect(syncNote("ready")).toBeNull();
    expect(syncNote("loading")).toBeNull();
    expect(syncNote("changed")).toBeNull();
    expect(syncNote("updating")?.text).toBe("Updating");
    expect(syncNote("saved", { savedText: "Score saved." })).toEqual({
      tone: "ok",
      text: "Score saved.",
      urgent: false,
    });
    expect(syncNote("offline", { asOf: "10:32 AM" })?.text).toBe(
      "Offline. Showing 10:32 AM",
    );
    expect(syncNote("failed", { reference: "ref_8Q2" })).toEqual({
      tone: "warn",
      text: "Could not load Reference ref_8Q2",
      urgent: true,
    });
  });

  it("the skeleton shows after 250 ms and holds 400 ms", () => {
    expect([SKELETON_DELAY_MS, SKELETON_HOLD_MS]).toEqual([250, 400]);
    vi.useFakeTimers();
    const frame = (state: "loading" | "ready") => (
      <LiveFrame state={state}>
        <p className="answer">Court 7</p>
      </LiveFrame>
    );
    const renderer = render(frame("loading"));
    const skeleton = () => classed(renderer, "td-skeleton").length;
    const answer = () => classed(renderer, "answer").length;
    // A fast answer never shows a skeleton.
    act(() => void vi.advanceTimersByTime(249));
    expect([skeleton(), answer()]).toEqual([0, 1]);
    act(() => void vi.advanceTimersByTime(1));
    expect([skeleton(), answer()]).toEqual([1, 0]);
    // The answer lands 50 ms later; the skeleton still holds its 400 ms.
    act(() => void vi.advanceTimersByTime(50));
    act(() => renderer.update(frame("ready")));
    act(() => void vi.advanceTimersByTime(349));
    expect([skeleton(), answer()]).toEqual([1, 0]);
    act(() => void vi.advanceTimersByTime(1));
    expect([skeleton(), answer()]).toEqual([0, 1]);
  });

  it("failed keeps the content, says so at once and offers one action", () => {
    const onRetry = vi.fn();
    const renderer = render(
      <LiveFrame onRetry={onRetry} reference="ref_8Q2" state="failed">
        <p className="answer">Court 7</p>
      </LiveFrame>,
    );
    expect(classed(renderer, "answer")).toHaveLength(1);
    const alert = renderer.root.findByProps({ role: "alert" });
    expect(textOf(alert)).toContain("Could not load Reference ref_8Q2");
    expect(textOf(alert)).toContain("Try again");
  });

  it("updating draws the line over content that stays readable", () => {
    const renderer = render(
      <LiveFrame state="updating">
        <p className="answer">Court 7</p>
      </LiveFrame>,
    );
    expect(classed(renderer, "td-updating__line")).toHaveLength(1);
    expect(classed(renderer, "answer")).toHaveLength(1);
    expect(classed(renderer, "td-liveframe")[0]!.props["aria-busy"]).toBe(true);
  });
});

describe("status chip, court map and score stepper", () => {
  afterEach(() => vi.useRealTimers());

  it("a status chip always has words, and only live maps to the live chip", () => {
    const renderer = render(<StatusChip tone="live">Live, set 2</StatusChip>);
    const chip = classed(renderer, "td-statuschip")[0]!;
    expect(chip.props.className).toContain("td-chip--live");
    expect(textOf(chip)).toBe("Live, set 2");
    const ok = render(<StatusChip tone="ok">Won 21, 17</StatusChip>);
    expect(classed(ok, "td-statuschip")[0]!.props.className).toContain(
      "td-chip--positive",
    );
  });

  it("the court map has a text equivalent and hides the picture from screen readers", () => {
    const input = { courts: 16, mine: 7, live: [4, 9, 12] };
    expect(courtMapSummary(input)).toBe(
      "16 courts. Your court is 7. Courts 4, 9 and 12 are in play.",
    );
    expect(courtMapSummary({ courts: 2, mine: 2, live: [2] })).toBe(
      "2 courts. Your court is 2, in play now. Court 2 is in play.",
    );
    expect(courtMapSummary({ courts: 1 })).toBe("1 court. No courts in play.");
    const renderer = render(
      <CourtMap {...input} endLabel="Check-in tent" startLabel="Pier end" />,
    );
    expect(textOf(classed(renderer, "td-sr")[0]!)).toBe(
      "16 courts. Your court is 7. Courts 4, 9 and 12 are in play. The row runs from Pier end to Check-in tent.",
    );
    expect(
      classed(renderer, "td-courtmap__grid")[0]!.props["aria-hidden"],
    ).toBe("true");
    expect(classed(renderer, "td-courtmap__court")).toHaveLength(16);
    expect(classed(renderer, "td-courtmap__court--mine")).toHaveLength(1);
    expect(classed(renderer, "td-courtmap__live-dot")).toHaveLength(3);
  });

  it("the score stepper names both buttons, stays inside its limits and takes arrow keys", () => {
    expect(stepScore(0, -1)).toBe(0);
    expect(stepScore(20, 1, { max: 21 })).toBe(21);
    const onChange = vi.fn();
    const renderer = render(
      <ScoreStepper onChange={onChange} team="Ortega / Lim" value={0} />,
    );
    const remove = renderer.root.findByProps({
      "aria-label": "Remove a point from Ortega / Lim",
    });
    const add = renderer.root.findByProps({
      "aria-label": "Add a point for Ortega / Lim",
    });
    expect(remove.props.disabled).toBe(true);
    act(() => add.props.onClick());
    expect(onChange).toHaveBeenLastCalledWith(1, 1);
    const group = renderer.root.findByProps({ role: "group" });
    expect(group.props["aria-label"]).toBe("Ortega / Lim score");
    act(() =>
      group.props.onKeyDown({ key: "ArrowDown", preventDefault: () => {} }),
    );
    // Already at the minimum: nothing is sent.
    expect(onChange).toHaveBeenCalledTimes(1);
    act(() =>
      group.props.onKeyDown({ key: "ArrowUp", preventDefault: () => {} }),
    );
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("the floating label collapses past 8 px of scroll unless controlled", () => {
    expect(floatingLabelCollapsed(0)).toBe(false);
    expect(floatingLabelCollapsed(8)).toBe(false);
    expect(floatingLabelCollapsed(9)).toBe(true);
    expect(floatingLabelCollapsed(400, false)).toBe(false);
    expect(floatingLabelCollapsed(0, true)).toBe(true);
  });
});
