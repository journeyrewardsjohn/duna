/**
 * Tryouts and teams on the Player web (TEAMS-WEB): the words and the small
 * decisions the pages share, pure so they can be tested. Data comes from
 * `player.trainingTeams.*` (docs/plan/tryouts-teams.md).
 */
import type {
  TrainingTeamsMyResults,
  TrainingTeamsNotices,
  TrainingTeamsOpenTryout,
  TrainingTeamsReveal,
  TrainingTeamsTeamPage,
} from "@duna/api";

export type OpenTryout = TrainingTeamsOpenTryout;
export type TryoutPerson = OpenTryout["people"][number];
export type ResultCard = TrainingTeamsMyResults["items"][number];
export type Notice = TrainingTeamsNotices["items"][number];
export type TeamPage = TrainingTeamsTeamPage;
export type Reveal = TrainingTeamsReveal;
export type MadeReveal = Extract<Reveal, { outcome: "made" }>;
export type NotPlacedReveal = Extract<Reveal, { outcome: "not-placed" }>;
export type ColourKey = TeamPage["colourKey"];
export type Practice = TeamPage["nextPractices"][number];

export const TEAMS_PATH = "/app/teams";
export const resultPath = (resultId: string) =>
  `${TEAMS_PATH}/results/${encodeURIComponent(resultId)}`;
export const teamPath = (teamId: string, personId?: string) =>
  `${TEAMS_PATH}/${encodeURIComponent(teamId)}${
    personId ? `?for=${encodeURIComponent(personId)}` : ""
  }`;

/**
 * The eight team colours (the API's palette, never Solar) on Tideline
 * tokens: the same mapping HQ's team builder uses.
 */
export const TEAM_COLOURS: Readonly<
  Record<ColourKey, { readonly label: string; readonly token: string }>
> = {
  night: { label: "Night Court", token: "var(--td-brand-night-court)" },
  tide: { label: "Tide", token: "var(--td-tide-500)" },
  reef: { label: "Reef", token: "var(--td-sea-400)" },
  kelp: { label: "Kelp", token: "var(--td-sea-700)" },
  dune: { label: "Dune", token: "var(--td-brand-dune)" },
  hardwood: { label: "Hardwood", token: "var(--td-brand-hardwood)" },
  dusk: { label: "Dusk", token: "var(--td-dusk-500)" },
  slate: { label: "Slate", token: "var(--td-ink-400)" },
};

export function teamColour(key: ColourKey) {
  return TEAM_COLOURS[key] ?? TEAM_COLOURS.night;
}

/**
 * Jost never sets a numeral (contract R2): a team name with a digit in it
 * ("16U Tide") is set in the UI face.
 */
export function nameHasDigits(name: string): boolean {
  return /\p{Nd}/u.test(name);
}

function safeZone(timeZone: string | undefined): string {
  if (!timeZone) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
    return timeZone;
  } catch {
    return "UTC";
  }
}

/** "Sun, Dec 13" in the place's own timezone. */
export function dayLabel(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: safeZone(timeZone),
  }).format(new Date(iso));
}

/** "9:00 AM" in the place's own timezone. */
export function clockLabel(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: safeZone(timeZone),
  }).format(new Date(iso));
}

/** "9:00 AM – 11:00 AM PST": the zone is named so a traveller is never off by an hour. */
export function timeRange(
  startsAt: string,
  endsAt: string,
  timeZone?: string,
): string {
  const zone = new Intl.DateTimeFormat("en-US", {
    timeZoneName: "short",
    timeZone: safeZone(timeZone),
  })
    .formatToParts(new Date(startsAt))
    .find((part) => part.type === "timeZoneName")?.value;
  return `${clockLabel(startsAt, timeZone)} – ${clockLabel(endsAt, timeZone)}${
    zone ? ` ${zone}` : ""
  }`;
}

/** The place in one line: "Sunset Beach Club · Courts 1–4, north of the pier". */
export function placeLine(tryout: {
  readonly venueName?: string;
  readonly placeNote?: string;
}): string | undefined {
  const parts = [tryout.venueName, tryout.placeNote].filter(
    (part): part is string => Boolean(part?.trim()),
  );
  return parts.length ? parts.join(" · ") : undefined;
}

export type TryoutState = "open" | "signed-up" | "closed" | "closed-signed-up";

/** Where one person stands with one tryout. */
export function tryoutState(
  tryout: Pick<OpenTryout, "signupOpen">,
  person: Pick<TryoutPerson, "signedUp">,
): TryoutState {
  if (person.signedUp)
    return tryout.signupOpen ? "signed-up" : "closed-signed-up";
  return tryout.signupOpen ? "open" : "closed";
}

