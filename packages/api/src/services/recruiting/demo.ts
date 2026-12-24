/** Demo answers: what the real call would say. Nothing is kept. */
import { STARTING_RULEBOOKS } from "@duna/core";
import {
  demoClubAccount,
  demoCollegeAccount,
  demoPublicRecruits,
  demoRecruit,
  demoRecruitCards,
  demoRecruitContact,
  demoRecruitingBoard,
  recruitingDemoColleges,
  recruitingDemoIds,
  demoRecruitingLists,
  demoRecruitingMine,
  demoRecruitingVideos,
  demoRecruitingTournaments,
} from "@duna/core/demo/recruiting";
import type { z } from "zod";
import type {
  RecruitingAccount,
  RecruitingAdmin,
  RecruitingClubBoard,
  RecruitingCollegeSearch,
  RecruitingContact,
  RecruitingFilmPlayback,
  RecruitingMine,
  RecruitingPlayerCard,
  RecruitingPlayerDetail,
  RecruitingPublicPlayers,
  recruitingPublicPlayersInputSchema,
  RecruitingSearch,
  RecruitingSearchResults,
  RecruitingTournaments,
} from "../../contracts/recruiting";
import { foldForSearch } from "../rating-onboarding/universities";
import { notFound } from "../training-programs/shared";
import { searchColleges } from "./colleges";
import { rulebookLabel } from "./rulebooks";

export const mine = (now: Date): RecruitingMine => demoRecruitingMine(now);
export const board = (now: Date): RecruitingClubBoard =>
  demoRecruitingBoard(now);
export const account = (now: Date, college: boolean): RecruitingAccount =>
  college ? demoCollegeAccount(now) : demoClubAccount();

/** The sample colleges can be searched beside the real catalog. */
export async function colleges(input: RecruitingCollegeSearch) {
  const words = foldForSearch(input.q).split(" ").filter(Boolean);
  const samples = Object.values(recruitingDemoColleges).filter(
    (college) =>
      words.length > 0 &&
      words.every((word) => foldForSearch(college.name).includes(word)),
  );
  const real = await searchColleges(input);
  return { colleges: [...samples, ...real.colleges].slice(0, input.limit) };
}

export const lists = () => ({ lists: demoRecruitingLists() });

export function search(
  input: RecruitingSearch,
  now: Date,
): RecruitingSearchResults {
  const query = foldForSearch(input.q);
  const going = input.sessionId
    ? new Set(
        demoRecruitCards(now)
          .filter((card) =>
            demoRecruit(card.person.personId, now)!.tournaments.some(
              (event) => event.sessionId === input.sessionId,
            ),
          )
          .map((card) => card.person.personId),
      )
    : undefined;
  const players = (
    demoRecruitCards(now) as readonly RecruitingPlayerCard[]
  ).filter(
    (card) =>
      (!query ||
        foldForSearch(
          `${card.person.displayName} ${card.clubName} ${card.teamName}`,
        ).includes(query)) &&
      (!input.program || card.programs.includes(input.program)) &&
      (!input.gradYears.length || input.gradYears.includes(card.gradYear!)) &&
      (!input.positions.length ||
        input.positions.some((item) => card.positions.includes(item))) &&
      (!input.countries.length || input.countries.includes(card.country!)) &&
      (!input.states.length || input.states.includes(card.state!)) &&
      (!input.minHeightMm || card.heightMm! >= input.minHeightMm) &&
      (!input.minGpa || card.gpa! >= input.minGpa) &&
      (!input.uncommittedOnly || !card.commitment) &&
      (!input.withFilm || card.hasFilm) &&
      (!input.interestedInUs || card.interestedInYou) &&
      (!input.marked || Boolean(card.favorite)) &&
      (!input.listId || card.listIds.includes(input.listId)) &&
      (!going || going.has(card.person.personId)),
  );
  const by = {
    recent: () => 0,
    class: (a: RecruitingPlayerCard, b: RecruitingPlayerCard) =>
      a.gradYear! - b.gradYear!,
    height: (a: RecruitingPlayerCard, b: RecruitingPlayerCard) =>
      b.heightMm! - a.heightMm!,
    name: (a: RecruitingPlayerCard, b: RecruitingPlayerCard) =>
      a.person.displayName.localeCompare(b.person.displayName),
  }[input.sort];
  return {
    players: [...players].sort(by),
    total: players.length,
    pageSize: 24,
    lists: demoRecruitingLists(),
  };
}

export function player(personId: string, now: Date): RecruitingPlayerDetail {
  const found = demoRecruit(personId, now);
  if (!found) notFound("This player's page is not up right now.");
  return found;
}
export const contact = (personId: string, now: Date): RecruitingContact => {
  const found = player(personId, now);
  return demoRecruitContact(
    found.clubName ?? "Their club",
    found.person.displayName,
  );
};
export const videos = (now: Date) => ({ videos: demoRecruitingVideos(now) });
/** Sample film has a name and a length, and nothing to play. */
export function playFilm(
  input: { readonly personId: string; readonly videoId: string },
  now: Date,
): RecruitingFilmPlayback {
  const film = player(input.personId, now).films.find(
    (item) => item.videoId === input.videoId,
  );
  if (!film) notFound("This film isn't on the player's page any more.");
  return { title: film.title };
}

export const tournaments = (
  now: Date,
  input: Parameters<typeof demoRecruitingTournaments>[1],
): RecruitingTournaments => demoRecruitingTournaments(now, input);

export function publicPlayers(
  input: z.infer<typeof recruitingPublicPlayersInputSchema>,
  now: Date,
): RecruitingPublicPlayers {
  const players = demoPublicRecruits(now).filter(
    (item) =>
      (!input.gradYear || item.gradYear === input.gradYear) &&
      (!input.program || item.programs.includes(input.program)) &&
      (!input.position || item.positions.includes(input.position)) &&
      (!input.country || item.country === input.country) &&
      (!input.state || item.state === input.state),
  );
  return { players, total: players.length, pageSize: 30 };
}

export function admin(now: Date): RecruitingAdmin {
  const current = STARTING_RULEBOOKS[0]!;
  return {
    accounts: [
      {
        organizationId: recruitingDemoIds.pendingAccount,
        name: "Lakeshore Volleyball",
        college: recruitingDemoColleges.lakeshore,
        programs: ["womens-indoor"],
        status: "pending",
        askedBy: {
          personId: recruitingDemoIds.coach,
          displayName: "Reese Halloran",
          initials: "RH",
        },
        email: "reese@lakeshore.example.test",
        schoolEmail: true,
        roleTitle: "Head coach",
        staffPageUrl: "https://athletics.example.test/staff",
        createdAt: new Date(now.getTime() - 86_400_000).toISOString(),
      },
    ],
    proposals: [
      {
        id: recruitingDemoIds.proposal,
        key: current.key,
        summary:
          "Sample proposal: the June contact days move from June 25-28 to June 24-27. Read the file before you approve it.",
        sources: current.sources.map(({ title, url }) => ({ title, url })),
        current,
        proposed: {
          ...current,
          periods: current.periods.map((period) =>
            period.start === "2027-06-25"
              ? { ...period, start: "2027-06-24", end: "2027-06-27" }
              : period,
          ),
        },
        createdAt: now.toISOString(),
      },
    ],
    checks: STARTING_RULEBOOKS.map((book, index) => ({
      key: book.key,
      label: rulebookLabel(book),
      result: index === 0 ? "change-found" : "no-change",
      checkedAt: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
      overdue: false,
    })),
    aiConfigured: false,
  };
}
