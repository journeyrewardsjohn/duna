import type {
  TrainingTeamsAttendee,
  TrainingTeamsChanges,
  TrainingTeamsDraft,
  TrainingTeamsTryout,
} from "@duna/api";

/**
 * Tryouts and the team builder (TEAMS-HQ): the pure part. Words, colours,
 * the changes a person makes to the draft (each one idempotent, so applying
 * it to a draft that already has it changes nothing), and who hears about
 * what. No I/O here; the screens and their test use it.
 */

export type Draft = TrainingTeamsDraft;
export type DraftTeam = Draft["teams"][number];
export type DraftPlayer = Draft["unplaced"][number];
export type TeamCoach = DraftTeam["coaches"][number];
export type ColourKey = DraftTeam["colourKey"];
export type Person = DraftPlayer["person"];
export type Change = TrainingTeamsChanges["items"][number];
export type Tryout = TrainingTeamsTryout;
export type Attendee = TrainingTeamsAttendee;
export type Attendance = Attendee["attendance"];

/** The eight team colours (the API's palette, never Solar) on Tideline tokens. */
export const teamColours: readonly {
  readonly key: ColourKey;
  readonly label: string;
  readonly token: string;
}[] = [
  { key: "night", label: "Night Court", token: "var(--td-brand-night-court)" },
  { key: "tide", label: "Tide", token: "var(--td-tide-500)" },
  { key: "reef", label: "Reef", token: "var(--td-sea-400)" },
  { key: "kelp", label: "Kelp", token: "var(--td-sea-700)" },
  { key: "dune", label: "Dune", token: "var(--td-brand-dune)" },
  { key: "hardwood", label: "Hardwood", token: "var(--td-brand-hardwood)" },
  { key: "dusk", label: "Dusk", token: "var(--td-dusk-500)" },
  { key: "slate", label: "Slate", token: "var(--td-ink-400)" },
];

export function colourOf(key: ColourKey) {
  return teamColours.find((colour) => colour.key === key) ?? teamColours[0]!;
}

/** The first colour no team uses yet (the palette wraps after eight). */
export function nextColour(teams: readonly DraftTeam[]): ColourKey {
  const used = new Set(teams.map((team) => team.colourKey));
  return (
    teamColours.find((colour) => !used.has(colour.key))?.key ??
    teamColours[teams.length % teamColours.length]!.key
  );
}

export const MAX_TEAMS = 24;

/** A coach score, 1 to 5 in half steps, written as "4.5" (never Jost). */
export function scoreWords(score: number | undefined): string | undefined {
  return score === undefined ? undefined : score.toFixed(1);
}

/** The choices of the score control: no score, then 1 to 5 in half steps. */
export const scoreOptions: readonly { value: string; label: string }[] = [
  { value: "none", label: "No score" },
  ...Array.from({ length: 9 }, (_, index) => {
    const value = 1 + index / 2;
    return { value: String(value), label: value.toFixed(1) };
  }),
];

export const attendanceLabels: Record<Attendance, string> = {
  unmarked: "Not marked",
  attended: "Came",
  absent: "Did not attend",
};

export const sourceLabels: Record<Attendee["source"], string> = {
  self: "Signed up",
  guardian: "Signed up by a guardian",
  staff: "Added by staff",
};

/** How a junior appears to teammates: first name and last initial ("Ada L."). */
export function teammateName(person: Person, isMinor: boolean): string {
  if (!isMinor) return person.displayName;
  const [given, ...rest] = person.displayName.trim().split(/\s+/);
  const family = rest.at(-1);
  return family ? `${given} ${family[0]}.` : (given ?? person.displayName);
}

export function playerLimitWords(team: DraftTeam): string {
  const count = team.players.length;
  return team.playerLimit
    ? `${count} of ${team.playerLimit}`
    : `${count} ${count === 1 ? "player" : "players"}`;
}

export function isFull(team: DraftTeam): boolean {
  return (
    team.playerLimit !== undefined && team.players.length >= team.playerLimit
  );
}