/** The state in words, for the person it is about. */
export function tryoutStateWords(
  state: TryoutState,
  person: Pick<TryoutPerson, "self" | "displayName">,
): string {
  const who = person.self ? "You’re" : `${firstName(person.displayName)} is`;
  switch (state) {
    case "signed-up":
    case "closed-signed-up":
      return `${who} signed up`;
    case "closed":
      return "Sign-up is closed";
    default:
      return person.self ? "Not signed up yet" : "Not signed up yet";
  }
}

export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

/**
 * Whose rows a tryout shows. Acting for a junior: only that junior. Their
 * own account: themselves first, then their juniors.
 */
export function peopleFor(
  tryout: Pick<OpenTryout, "people">,
  actingForPersonId: string | null,
): readonly TryoutPerson[] {
  if (actingForPersonId) {
    return tryout.people.filter(
      (person) => person.personId === actingForPersonId,
    );
  }
  return [...tryout.people].sort(
    (a, b) =>
      Number(b.self) - Number(a.self) ||
      a.displayName.localeCompare(b.displayName),
  );
}

/** Result cards for whose account is shown: a junior's only while acting for them. */
export function resultsFor(
  results: readonly ResultCard[],
  actingForPersonId: string | null,
): readonly ResultCard[] {
  return actingForPersonId
    ? results.filter((card) => card.person.personId === actingForPersonId)
    : results;
}

/** Notices about whose account is shown, newest first. */
export function noticesFor(
  notices: readonly Notice[],
  actingForPersonId: string | null,
): readonly Notice[] {
  const shown = actingForPersonId
    ? notices.filter((notice) => notice.aboutPersonId === actingForPersonId)
    : notices;
  return [...shown].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Where a notice goes: the result for "results are in", the team for the quiet ones. */
export function noticeHref(notice: Notice): string {
  if (notice.kind === "results" && notice.resultId)
    return resultPath(notice.resultId);
  if (notice.teamId) return teamPath(notice.teamId, notice.aboutPersonId);
  if (notice.resultId) return resultPath(notice.resultId);
  return TEAMS_PATH;
}

/** One line on a result card. A sealed card never names a team. */
export function resultCardLine(card: ResultCard): string {
  const whose = card.actingAsGuardian
    ? `${firstName(card.person.displayName)}’s result`
    : "Your result";
  switch (card.state) {
    case "sealed":
      return `${whose} is sealed. Open it when you’re ready.`;
    case "opened":
      return `${whose} is open. See the team, or watch the reveal again.`;
    default:
      return `${whose} is in.`;
  }
}

/**
 * The line under the sealed card that says who else got it. A guardian
 * opening a junior's result is told the junior got it too; a junior is told
 * their parent or guardian did.
 */
export function sealedCompanionLine(
  card: Pick<ResultCard, "actingAsGuardian" | "person">,
  viewerIsJunior: boolean,
): string | undefined {
  if (card.actingAsGuardian) {
    const name = firstName(card.person.displayName);
    return `${name} got this too. You can open it together.`;
  }
  if (viewerIsJunior)
    return "Your parent or guardian got this too and can open it with you.";
  return undefined;
}

/** "Replay the reveal" on a team page: the result the API names, if any. */
export function replayHref(
  team: Pick<TeamPage, "resultId">,
): string | undefined {
  return team.resultId ? `${resultPath(team.resultId)}?replay=1` : undefined;
}

/**
 * "Message coach" on a not-placed result: the club's first-message page
 * (`/app/messages?club=<slug>`), only when the API says the club can be
 * messaged.
 */
export function messageClubHref(
  reveal: Pick<NotPlacedReveal, "club">,
): string | undefined {
  return reveal.club
    ? `/app/messages?club=${encodeURIComponent(reveal.club.slug)}`
    : undefined;
}

function zoneLabel(iso: string, timeZone: string): string | undefined {
  return new Intl.DateTimeFormat("en-US", {
    timeZoneName: "short",
    timeZone: safeZone(timeZone),
  })
    .formatToParts(new Date(iso))
    .find((part) => part.type === "timeZoneName")?.value;
}

/**
 * "Published Sat, Nov 28, 6:00 PM" in the program's timezone, with the zone
 * named when it is not the viewer's ("… 6:00 PM PST").
 */
export function publishedLine(
  iso: string,
  timeZone?: string,
  viewerTimeZone?: string,
): string {
  const line = `Published ${dayLabel(iso, timeZone)}, ${clockLabel(iso, timeZone)}`;
  if (!timeZone || !viewerTimeZone) return line;
  const zone = zoneLabel(iso, timeZone);
  return zone && zone !== zoneLabel(iso, viewerTimeZone)
    ? `${line} ${zone}`
    : line;
}

/** "10 on the roster". */
export function rosterCount(count: number): string {
  return `${count} on the roster`;
}
