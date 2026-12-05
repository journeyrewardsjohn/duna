/**
 * From ready to live (H-LIVE): the stages an event passes through, where it
 * is now, the one next action, and whether the stage it is in can still be
 * undone. Pure: `eventView` builds it from what the server answered, the
 * header draws it, and the tests pin the order and the undo rules.
 *
 * Each stage is reached by a person's confirmed action that an existing
 * procedure performs (`publishSession`, `closeEventRegistration`,
 * `finalizeDivisionSeeding` / `finalizeDivisionDraw`,
 * `updateDivisionMatchSchedule`, `publishTournamentLive`,
 * `operator.live.finishEvent`, `confirmResults`). A stage can be undone
 * only while the next one does not depend on it; the words say when it
 * cannot and why.
 *
 * Finished has two halves, which the server names (`phase`): results open
 * (they can still be recorded and corrected) and results confirmed (locked,
 * final placings stored; the owner can reopen them).
 *
 * Scheduled has one step of its own beside the next action (LIVE-FINISH):
 * the schedule can be published to players and the public before the event
 * goes live (`operator.live.publishSchedule`). Go live stays the next step.
 */

export type StageId =
  | "draft"
  | "published"
  | "registration-closed"
  | "seeded"
  | "scheduled"
  | "live"
  | "finished";

export const STAGE_ORDER: readonly StageId[] = [
  "draft",
  "published",
  "registration-closed",
  "seeded",
  "scheduled",
  "live",
  "finished",
];

export const STAGE_LABEL: Readonly<Record<StageId, string>> = {
  draft: "Draft",
  published: "Published",
  "registration-closed": "Registration closed",
  seeded: "Seeded and drawn",
  scheduled: "Scheduled",
  live: "Live",
  finished: "Finished",
};

export interface StageDivision {
  readonly id: string;
  readonly name: string;
  readonly confirmed: number;
  readonly seedsFinal: boolean;
  readonly hasBracket: boolean;
  readonly drawFinal: boolean;
  readonly live: boolean;
  readonly scheduled: number;
  readonly matchCount: number;
}

export interface StageInput {
  readonly status: string;
  /** The event's time has passed. */
  readonly past: boolean;
  /** A tournament or league with divisions. */
  readonly competition: boolean;
  readonly registrationClosed: boolean;
  readonly divisions: readonly StageDivision[];
  /** People entered and not cancelled or refunded. */
  readonly players: number;
  readonly entries: number;
  /** Teams entered in any state but withdrawn (a pending team is an entry). */
  readonly teams?: number;
  readonly canChange: boolean;
  /** Where Duna Live says the event is (`public.live.finalResults`). */
  readonly phase?: StagePhase;
  /** May record results, so may finish the event and confirm results. */
  readonly canResults?: boolean;
  /** The club's owner: may reopen confirmed results. */
  readonly canReopen?: boolean;
  /** When the schedule was published before going live, if it was. */
  readonly schedulePublishedAt?: string;
}

export type StagePhase = "upcoming" | "live" | "finished" | "confirmed";

/** Actions a stage offers beside its one next action. */
export type StageMore = "finish" | "reopen" | "unpublish" | "publish-schedule";

export type StageAction =
  | { readonly kind: "publish" }
  | { readonly kind: "close-registration" }
  | {
      readonly kind: "division";
      readonly divisionId: string;
      readonly label: string;
    }
  | { readonly kind: "schedule"; readonly label: string }
  | { readonly kind: "go-live" }
  | { readonly kind: "desk" }
  | { readonly kind: "confirm-results" }
  | { readonly kind: "none"; readonly why?: string };

export type StageUndo =
  | {
      readonly possible: true;
      readonly words: string;
      /** The control that undoes it, when undoing is one action. */
      readonly action?: "reopen-registration";
      /** Where the work is redone, when undoing means changing it. */
      readonly tab?: "brackets" | "schedule";
    }
  | { readonly possible: false; readonly words: string };

export interface Stage {
  readonly id: StageId;
  readonly label: string;
  readonly state: "done" | "current" | "upcoming";
  /** What this stage means for this event, in a sentence. */
  readonly detail: string;
}

