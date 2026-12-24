/**
 * Tryouts and teams in the Player (TEAMS-APP), the pure half: the words and
 * the order of the reveal, where a notice opens, and which sign-up action a
 * person gets. No React Native, so `teams-model.test.ts` reads it directly.
 *
 * Contract: `docs/plan/tryouts-teams.md` (`player.trainingTeams.*`). The
 * reveal's sequence is the Duna Outcomes board's "Made a team" row: the team
 * first, then the coaches, then teammates one by one, then the first
 * practice, then "Meet your team".
 */
import { formatMoney, sessionsFor, sessionsWaiting } from "@duna/core";
import type {
  TrainingProgramsComingSession,
  TrainingTeamsMyResults,
  TrainingTeamsNotices,
  TrainingTeamsOpenTryout,
  TrainingTeamsReveal,
  TrainingTeamsStepDown,
  TrainingTeamsTeamPage,
} from "@duna/api";

export type ResultCard = TrainingTeamsMyResults["items"][number];
export type TeamNotice = TrainingTeamsNotices["items"][number];
export type OpenTryout = TrainingTeamsOpenTryout;
export type TeamPage = TrainingTeamsTeamPage;
export type Reveal = TrainingTeamsReveal;
export type Invitation = NonNullable<
  Extract<Reveal, { outcome: "made" }>["invitation"]
>;
export type DeclineReason = NonNullable<Invitation["declineReason"]>;
export type StepDownOffer = NonNullable<TrainingTeamsStepDown["offer"]>;
export type Practice = TeamPage["nextPractices"][number];
export type ComingSession = TrainingProgramsComingSession;
export type ComingPerson = ComingSession["people"][number];

function formatIn(
  iso: string,
  /** Absent: the device's zone. */
  timeZone: string | undefined,
  options: Intl.DateTimeFormatOptions,
): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      ...options,
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat("en-US", options).format(new Date(iso));
  }
}

