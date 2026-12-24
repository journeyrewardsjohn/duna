/**
 * Where a club's entry stands: what is done, what comes next. Pure; read
 * from what the API says, never from what the page did.
 */
import type { ClubEntry, ClubEntryLook } from "@duna/api";

export type StepId = "club" | "look" | "rosters" | "invite";
export type StepState = "done" | "next" | "open" | "later";

/** Teams still in the tournament. */
export const activeTeams = (entry: ClubEntry) =>
  entry.teams.filter(
    (team) => team.status !== "withdrawn" && team.status !== "released",
  );

export const teamsWithoutRoster = (entry: ClubEntry) =>
  activeTeams(entry).filter((team) => !team.rosterSubmittedAt);

/** Paid, or nothing was due: the places are the club's. */
export const isEntered = (entry: ClubEntry) =>
  (entry.payment === "paid" || entry.payment === "nothing-due") &&
  activeTeams(entry).length > 0;

const lookDone = (entry: ClubEntry, look?: ClubEntryLook) =>
  Boolean(entry.club?.logoUrl) || look?.status === "saved";

/**
 * The first step that still needs the director is `next`. The look can be
 * put off without holding anything up; rosters and invitations wait only
 * for what they are made of.
 */
export function entrySteps(
  entry: ClubEntry,
  look: ClubEntryLook | undefined,
  skippedLook: boolean,
): Record<StepId, StepState> {
  const { ready, needEmail, sent, joined } = entry.invitations;
  const invited = ready + needEmail + sent + joined;
  const done: Record<StepId, boolean> = {
    club: Boolean(entry.club),
    look: lookDone(entry, look),
    rosters: teamsWithoutRoster(entry).length === 0,
    invite: invited > 0 && ready + needEmail === 0,
  };
  const can: Record<StepId, boolean> = {
    club: true,
    look: done.club,
    rosters: done.club,
    invite: done.club && invited > 0,
  };
  const order: StepId[] = ["club", "look", "rosters", "invite"];
  const next = order.find(
    (step) => !done[step] && can[step] && !(step === "look" && skippedLook),
  );
  return Object.fromEntries(
    order.map((step) => [
      step,
      done[step]
        ? "done"
        : step === next
          ? "next"
          : can[step]
            ? "open"
            : "later",
    ]),
  ) as Record<StepId, StepState>;
}

const people = (count: number) =>
  `${count} ${count === 1 ? "player" : "players"}`;

/** One line under each step's title. */
export function stepLine(
  step: StepId,
  entry: ClubEntry,
  look: ClubEntryLook | undefined,
): string {
  switch (step) {
    case "club":
      return entry.club
        ? `${entry.club.name} is on Duna`
        : "Free. It keeps your teams, players and tournaments together.";
    case "look":
      return lookDone(entry, look)
        ? "Your logo and colors are set"
        : "Logo, colors and a photo from your website";
    case "rosters": {
      const active = activeTeams(entry);
      const waiting = teamsWithoutRoster(entry).length;
      const total = active.reduce((sum, team) => sum + team.players.length, 0);
      if (waiting === 0)
        return `${people(total)} on ${active.length === 1 ? "1 team" : `${active.length} teams`}`;
      return waiting === active.length
        ? "Send any file you have. Duna sorts out teams and players."
        : `${active.length - waiting} of ${active.length} teams have a roster`;
    }
    case "invite": {
      const { ready, needEmail, sent, joined } = entry.invitations;
      const all = ready + needEmail + sent + joined;
      if (all === 0) return "Once your players are listed";
      if (joined === all) return "Everyone has joined";
      return joined + sent === 0
        ? `${people(all)} to invite`
        : `${joined} joined, ${sent} invited${ready + needEmail ? `, ${ready + needEmail} to go` : ""}`;
    }
  }
}

/** Minutes left on held places, in words. */
export function heldWords(until: string, now: Date): string {
  const minutes = Math.ceil((Date.parse(until) - now.getTime()) / 60_000);
  if (minutes <= 0) return "Your places are about to be released.";
  return `Your places are held for ${minutes} more ${minutes === 1 ? "minute" : "minutes"}.`;
}

/** "3 teams", counting the ones still entered or held. */
export const teamCount = (entry: ClubEntry): string => {
  const count = activeTeams(entry).length;
  return `${count} ${count === 1 ? "team" : "teams"}`;
};