export function headCoachOf(team: DraftTeam): TeamCoach | undefined {
  return team.coaches.find((coach) => coach.role === "head");
}

export function teamOfPlayer(
  draft: Draft,
  personId: string,
): DraftTeam | undefined {
  return draft.teams.find((team) =>
    team.players.some((player) => player.person.personId === personId),
  );
}

export function findPlayer(
  draft: Draft,
  personId: string,
): DraftPlayer | undefined {
  for (const team of draft.teams) {
    const found = team.players.find(
      (player) => player.person.personId === personId,
    );
    if (found) return found;
  }
  return draft.unplaced.find((player) => player.person.personId === personId);
}

/** The unplaced list's order: people who came first, then by name. */
export function sortUnplaced(players: readonly DraftPlayer[]): DraftPlayer[] {
  return [...players].sort(
    (a, b) =>
      Number(b.attended) - Number(a.attended) ||
      a.person.displayName.localeCompare(b.person.displayName),
  );
}

// ------------------------------------------------------------- the changes

/** One change a person makes in the builder; each maps to one API write. */
export type DraftOp =
  | {
      readonly kind: "place";
      readonly personId: string;
      readonly teamId: string;
    }
  | {
      readonly kind: "move";
      readonly personId: string;
      readonly teamId: string;
    }
  | {
      readonly kind: "unplace";
      readonly personId: string;
      readonly note?: string;
    }
  | {
      readonly kind: "set-coach";
      readonly teamId: string;
      readonly person: Person;
      readonly role: TeamCoach["role"];
    }
  | {
      readonly kind: "remove-coach";
      readonly teamId: string;
      readonly personId: string;
    }
  | {
      readonly kind: "create-team";
      readonly name: string;
      readonly colourKey: ColourKey;
      readonly playerLimit?: number;
    }
  | { readonly kind: "rename"; readonly teamId: string; readonly name: string }
  | {
      readonly kind: "recolour";
      readonly teamId: string;
      readonly colourKey: ColourKey;
    }
  | {
      readonly kind: "limit";
      readonly teamId: string;
      readonly playerLimit: number | null;
    }
  | { readonly kind: "delete-team"; readonly teamId: string }
  | {
      /** The team offered to a family that declines over cost or travel. */
      readonly kind: "step-down";
      readonly teamId: string;
      readonly stepDownTeamId: string | null;
    }
  | {
      /** Whether families accept their place, and by when. */
      readonly kind: "invitation";
      readonly asksToAccept: boolean;
      readonly answerBy: string | null;
    };

function withoutPlayer(draft: Draft, personId: string): Draft {
  return {
    ...draft,
    teams: draft.teams.map((team) =>
      team.players.some((player) => player.person.personId === personId)
        ? {
            ...team,
            players: team.players.filter(
              (player) => player.person.personId !== personId,
            ),
          }
        : team,
    ),
    unplaced: draft.unplaced.filter(
      (player) => player.person.personId !== personId,
    ),
  };
}

function mapTeam(
  draft: Draft,
  teamId: string,
  change: (team: DraftTeam) => DraftTeam,
): Draft {
  return {
    ...draft,
    teams: draft.teams.map((team) =>
      team.id === teamId ? change(team) : team,
    ),
  };
}

/**
 * The draft with the change made. Idempotent: the server's draft after a
 * saved write already has it, so applying it again changes nothing (and in
 * demo mode, which saves nothing, the screen still shows the change).
 * A team that does not exist yet (create) is left to the server's answer.
 */
