/**
 * Demo fixtures: "I'm in" and "Can't make it" (owner: B4). The demo
 * player's coming sessions, always a few days ahead of the clock, and who is
 * coming to one of the club's practices. Shaped by
 * `contracts/training-programs.ts`. Nothing here is saved: an answer is
 * returned as if it had been. The hub's sessions are on a group of their
 * own, because the active program's team result is still sealed there.
 */
import { demoOrganization, demoPlayer, demoVenues } from "../demo";
import { demoId } from "./ids";
import { trainingProgramsDemoIds } from "./training-programs";

const id = (n: number) => demoId("training-programs", n);
const DAY = 86_400_000;
const timezone = "America/Los_Angeles";
const skillsGroup = id(6);

type State = "in" | "out" | "waiting" | "ask-again";
type Reason = "ill" | "injured" | "school" | "family" | "travel" | "other";

/** The next days that fall on these UTC weekdays, soonest first. */
function nextDays(now: Date, weekdays: readonly number[], count: number) {
  const midnight = Math.floor(now.getTime() / DAY) * DAY;
  const found: number[] = [];
  for (let ahead = 2; found.length < count; ahead += 1) {
    const day = midnight + ahead * DAY;
    if (weekdays.includes(new Date(day).getUTCDay())) found.push(day);
  }
  return found;
}

export function trainingDemoComing(now: Date, programId?: string) {
  const team = programId === trainingProgramsDemoIds.activeProgram;
  if (programId && !team && programId !== skillsGroup) return [];
  // Tuesday and Thursday in UTC are Monday and Wednesday afternoons there.
  const practices = nextDays(now, [2, 4], 4);
  const [saturday] = nextDays(now, [6], 1);
  const base = {
    programId: team ? trainingProgramsDemoIds.activeProgram : skillsGroup,
    programTitle: team ? "Fall competition build" : "Winter skills group",
    organizationName: demoOrganization.name,
    timezone,
    venueName: demoVenues[0]!.name,
  };
  const at = (day: number, hour: number, hours: number) => ({
    startsAt: new Date(day + hour * 3_600_000).toISOString(),
    endsAt: new Date(day + (hour + hours) * 3_600_000).toISOString(),
  });
  const me = (state: State, answered = state !== "waiting") => [
    {
      personId: demoPlayer.id,
      displayName: demoPlayer.displayName,
      ...(demoPlayer.initials ? { initials: demoPlayer.initials } : {}),
      self: true,
      state,
      ...(answered
        ? { answeredAt: new Date(now.getTime() - DAY).toISOString() }
        : {}),
    },
  ];
  const n = team ? 420 : 400;
  return [
    {
      ...base,
      id: id(n),
      kind: "practice" as const,
      title: "Practice",
      ...at(practices[0]!, 0, 2),
      people: me("waiting"),
    },
    {
      ...base,
      id: id(n + 1),
      kind: "practice" as const,
      title: "Practice",
      ...at(practices[1]!, 0, 2),
      people: me("in"),
    },
    {
      ...base,
      id: id(n + 2),
      kind: "tournament" as const,
      title: "Match day vs [visiting club]",
      ...at(saturday!, 17, 3),
      people: me("ask-again"),
    },
    {
      ...base,
      id: id(n + 3),
      kind: "practice" as const,
      title: "Practice",
      ...at(practices[2]!, 0, 2),
      cancelledReason: "The courts are closed that day",
      people: me("waiting"),
    },
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

const squad: readonly (readonly [string, State, Reason?, string?])[] = [
  ["Ava Moreno", "in"],
  ["Camila Reyes", "in"],
  ["Isla Bennett", "in"],
  ["Kai Nakamura", "in"],
  ["Noelani Kahale", "in"],
  ["Sofia Duarte", "in"],
  ["Zoe Whitfield", "in"],
  ["Lena Brooks", "out", "school", "Band concert that evening."],
  ["Priya Raman", "out", "ill"],
  ["Jade Okafor", "ask-again"],
  ["Harper Quinn", "waiting"],
  ["Mila Novak", "waiting"],
];

export function trainingDemoAnswers(sessionId: string) {
  const people = squad.map(([displayName, state, reason, note], index) => ({
    personId: id(500 + index),
    displayName,
    initials: displayName
      .split(" ")
      .map((part) => part[0])
      .join(""),
    state,
    ...(reason ? { reason } : {}),
    ...(note ? { note } : {}),
  }));
  const count = (...states: State[]) =>
    people.filter((person) => states.includes(person.state)).length;
  return {
    sessionId,
    counts: {
      in: count("in"),
      out: count("out"),
      waiting: count("waiting", "ask-again"),
    },
    people,
  };
}