/** "Mon, Dec 7", in the session's own timezone. */
export function dayText(iso: string, timeZone: string): string {
  return formatIn(iso, timeZone, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** "4:30 PM", in the session's own timezone. */
export function clockText(iso: string, timeZone: string): string {
  return formatIn(iso, timeZone, { hour: "numeric", minute: "2-digit" });
}

/** "Sat, Dec 13 · 9:00 AM to 11:00 AM". */
export function sessionWhen(session: {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timezone: string;
}): string {
  return `${dayText(session.startsAt, session.timezone)} · ${clockText(session.startsAt, session.timezone)} to ${clockText(session.endsAt, session.timezone)}`;
}

/** Where a session is: the venue and the club's place note, as one line. */
export function placeLine(session: {
  readonly venueName?: string;
  readonly placeNote?: string;
}): string | undefined {
  const parts = [session.venueName, session.placeNote].filter(
    (part): part is string => Boolean(part?.trim()),
  );
  return parts.length ? parts.join(" · ") : undefined;
}

/** The reveal's practice line: "First practice Mon, Dec 7" and "4:30 PM · Venue". */
export function firstPracticeLines(practice: Practice): {
  readonly title: string;
  readonly detail: string;
} {
  return {
    title: `First practice ${dayText(practice.startsAt, practice.timezone)}`,
    detail: [
      clockText(practice.startsAt, practice.timezone),
      practice.venueName,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

/**
 * Which face sets a team's name: Jost for the one title of a screen, except
 * when the club's name for the team has a digit (Jost never sets a numeral),
 * when it is the UI face.
 */
export function nameFace(name: string): "brand" | "ui" {
  return /\d/.test(name) ? "ui" : "brand";
}

export function madeTitle(teamName: string): string {
  return `You made ${teamName}.`;
}

/** "10 on the roster" (the player included). */
export function rosterLine(count: number): string {
  return `${count} on the roster`;
}

function zoneLabel(iso: string, timeZone: string | undefined) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZoneName: "short",
      ...(timeZone ? { timeZone } : {}),
    })
      .formatToParts(new Date(iso))
      .find((part) => part.type === "timeZoneName")?.value;
  } catch {
    return undefined;
  }
}

/**
 * "Published Nov 27, 6:00 PM" in the program's timezone, with the zone named
 * when it is not the device's ("… 6:00 PM PST"). Without a program zone,
 * the device's.
 */
export function publishedLine(
  iso: string,
  timeZone?: string,
  deviceTimeZone?: string,
): string {
  const day = formatIn(iso, timeZone, { month: "short", day: "numeric" });
  const time = formatIn(iso, timeZone, { hour: "numeric", minute: "2-digit" });
  const line = `Published ${day}, ${time}`;
  if (!timeZone) return line;
  const programZone = zoneLabel(iso, timeZone);
  return programZone && programZone !== zoneLabel(iso, deviceTimeZone)
    ? `${line} ${programZone}`
    : line;
}

export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

/**
 * The sealed card's line about the other person who got the result: a
 * guardian reading a junior's result, or a junior whose guardian got it too.
 * Nothing for an adult player.
 */
export function guardianLine(
  card: Pick<ResultCard, "actingAsGuardian" | "person">,
  playerIsJunior: boolean,
): string | undefined {
  if (card.actingAsGuardian)
    return `This is ${firstName(card.person.displayName)}'s result. They got it too, so you can open it together.`;
  if (playerIsJunior)
    return "Your guardian got this too and can open it with you.";
  return undefined;
}

/** Where a notice opens: the result (sealed or not) or the team's page. */
export type NoticeTarget =
  | { readonly route: "teamResult"; readonly targetId: string }
  | {
      readonly route: "team";
      readonly targetId: string;
      readonly personId?: string;
    };

export function noticeTarget(
  notice: TeamNotice,
  selfPersonId: string | undefined,
): NoticeTarget | null {
  if (notice.kind === "results" && notice.resultId)
    return { route: "teamResult", targetId: notice.resultId };
  if (notice.teamId)
    return {
      route: "team",
      targetId: notice.teamId,
      ...(notice.aboutPersonId !== selfPersonId
        ? { personId: notice.aboutPersonId }
        : {}),
    };
  if (notice.resultId)
    return { route: "teamResult", targetId: notice.resultId };
  return null;
}

/** Unread first, then newest; the in-app list. */
export function orderedNotices(
  notices: readonly TeamNotice[],
): readonly TeamNotice[] {
  return [...notices].sort(
    (a, b) =>
      Number(Boolean(a.readAt)) - Number(Boolean(b.readAt)) ||
      b.createdAt.localeCompare(a.createdAt),
  );
}

/** One person's sign-up row on a tryout: what the button does, or why not. */
export interface SignUpRow {
  readonly personId: string;
  /** "You" or the junior's name. */
  readonly label: string;
  readonly signedUp: boolean;
  /**
   * `register` and `finish-paying` open the registration page: a fee, a
   * waiver or a choice of program takes more than one tap.
   */
  readonly action: "sign-up" | "withdraw" | "register" | "finish-paying" | null;
  readonly state: string;
}

function registrationRow(
  tryout: OpenTryout,
  person: OpenTryout["people"][number],
): Pick<SignUpRow, "action" | "state"> {
  // A held place is theirs to finish, even when nothing else is left.
  if (person.registration?.status === "pending-payment") {
    const until = person.registration.heldUntil;
    return {
      action: "finish-paying",
      state: until
        ? `Place held until ${clockText(until, tryout.timezone)}`
        : "Place held for a short time",
    };
  }
  if (!tryout.signupOpen)
    return { action: null, state: "Registration is closed" };
  if (person.fits === "too-young")
    return { action: null, state: "This date is for older players" };
  if (person.fits === "too-old")
    return { action: null, state: "This date is for younger players" };
  if (tryout.placesLeft === 0)
    return { action: null, state: "This date is full" };
  return {
    action: "register",
    state:
      person.fits === "unknown" ? "Needs a birth date" : "Not registered yet",
  };
}

/** The registration page on Duna's website, for one person. */
export function registerPath(tryout: OpenTryout, personId: string): string {
  return `/app/teams/tryouts/${encodeURIComponent(tryout.id)}?program=${encodeURIComponent(tryout.programId)}&for=${encodeURIComponent(personId)}`;
}

/** "$45.00 to register · 14 places left"; only what the club set. */
export function termsLine(tryout: OpenTryout): string | undefined {
  const parts = [
    tryout.feeMinor > 0
      ? `${formatMoney(tryout.feeMinor, tryout.currency)} to register`
      : undefined,
    tryout.placesLeft === undefined ? undefined : placesText(tryout.placesLeft),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

export function placesText(count: number): string {
  if (count === 0) return "No places left";
  return `${count} ${count === 1 ? "place" : "places"} left`;
}

export function signUpRows(tryout: OpenTryout): readonly SignUpRow[] {
  return tryout.people.map((person) => {
    const label = person.self ? "You" : person.displayName;
    if (person.signedUp)
      return {
        personId: person.personId,
        label,
        signedUp: true,
        action: "withdraw" as const,
        state: person.self ? "You're signed up" : "Signed up",
      };
    if (tryout.needsRegistration) {
      const { action, state } = registrationRow(tryout, person);
      return {
        personId: person.personId,
        label,
        signedUp: false,
        action,
        state,
      };
    }
    return {
      personId: person.personId,
      label,
      signedUp: false,
      action: tryout.signupOpen ? ("sign-up" as const) : null,
      state: tryout.signupOpen ? "Not signed up" : "Sign-up is closed",
    };
  });
}

/** The person a call acts for: absent for the caller themself. */
export function actorInput(
  row: Pick<SignUpRow, "personId">,
  tryout: OpenTryout,
): { readonly personId?: string } {
  const person = tryout.people.find((item) => item.personId === row.personId);
  return person && !person.self ? { personId: person.personId } : {};
}

/** A beat of the reveal: when it lands, in milliseconds. */
export interface RevealPlan {
  readonly title: number;
  readonly coaches: number;
  readonly mates: readonly number[];
  readonly practice: number;
  readonly action: number;
  /** Haptics in time order: the mark, the title, one tick per teammate. */
  readonly haptics: readonly {
    readonly at: number;
    readonly kind: "medium" | "success" | "tick";
  }[];
}

/** Teammates shown one by one; the rest are counted in a "more" tile. */
export const MATES_SHOWN = 11;

/**
 * The reveal's order (the board, "Made a team"): the mark is built at 760
 * ms (medium impact), the title lands (success), the coaches, then each
 * teammate 120 ms apart with a light tick, then the first practice, then the
 * button. Reduced motion: everything at once, one success.
 */
export function revealPlan(
  mateCount: number,
  reduceMotion: boolean,
  markBuilt = 760,
): RevealPlan {
  const shown = Math.min(mateCount, MATES_SHOWN);
  if (reduceMotion)
    return {
      title: 0,
      coaches: 0,
      mates: Array.from({ length: shown }, () => 0),
      practice: 0,
      action: 0,
      haptics: [{ at: 0, kind: "success" }],
    };
  const title = markBuilt;
  const coaches = title + 540;
  const firstMate = coaches + 480;
  const mates = Array.from({ length: shown }, (_, i) => firstMate + i * 120);
  const practice = (mates.at(-1) ?? coaches) + 360;
  const action = practice + 240;
  return {
    title,
    coaches,
    mates,
    practice,
    action,
    haptics: [
      { at: markBuilt, kind: "medium" },
      // The title has landed when most of its Rise has run.
      { at: title + 300, kind: "success" },
      ...mates.map((at) => ({ at, kind: "tick" as const })),
    ],
  };
}

/** The teammates the reveal shows: everyone but the person themself. */
export function revealMates(
  reveal: Extract<Reveal, { outcome: "made" }>,
): TeamPage["players"] {
  return reveal.team.players.filter(
    (player) => player.personId !== reveal.person.personId,
  );
}

// -------------------------------------------------------------- answering

export const DECLINE_REASONS: readonly {
  readonly value: DeclineReason;
  readonly label: string;
}[] = [
  { value: "cost", label: "The cost" },
  { value: "travel", label: "The travel" },
  { value: "schedule", label: "The schedule" },
  { value: "other-team", label: "Playing for another team" },
  { value: "other", label: "Something else" },
];

/** Reasons the club may answer with a lower team that has room. */
export function mayStepDown(reason: DeclineReason | undefined): boolean {
  return reason === "cost" || reason === "travel";
}

/** "From $250.00 a month" for what joining costs. */
export function offeringPrice(
  offering: NonNullable<Invitation["offering"]>,
): string | undefined {
  if (offering.fromMinor === undefined || !offering.currency) return undefined;
  const price = formatMoney(offering.fromMinor, offering.currency);
  return offering.recurringInterval
    ? `From ${price} a ${offering.recurringInterval}`
    : `From ${price}`;
}

/** "Answer by Fri, Jan 8, 8:00 PM PST", in the program's zone. */
export function answerByLine(iso: string, timeZone: string): string {
  const zone = zoneLabel(iso, timeZone);
  return `Answer by ${dayText(iso, timeZone)}, ${clockText(iso, timeZone)}${zone ? ` ${zone}` : ""}`;
}

/** Whether a result still waits for the family's yes or no. */
export function needsAnswer(card: Pick<ResultCard, "state" | "answer">) {
  return card.state === "opened" && card.answer === "pending";
}

// -------------------------------------------------------------- coming up

/** A team page's sessions: its program's, answered as the one person. */
export function teamSessions(
  sessions: readonly ComingSession[],
  programId: string,
  personId: string | undefined,
): readonly ComingSession[] {
  return sessionsFor(
    sessions.filter((session) => session.programId === programId),
    personId,
  );
}

/** The next session that still waits for an answer, for Home. */
export function nextToAnswer(
  sessions: readonly ComingSession[],
): ComingSession | undefined {
  return sessions.find((session) => sessionsWaiting([session]) > 0);
}

/** The session with fresh answers in it, in the same place in the list. */
export function withAnswers(
  sessions: readonly ComingSession[],
  next: ComingSession,
): readonly ComingSession[] {
  return sessions.map((session) =>
    session.id === next.id
      ? {
          ...session,
          people: session.people.map(
            (person) =>
              next.people.find((item) => item.personId === person.personId) ??
              person,
          ),
        }
      : session,
  );
}