export function applyOp(draft: Draft, op: DraftOp): Draft {
  switch (op.kind) {
    case "place":
    case "move": {
      const player = findPlayer(draft, op.personId);
      const target = draft.teams.find((team) => team.id === op.teamId);
      if (!player || !target) return draft;
      if (target.players.some((p) => p.person.personId === op.personId)) {
        return draft;
      }
      return mapTeam(withoutPlayer(draft, op.personId), op.teamId, (team) => ({
        ...team,
        players: [...team.players, player],
      }));
    }
    case "unplace": {
      const player = findPlayer(draft, op.personId);
      if (!player || !teamOfPlayer(draft, op.personId)) return draft;
      const without = withoutPlayer(draft, op.personId);
      return {
        ...without,
        unplaced: sortUnplaced([...without.unplaced, player]),
      };
    }
    case "set-coach":
      return mapTeam(draft, op.teamId, (team) => {
        const others = team.coaches.filter(
          (coach) => coach.person.personId !== op.person.personId,
        );
        const demoted =
          op.role === "head"
            ? others.map((coach) =>
                coach.role === "head"
                  ? { ...coach, role: "assistant" as const }
                  : coach,
              )
            : others;
        const coach = { person: op.person, role: op.role };
        return {
          ...team,
          coaches:
            op.role === "head" ? [coach, ...demoted] : [...demoted, coach],
        };
      });
    case "remove-coach":
      return mapTeam(draft, op.teamId, (team) => ({
        ...team,
        coaches: team.coaches.filter(
          (coach) => coach.person.personId !== op.personId,
        ),
      }));
    case "rename":
      return mapTeam(draft, op.teamId, (team) => ({ ...team, name: op.name }));
    case "recolour":
      return mapTeam(draft, op.teamId, (team) => ({
        ...team,
        colourKey: op.colourKey,
      }));
    case "limit":
      return mapTeam(draft, op.teamId, (team) => {
        const rest = { ...team };
        delete rest.playerLimit;
        return op.playerLimit === null
          ? rest
          : { ...rest, playerLimit: op.playerLimit };
      });
    case "delete-team": {
      const team = draft.teams.find((item) => item.id === op.teamId);
      if (!team) return draft;
      return {
        ...draft,
        teams: draft.teams.filter((item) => item.id !== op.teamId),
        unplaced: sortUnplaced([...draft.unplaced, ...team.players]),
      };
    }
    case "step-down":
      return mapTeam(draft, op.teamId, (team) => {
        const rest = { ...team };
        delete rest.stepDownTeam;
        const lower = draft.teamChoices.find(
          (choice) => choice.teamId === op.stepDownTeamId,
        );
        return lower ? { ...rest, stepDownTeam: lower } : rest;
      });
    case "invitation": {
      const rest = { ...draft };
      delete rest.answerBy;
      return {
        ...rest,
        asksToAccept: op.asksToAccept,
        ...(op.asksToAccept && op.answerBy ? { answerBy: op.answerBy } : {}),
      };
    }
    case "create-team":
      return draft;
  }
}

/** Changes that reach nobody, so they save without a confirmation. */
const quietOps: ReadonlySet<DraftOp["kind"]> = new Set([
  "rename",
  "recolour",
  "limit",
  "step-down",
  "invitation",
]);
export function isQuiet(op: DraftOp): boolean {
  return quietOps.has(op.kind);
}

// ------------------------------------------------------------- the answers

export const answerLabels: Record<
  NonNullable<DraftPlayer["answer"]>,
  string
> = {
  pending: "Waiting for an answer",
  accepted: "Accepted",
  declined: "Declined",
};

export const declineReasonLabels: Record<
  Draft["declined"][number]["reason"],
  string
> = {
  cost: "Cost",
  travel: "Travel",
  schedule: "Schedule",
  "other-team": "Playing for another team",
  other: "Another reason",
};

/** How the families answered so far; only for a published list that asks. */
export function answerCounts(draft: Draft) {
  const players = draft.teams.flatMap((team) => team.players);
  return {
    accepted: players.filter((player) => player.answer === "accepted").length,
    waiting: players.filter((player) => player.answer === "pending").length,
    declined: draft.declined.length,
  };
}

/** "Families accept or decline by Fri 11 Dec, 8:00 PM PST." */
export function invitationWords(draft: Draft): string {
  if (!draft.asksToAccept) {
    return "Players are on their team as soon as you publish. You can ask families to accept first.";
  }
  if (!draft.answerBy) {
    return "Families accept or decline their place. No last day to answer.";
  }
  return `Families accept or decline their place by ${whenWords(draft.answerBy, draft.timezone)} ${zoneName(draft.timezone, new Date(draft.answerBy))}.`;
}

