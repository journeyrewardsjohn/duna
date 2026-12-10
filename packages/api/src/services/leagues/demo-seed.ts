/**
 * Demo league seasons, built through the real league services so a demo club
 * shows every state a real club passes through (docs/product/leagues.md):
 *
 * - Thursday Winter League: registration open; teams entered by players
 *   through the real join flow (a demo club's checkout is simulated).
 * - Tuesday Night Coed League: in season, week 4 of 8, weeks 1–3 played.
 * - Fall Doubles League: regular season done, playoffs set.
 * - Summer Sand League: completed, with champions.
 *
 * Dates are relative to `now`. Every state is reached by replaying the real
 * transitions (`replaySeasonTo`), never by writing a status.
 */
import { addDays, weekdayOf, type LeagueNight } from "@duna/league-engine";
import { getDatabase, organizations } from "@duna/db";
import { eq } from "drizzle-orm";
import type { ApiActor } from "../../context";
import { scopesForRoles } from "../../role-scopes";
import { createSeason, replaySeasonTo } from "./lifecycle";
import { joinSeason } from "./registration";
import { localDateOf, type LeagueContext } from "./shared";
import { addLeagueTeam } from "./teams";

export interface LeagueSeedContext {
  /** The club's owner, acting in HQ. */
  readonly owner: ApiActor;
  readonly now?: Date;
  readonly courtIds?: readonly string[];
  readonly venueId?: string;
  /** A league, division or team name as this club calls it. */
  readonly rename?: (name: string) => string;
}

export interface SeededLeagueSeasons {
  readonly registrationOpen: string;
  readonly inSeason: string;
  readonly playoffs: string;
  readonly completed: string;
}

const TEAM_NAMES = [
  "Sandbaggers",
  "Net Results",
  "Dig Deep",
  "Block Party",
  "Side Out",
  "Set to Kill",
  "Ace Ventura",
  "Shank You",
] as const;

function playerActor(personId: string): ApiActor {
  return {
    personId,
    displayName: "Demo player",
    roles: ["player"],
    scopes: [...scopesForRoles(["player"])],
    ageBand: "adult",
    isDemo: false,
  };
}

/** The most recent date on `weekday` at or before `date`. */
function onOrBefore(date: string, weekday: number): string {
  return addDays(date, -((weekdayOf(date) - weekday + 7) % 7));
}