export interface StagesView {
  readonly stages: readonly Stage[];
  readonly current: StageId;
  /** "Stage 3 of 7: Registration closed." */
  readonly summary: string;
  readonly action: StageAction;
  /** Whether the stage the event is in can still be undone. */
  readonly undo: StageUndo;
  /** Finish event, Reopen results, Unpublish: beside the next action. */
  readonly more: readonly StageMore[];
  readonly phase?: StagePhase;
  /** Set once the schedule is published; the header says when. */
  readonly schedulePublishedAt?: string;
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

const seeded = (division: StageDivision) =>
  division.seedsFinal && division.hasBracket && division.drawFinal;
const scheduled = (division: StageDivision) =>
  division.matchCount > 0 && division.scheduled === division.matchCount;

/** The stages this kind of event has: only competitions seed and schedule. */
export function stageIds(competition: boolean): readonly StageId[] {
  return competition
    ? STAGE_ORDER
    : ["draft", "published", "registration-closed", "live", "finished"];
}

/** The furthest stage reached; a stage is reached only after the one before. */
export function currentStage(input: StageInput): StageId {
  if (input.phase === "finished" || input.phase === "confirmed")
    return "finished";
  // Still live in Duna Live after its planned end: it is finished only
  // when a person marks it finished.
  if (
    input.phase === "live" &&
    input.competition &&
    input.status !== "draft" &&
    input.status !== "completed" &&
    input.divisions.length > 0 &&
    input.divisions.every((division) => division.live)
  )
    return "live";
  if (input.status === "completed" || (input.past && input.status !== "draft"))
    return "finished";
  if (input.status === "draft") return "draft";
  const { divisions } = input;
  if (input.competition) {
    if (divisions.length > 0 && divisions.every((division) => division.live))
      return "live";
    if (!input.registrationClosed) return "published";
    if (divisions.length === 0 || !divisions.every(seeded))
      return "registration-closed";
    if (!divisions.every(scheduled)) return "seeded";
    return "scheduled";
  }
  if (input.status === "live") return "live";
  return input.registrationClosed ? "registration-closed" : "published";
}

function detailOf(id: StageId, input: StageInput): string {
  const { divisions } = input;
  switch (id) {
    case "draft":
      return "Private. Only your team can see it.";
    case "published":
      return "The public page is up and registration is open.";
    case "registration-closed":
      return "No new entries or roster changes.";
    case "seeded": {
      const ready = divisions.filter(seeded).length;
      return divisions.length
        ? `${ready} of ${plural(divisions.length, "division")} seeded and drawn.`
        : "Seeds and the draw for each division.";
    }
    case "scheduled": {
      const total = divisions.reduce((sum, d) => sum + d.matchCount, 0);
      const placed = divisions.reduce((sum, d) => sum + d.scheduled, 0);
      const words = total
        ? `${placed} of ${plural(total, "match", "matches")} have a court and a time.`
        : "A court and a time for every match.";
      return input.schedulePublishedAt
        ? `${words} The schedule is published: players and the public see it.`
        : words;
    }
    case "live":
      return input.competition
        ? "Pools, the draw, courts and times are public. The desk is on."
        : "Play is in progress.";
    case "finished":
      return input.phase === "confirmed"
        ? "Results are confirmed and final placings are stored."
        : input.phase === "finished"
          ? "Play is over. Results are open until you confirm them."
          : "Results are final.";
  }
}

function actionOf(current: StageId, input: StageInput): StageAction {
  if (current === "finished") {
    if (input.phase !== "finished") return { kind: "none" };
    return input.canResults
      ? { kind: "confirm-results" }
      : {
          kind: "none",
          why: "Your role can't confirm results. The club's owner, a director or a manager can.",
        };
  }
  // Reading the desk needs no right to change the event.
  if (current === "live")
    return input.competition ? { kind: "desk" } : { kind: "none" };
  if (!input.canChange)
    return {
      kind: "none",
      why: "Your role can't move this event to its next stage. The club's owner or a director can.",
    };
  switch (current) {
    case "draft":
      return { kind: "publish" };
    case "published":
      return input.competition
        ? { kind: "close-registration" }
        : { kind: "none" };
    case "registration-closed": {
      if (!input.competition) return { kind: "none" };
      const pending = input.divisions.find((division) => !seeded(division));
      return pending
        ? {
            kind: "division",
            divisionId: pending.id,
            label: `Seed and draw ${pending.name}`,
          }
        : {
            kind: "none",
            why: "Add a division before seeding. Divisions are set in the event's setup.",
          };
    }
    case "seeded": {
      const pending = input.divisions.find((division) => !scheduled(division));
      return {
        kind: "schedule",
        label: pending ? `Schedule ${pending.name}` : "Schedule matches",
      };
    }
    case "scheduled":
      return { kind: "go-live" };
  }
}

function undoOf(current: StageId, input: StageInput): StageUndo {
  switch (current) {
    case "draft":
      return {
        possible: true,
        words: "Nothing is public yet. Change anything in the event's setup.",
      };
    case "published":
      if (unpublishable(input))
        return {
          possible: true,
          words:
            "Nobody has entered yet, so the event can be unpublished: it goes back to a private draft and leaves the public page.",
        };
      return {
        possible: false,
        words:
          "Publishing can't be undone once people have entered: the public page is up. To take the event down, cancel it in Settings; entrants are refunded.",
      };
    case "registration-closed": {
      const final = input.divisions.filter((division) => division.seedsFinal);
      return final.length
        ? {
            possible: false,
            words: `Registration can't reopen: seeds are final for ${final.map((division) => division.name).join(", ")}, and they depend on the field staying as it is.`,
          }
        : {
            possible: true,
            action: "reopen-registration",
            words:
              "Registration can reopen until a division's seeds are final.",
          };
    }
    case "seeded":
      return {
        possible: true,
        tab: "brackets",
        words:
          "Seeds and the draw can be redone until the event goes live. A new draw replaces the matches and their times.",
      };
    case "scheduled":
      if (input.schedulePublishedAt)
        return {
          possible: false,
          words:
            "Publishing the schedule can't be undone: each entered player was told once. Courts and times can still be moved in Schedule and courts until the event goes live, and the published schedule shows each change.",
        };
      return {
        possible: true,
        tab: "schedule",
        words:
          "Courts and times can be moved until the event goes live. Nobody has been told yet. You can publish the schedule to players before going live.",
      };
    case "live":
      return {
        possible: false,
        words: `Going live can't be undone: ${plural(input.players, "player")} ${input.players === 1 ? "was" : "were"} told. Courts and times now change on the desk, and the teams affected are told each time.`,
      };
    case "finished":
      if (input.phase === "finished")
        return {
          possible: true,
          words:
            "Results are open: record a late score or correct a result, with a reason, until you confirm them.",
        };
      if (input.phase === "confirmed")
        return input.canReopen
          ? {
              possible: true,
              words:
                "You can reopen confirmed results, with a reason, to correct a match. Confirming again stores new placings and works the prize awards out again.",
            }
          : {
              possible: false,
              words:
                "Results are confirmed and locked. Only the club's owner can reopen them, with a reason.",
            };
      return {
        possible: false,
        words:
          "Results are final. A correction is made from Brackets and results, with a reason.",
      };
  }
}

/** Published, nobody entered, nothing drawn: the server lets it go back to a draft. */
function unpublishable(input: StageInput): boolean {
  return (
    input.canChange &&
    input.status !== "draft" &&
    input.entries === 0 &&
    input.players === 0 &&
    (input.teams ?? 0) === 0 &&
    !input.divisions.some((division) => division.live || division.confirmed > 0)
  );
}

function moreOf(current: StageId, input: StageInput): readonly StageMore[] {
  if (current === "live")
    return input.competition && input.canResults ? ["finish"] : [];
  if (current === "finished")
    return input.phase === "confirmed" && input.canReopen ? ["reopen"] : [];
  if (current === "published" || current === "registration-closed")
    return unpublishable(input) ? ["unpublish"] : [];
  // Scheduled and not live: the schedule can go out before the day starts.
  if (current === "scheduled")
    return input.canChange && !input.schedulePublishedAt
      ? ["publish-schedule"]
      : [];
  return [];
}

/** Where the event is, the one next action, and whether it can be undone. */
export function eventStages(input: StageInput): StagesView {
  const ids = stageIds(input.competition);
  const reached = currentStage(input);
  // A simple event has no seeding or scheduling stage to be in.
  const current = ids.includes(reached) ? reached : "registration-closed";
  const index = ids.indexOf(current);
  const stages = ids.map((id, position) => ({
    id,
    label: STAGE_LABEL[id],
    state:
      position < index
        ? ("done" as const)
        : position === index
          ? ("current" as const)
          : ("upcoming" as const),
    detail: detailOf(id, input),
  }));
  return {
    stages,
    current,
    summary: `Stage ${index + 1} of ${ids.length}: ${STAGE_LABEL[current]}.`,
    action: actionOf(current, input),
    undo: undoOf(current, input),
    more: moreOf(current, input),
    ...(input.phase ? { phase: input.phase } : {}),
    ...(input.schedulePublishedAt
      ? { schedulePublishedAt: input.schedulePublishedAt }
      : {}),
  };
}

/* ───────────────────── What each confirmation says ───────────────────── */

export interface PublishFacts {
  readonly title: string;
  readonly when: string;
  readonly venue?: string;
  readonly divisions: readonly {
    readonly name: string;
    readonly fee?: string;
  }[];
  readonly closesAt?: string;
}

/**
 * What publishing makes public, one line each. Fees are named only for
 * people who may see money (the caller leaves `fee` out otherwise): the
 * public page shows them to everyone once it is up.
 */
export function publishRestates(facts: PublishFacts): readonly string[] {
  return [
    `The public page for ${facts.title}: ${facts.when}${facts.venue ? `, at ${facts.venue}` : ""}.`,
    ...(facts.divisions.length
      ? facts.divisions.map(
          (division) =>
            `${division.name} opens for entries${division.fee ? ` at ${division.fee}` : ", at the fee you set"}.`,
        )
      : ["Registration opens."]),
    facts.closesAt
      ? `Entries close ${facts.closesAt}.`
      : "Entries stay open until you close registration or it starts.",
  ];
}

/** Who going live tells, and what it turns on. */
export function goLiveNotifies(input: {
  readonly players: number;
  readonly divisions: number;
  readonly matches: number;
}): { readonly affected: string; readonly description: string } {
  return {
    affected:
      input.players > 0
        ? `${plural(input.players, "player gets", "players get")} their first court and time. The verified guardian of each junior gets the same notice; a junior without one is not sent anything.`
        : "Nobody is entered, so nobody is told.",
    description: `Pools, the draw, courts and times for ${plural(input.matches, "match", "matches")} in ${plural(input.divisions, "division")} appear on the public page and in players' apps, and the event-day desk turns on. This can't be undone.`,
  };
}

/* ───────────────────── Publishing the schedule ───────────────────── */

export interface SchedulePreviewFacts {
  readonly phase: StagePhase;
  readonly publishedAt?: string;
  readonly divisions: readonly {
    readonly id: string;
    readonly name: string;
    readonly matches: number;
    readonly scheduled: number;
    readonly withCourt: number;
  }[];
  readonly blockers: readonly string[];
  readonly peopleTold: number;
  readonly canPublish: boolean;
}

/** "12 matches · 12 with a time · 10 with a court", from the server's counts. */
export function scheduleDivisionWords(
  division: SchedulePreviewFacts["divisions"][number],
): string {
  if (division.matches === 0) return "No matches yet";
  return [
    plural(division.matches, "match", "matches"),
    division.scheduled === division.matches
      ? "all with a time"
      : `${division.scheduled} with a time`,
    division.withCourt === division.matches
      ? "all with a court"
      : `${division.withCourt} with a court`,
  ].join(" · ");
}

/** What players are sent when the schedule is published (the server's notice). */
export const SCHEDULE_NOTICE =
  "The schedule is out. Open your day for your courts and match times.";

/**
 * What publishing the schedule does, who is told and why it cannot be done
 * (already public, or something is missing: the blockers are the server's
 * own sentences and are shown as they are).
 */
export function publishScheduleWords(preview: SchedulePreviewFacts): {
  readonly state: "ready" | "blocked" | "published" | "live";
  readonly told: string;
  readonly sees: string;
} {
  const state = preview.publishedAt
    ? "published"
    : preview.phase !== "upcoming"
      ? "live"
      : preview.canPublish
        ? "ready"
        : "blocked";
  return {
    state,
    told:
      preview.peopleTold > 0
        ? `${plural(preview.peopleTold, "person is", "people are")} told once: "${SCHEDULE_NOTICE}" That counts each entered player; a junior is reached through a verified guardian.`
        : "Nobody is entered, so nobody is told.",
    sees: "Players see their pool or draw and each match's court and time, in their app and on the event's public page. Signed-out visitors see court numbers only while \"Spectators see court numbers\" is on. Scoring and the event-day desk stay off until you go live.",
  };
}

/** What the header says after publishing: how many were sent, how many only recorded. */
export function schedulePublishedWords(result: {
  readonly alreadyPublished: boolean;
  readonly notices: {
    readonly sent: number;
    readonly notConfigured: number;
    readonly skipped: number;
  };
}): string {
  if (result.alreadyPublished)
    return "The schedule was already published. Nobody was told again.";
  const { sent, notConfigured, skipped } = result.notices;
  return [
    "The schedule is published.",
    `${plural(sent, "notice")} sent.`,
    notConfigured
      ? `${notConfigured} recorded only: phone notifications aren't available for your club yet.`
      : "",
    skipped ? `${skipped} not sent.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/* ───────────────── The same steps, from a menu ───────────────── */

/**
 * The steps of an event's life that are not its one next action, as the
 * open event's More menu and a row of the Events list offer them.
 */
export type EventMoreItem =
  "publish-schedule" | "finish" | "confirm" | "reopen" | "unpublish";

export const MORE_LABEL: Readonly<Record<EventMoreItem, string>> = {
  "publish-schedule": "Publish schedule",
  finish: "Finish event",
  confirm: "Confirm results",
  reopen: "Reopen results",
  unpublish: "Unpublish",
};

const MORE_ORDER: readonly EventMoreItem[] = [
  "publish-schedule",
  "finish",
  "confirm",
  "reopen",
  "unpublish",
];

/**
 * What this person may do with the event now: exactly what the stage header
 * offers (the model already left out what the role may not use), so the
 * menu and the header never disagree.
 */
export function eventMoreItems(
  stages: StagesView | undefined,
): readonly EventMoreItem[] {
  if (!stages) return [];
  const has = new Set<EventMoreItem>(stages.more);
  if (stages.action.kind === "confirm-results") has.add("confirm");
  return MORE_ORDER.filter((item) => has.has(item));
}