/** Why an answer-by time cannot be used, or nothing. */
export function answerByProblem(
  draft: Pick<Draft, "publishAt">,
  instantMs: number | undefined,
  nowMs: number,
): string | undefined {
  if (instantMs === undefined || Number.isNaN(instantMs)) {
    return "Choose a date and a time.";
  }
  if (instantMs <= nowMs) return "Choose a time that is still to come.";
  if (draft.publishAt && instantMs <= Date.parse(draft.publishAt)) {
    return "Choose a time after the teams are published.";
  }
  return undefined;
}

/** Why a change cannot be made before asking the server, in words; or nothing. */
export function opProblem(draft: Draft, op: DraftOp): string | undefined {
  if (draft.status === "scheduled") {
    return "The teams are scheduled to publish. Unschedule to make changes.";
  }
  if (op.kind === "place" || op.kind === "move") {
    const team = draft.teams.find((item) => item.id === op.teamId);
    if (!team) return "That team is gone. Reload to see the latest teams.";
    if (team.players.some((p) => p.person.personId === op.personId)) {
      return undefined;
    }
    if (isFull(team)) {
      return `${team.name} is full (${team.playerLimit} players). Raise its limit or move someone off first.`;
    }
  }
  if (op.kind === "create-team" && draft.teams.length >= MAX_TEAMS) {
    return `A program holds at most ${MAX_TEAMS} teams.`;
  }
  if (
    op.kind === "create-team" &&
    draft.teams.some(
      (team) => team.name.trim().toLowerCase() === op.name.trim().toLowerCase(),
    )
  ) {
    return `There is already a team called ${op.name.trim()}.`;
  }
  return undefined;
}

/** "Ada and her guardians", for the confirmations after publishing. */
function andGuardians(player: DraftPlayer | undefined, name: string): string {
  return player?.isMinor ? `${name} and their verified guardians` : name;
}

/** Who hears about a change made after publishing, in one sentence. */
export function whoIsTold(draft: Draft, op: DraftOp): string {
  switch (op.kind) {
    case "place": {
      const player = findPlayer(draft, op.personId);
      const name = player?.person.displayName ?? "The player";
      return `${andGuardians(player, name)} get "Tryout results are in" and can open the reveal. Nobody else is notified.`;
    }
    case "move": {
      const player = findPlayer(draft, op.personId);
      const team = draft.teams.find((item) => item.id === op.teamId);
      const name = player?.person.displayName ?? "The player";
      return `${andGuardians(player, name)} get a quiet notice in the app, "You've moved to ${team?.name ?? "the team"}". No push and no second reveal.`;
    }
    case "unplace":
      return "Their result is withdrawn. Nobody is notified: talk to the family yourself.";
    case "set-coach":
    case "remove-coach": {
      const team = draft.teams.find((item) => item.id === op.teamId);
      const count = team?.players.length ?? 0;
      const juniors = team?.players.filter((p) => p.isMinor).length ?? 0;
      return `The ${count} ${count === 1 ? "player" : "players"} on ${team?.name ?? "the team"}${juniors > 0 ? ` and the verified guardians of the ${juniors} ${juniors === 1 ? "junior" : "juniors"}` : ""} get a quiet notice in the app, "Coach update for ${team?.name ?? "the team"}".`;
    }
    default:
      return "Nobody is notified.";
  }
}

