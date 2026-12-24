/**
 * The open listing: players who asked for it, as little as helps a college
 * find them. No club, school, film, schedule or contact.
 */
import type { RecruitingPosition, RecruitingProgram } from "@duna/core";
import {
  getDatabase,
  people,
  playerAthletics,
  recruitingProfiles,
} from "@duna/db";
import { and, arrayOverlaps, asc, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import type {
  recruitingPublicPlayersInputSchema,
  RecruitingPublicPlayers,
} from "../../contracts/recruiting";
import { initials } from "../training-programs/shared";
import { commitmentOf, publicName, visibleToColleges } from "./shared";

const PAGE = 30;

export async function publicPlayers(
  input: z.infer<typeof recruitingPublicPlayersInputSchema>,
): Promise<RecruitingPublicPlayers> {
  // The primary: a page taken down is gone at once.
  const rows = await getDatabase()
    .select({
      person: people,
      profile: recruitingProfiles,
      athletics: playerAthletics,
      total: sql<number>`count(*) over()::int`,
    })
    .from(recruitingProfiles)
    .innerJoin(people, eq(people.id, recruitingProfiles.personId))
    .leftJoin(
      playerAthletics,
      eq(playerAthletics.personId, recruitingProfiles.personId),
    )
    .where(
      and(
        visibleToColleges(),
        eq(recruitingProfiles.listedPublicly, true),
        input.gradYear
          ? eq(playerAthletics.hsGraduationYear, input.gradYear)
          : undefined,
        input.program
          ? arrayOverlaps(recruitingProfiles.programs, [input.program])
          : undefined,
        input.position
          ? arrayOverlaps(recruitingProfiles.positions, [input.position])
          : undefined,
        input.country
          ? eq(recruitingProfiles.homeCountry, input.country)
          : undefined,
        input.state ? eq(recruitingProfiles.homeState, input.state) : undefined,
      ),
    )
    .orderBy(
      sql`${playerAthletics.hsGraduationYear} asc nulls last`,
      asc(people.displayName),
      asc(people.id),
    )
    .limit(PAGE)
    .offset(input.page * PAGE);
  return {
    players: rows.map(({ person, profile, athletics }) => {
      const name = publicName(person);
      const commitment = commitmentOf(athletics ?? undefined);
      return {
        name,
        initials: initials(name),
        ...(athletics?.hsGraduationYear
          ? { gradYear: athletics.hsGraduationYear }
          : {}),
        programs: profile.programs as RecruitingProgram[],
        positions: profile.positions as RecruitingPosition[],
        ...(profile.homeCountry ? { country: profile.homeCountry } : {}),
        ...(profile.homeState ? { state: profile.homeState } : {}),
        ...(person.heightMillimeters
          ? { heightMm: person.heightMillimeters }
          : {}),
        ...(commitment ? { committedTo: commitment.collegeName } : {}),
      };
    }),
    total: rows[0]?.total ?? 0,
    pageSize: PAGE,
  };
}