export async function seedDemoLeagueSeasons(
  ctx: LeagueSeedContext,
  organizationId: string,
  people: readonly string[],
): Promise<SeededLeagueSeasons> {
  const now = ctx.now ?? new Date();
  const [organization] = await getDatabase()
    .select({
      timezone: organizations.timezone,
      currency: organizations.currency,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  const timezone = organization?.timezone ?? "America/Los_Angeles";
  const currency = organization?.currency ?? "USD";
  const today = localDateOf(now, timezone);
  const owner: ApiActor = { ...ctx.owner, organizationId };
  let step = 0;
  const context = (label: string): LeagueContext => {
    step += 1;
    return {
      actor: owner,
      organizationId,
      requestId: `demo-seed:league:${label}:${step}:${crypto.randomUUID().slice(0, 8)}`,
      now,
    };
  };
  const courtIds = ctx.courtIds ?? [];
  const named = ctx.rename ?? ((name: string) => name);
  const courts = [0, 1, 2].map((index) => ({
    label: `Court ${index + 1}`,
    ...(courtIds[index] ? { courtId: courtIds[index] } : {}),
  }));
  const pairs = Math.floor(people.length / 2);
  const teamsOf = (wanted: number) => Math.max(2, Math.min(wanted, pairs));
  const night = (weekday: number): LeagueNight => ({
    weekday,
    startsAt: "18:00",
    endsAt: "21:00",
  });
  const base = {
    format: "fixed-teams" as const,
    teamSize: 2,
    timezone,
    ...(ctx.venueId ? { venueId: ctx.venueId } : {}),
    matchMinutes: 45,
    roundsPerWeek: 1,
    matchFormat: { sets: 3 as const, pointsTo: 21 },
    currency,
    priceBasis: "team" as const,
    rosterMin: 2,
    rosterMax: 3,
    subsAllowed: true,
    subApprovalRequired: true,
    tiebreakers: [],
  };
  const enterTeams = async (
    seasonId: string,
    divisionId: string,
    count: number,
  ) => {
    for (let index = 0; index < count; index += 1) {
      await addLeagueTeam(context("team"), {
        seasonId,
        divisionId,
        name: named(TEAM_NAMES[index % TEAM_NAMES.length]!),
        memberPersonIds: [people[index * 2]!, people[index * 2 + 1]!],
      });
    }
  };

  // Registration open: starts in three weeks, players join through checkout.
  const open = await createSeason(context("create-open"), {
    ...base,
    name: named("Thursday Winter League"),
    summary:
      "Doubles on Thursday nights, 6–9 pm. Six weeks and a playoff night.",
    weeks: 6,
    startsOn: onOrBefore(addDays(today, 21), 4),
    nights: [night(4)],
    courts: courts.slice(0, 2),
    priceMinor: 12_000,
    playoff: { teams: 4, thirdPlace: false },
    divisions: [{ name: named("Open"), maxTeams: 8 }],
  });
  await replaySeasonTo(context("open"), {
    seasonId: open.id,
    target: "registration-open",
  });
  const openDivision = open.divisionIds[0]!;
  for (let index = 0; index < Math.min(3, pairs); index += 1) {
    const captain = people[index * 2]!;
    const joined = await joinSeason({
      actor: playerActor(captain),
      seasonId: open.id,
      divisionId: openDivision,
      mode: "team",
      teamName: TEAM_NAMES[index]!,
      successUrl: "https://duna.coach/app?demo=success",
      cancelUrl: "https://duna.coach/app?demo=cancel",
      idempotencyKey: `demo-league-${open.id}-${index}`,
      requestId: context("join").requestId,
      now,
    });
    await joinSeason({
      actor: playerActor(people[index * 2 + 1]!),
      seasonId: open.id,
      divisionId: openDivision,
      mode: "join-team",
      joinCode: joined.joinCode ?? undefined,
      successUrl: "https://duna.coach/app?demo=success",
      cancelUrl: "https://duna.coach/app?demo=cancel",
      idempotencyKey: `demo-league-${open.id}-${index}-mate`,
      requestId: context("join-team").requestId,
      now,
    });
  }

  // In season: week 4 of 8, the first three weeks played.
  const tuesday = onOrBefore(today, 2);
  const running = await createSeason(context("create-running"), {
    ...base,
    name: named("Tuesday Night Coed League"),
    summary:
      "Coed doubles, Tuesdays 6–9 pm. Eight weeks, top four to the playoffs.",
    weeks: 8,
    startsOn: addDays(tuesday, -21),
    nights: [night(2)],
    courts,
    priceMinor: 16_000,
    playoff: { teams: 4, thirdPlace: true },
    divisions: [{ name: named("Coed"), maxTeams: 8 }],
  });
  await replaySeasonTo(context("running"), {
    seasonId: running.id,
    target: "registration-open",
  });
  await enterTeams(running.id, running.divisionIds[0]!, teamsOf(8));
  await replaySeasonTo(context("running"), {
    seasonId: running.id,
    target: "in-season",
    throughWeek: 4,
  });

  // Playoffs: six weeks played, the top four in the bracket.
  const monday = onOrBefore(today, 1);
  const playoffs = await createSeason(context("create-playoffs"), {
    ...base,
    name: named("Fall Doubles League"),
    summary: "Mondays 6–9 pm. The playoffs are this week.",
    weeks: 6,
    startsOn: addDays(monday, -42),
    nights: [night(1)],
    courts: courts.slice(0, 2),
    priceMinor: 14_000,
    playoff: { teams: 4, thirdPlace: false },
    divisions: [{ name: named("Open"), maxTeams: 6 }],
  });
  await enterTeamsAfterOpen(playoffs.id, playoffs.divisionIds[0]!, teamsOf(6));
  await replaySeasonTo(context("playoffs"), {
    seasonId: playoffs.id,
    target: "playoffs",
  });

  // Completed: champions decided.
  const sunday = onOrBefore(today, 0);
  const completed = await createSeason(context("create-completed"), {
    ...base,
    name: named("Summer Sand League"),
    summary: "Sundays 6–9 pm. Four weeks and a final.",
    weeks: 4,
    startsOn: addDays(sunday, -70),
    nights: [night(0)],
    courts: courts.slice(0, 2),
    priceMinor: 10_000,
    playoff: { teams: 2, thirdPlace: false },
    divisions: [{ name: named("Open"), maxTeams: 6 }],
  });
  await enterTeamsAfterOpen(
    completed.id,
    completed.divisionIds[0]!,
    teamsOf(4),
  );
  await replaySeasonTo(context("completed"), {
    seasonId: completed.id,
    target: "completed",
  });

  return {
    registrationOpen: open.id,
    inSeason: running.id,
    playoffs: playoffs.id,
    completed: completed.id,
  };

  async function enterTeamsAfterOpen(
    seasonId: string,
    divisionId: string,
    count: number,
  ) {
    await replaySeasonTo(context("open"), {
      seasonId,
      target: "registration-open",
    });
    await enterTeams(seasonId, divisionId, count);
  }
}