/** Who publishing tells: placed players, guardians of juniors, the not placed. */
export function publishAudience(
  draft: Draft,
  notPlaced: { readonly count: number; readonly notify: boolean },
  /** Verified guardians notified, from the publish check (each counted once). */
  guardians?: number,
) {
  const placed = draft.teams.flatMap((team) => team.players);
  const juniors =
    placed.filter((player) => player.isMinor).length +
    (notPlaced.notify
      ? draft.unplaced.filter((player) => player.attended && player.isMinor)
          .length
      : 0);
  const players = placed.length + (notPlaced.notify ? notPlaced.count : 0);
  const parts = [
    `${placed.length} ${placed.length === 1 ? "player" : "players"} on ${draft.teams.length} ${draft.teams.length === 1 ? "team" : "teams"}`,
  ];
  if (notPlaced.count > 0) {
    parts.push(
      notPlaced.notify
        ? `${notPlaced.count} who came and were not placed (the club's note)`
        : `not the ${notPlaced.count} who came and were not placed`,
    );
  }
  const guardianWords =
    guardians === undefined
      ? juniors > 0
        ? `, and the verified guardians of the ${juniors} ${juniors === 1 ? "junior" : "juniors"} among them`
        : ""
      : guardians > 0
        ? `, and ${guardians} verified ${guardians === 1 ? "guardian" : "guardians"} of the juniors among them`
        : juniors > 0
          ? ". No junior among them has a verified guardian to tell"
          : "";
  return {
    players,
    juniors,
    ...(guardians !== undefined ? { guardians } : {}),
    sentence: `${parts.join("; ")}${guardianWords}.`,
  };
}

// --------------------------------------------------------------- the clock

/** "Sat 5 Dec, 9:00 AM" in the program's time zone. */
export function whenWords(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

/** "Sat 21 Nov, 9:00 AM – 12:00 PM PST" for a tryout. */
export function tryoutWhen(
  tryout: Pick<Tryout, "startsAt" | "endsAt" | "timezone">,
): string {
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: tryout.timezone,
  }).format(new Date(tryout.startsAt));
  const time = (iso: string, zone = false) =>
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: tryout.timezone,
      ...(zone ? { timeZoneName: "short" as const } : {}),
    }).format(new Date(iso));
  return `${day}, ${time(tryout.startsAt)} – ${time(tryout.endsAt, true)}`;
}

/** The short name of a zone at an instant ("PST"). */
export function zoneName(timeZone: string, at = new Date()): string {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}

/** "2:14 PM", in the person's own clock (when the draft last saved). */
export function savedAtWords(at: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
}

export const PUBLISH_MIN_LEAD_MS = 60_000;
export const PUBLISH_MAX_LEAD_MS = 90 * 24 * 60 * 60 * 1000;

/** Why a scheduled time cannot be used, or nothing. */
export function publishTimeProblem(
  instantMs: number | undefined,
  nowMs: number,
): string | undefined {
  if (instantMs === undefined || Number.isNaN(instantMs)) {
    return "Choose a date and a time.";
  }
  if (instantMs < nowMs + PUBLISH_MIN_LEAD_MS) {
    return "Choose a time at least a minute from now.";
  }
  if (instantMs > nowMs + PUBLISH_MAX_LEAD_MS) {
    return "Choose a time within the next 90 days.";
  }
  return undefined;
}

// ------------------------------------------------------------- the changes

const changeVerbs: Record<Change["kind"], string> = {
  added: "added to",
  moved: "moved to",
  removed: "removed from",
  "coach-set": "set as coach of",
  "coach-removed": "removed as coach of",
  renamed: "renamed",
  recoloured: "recoloured",
  accepted: "accepted their place on",
  declined: "declined their place on",
};

/** One line of the Changes list ("Ada Moreno moved from Tide to Swell"). */
export function changeWords(
  change: Change,
  teams: readonly DraftTeam[],
): string {
  const team =
    teams.find((item) => item.id === change.teamId)?.name ?? "a team";
  const from = teams.find((item) => item.id === change.fromTeamId)?.name;
  const who = change.person?.displayName ?? "Someone";
  switch (change.kind) {
    case "moved":
      return from
        ? `${who} moved from ${from} to ${team}`
        : `${who} moved to ${team}`;
    case "coach-set":
      return `${who} set as ${change.coachRole === "head" ? "head coach" : "assistant coach"} of ${team}`;
    case "renamed":
      return `${team} renamed`;
    case "recoloured":
      return `${team} given a new colour`;
    default:
      return `${who} ${changeVerbs[change.kind]} ${team}`;
  }
}

/** How many notices a change queued, in words. */
export function noticeWords(count: number): string {
  return count === 0
    ? "Nobody notified"
    : `${count} ${count === 1 ? "person" : "people"} notified`;
}
