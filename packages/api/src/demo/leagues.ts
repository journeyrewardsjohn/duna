/**
 * Demo leagues: real league seasons built through the league services
 * (`seedDemoLeagueSeasons`, docs/product/leagues.md), one in each state a
 * club passes through. Kept in this one module so the rest of the seeder
 * never reaches into league internals.
 *
 * - Thursday Winter League: registration open, teams entered through the
 *   real join flow (the demo club's checkout is simulated).
 * - Tuesday Night Coed League: in season, week 4 of 8, weeks 1–3 played.
 * - Fall Doubles League: playoffs set from the standings.
 * - Summer Sand League: completed, with champions.
 */
import { seedDemoLeagueSeasons } from "../services/leagues";
import type { DemoSeedContext } from "./context";
import { count } from "./context";
import { profileName } from "./profile";
import { demoPlayers } from "./roster";

export async function seedLeagues(context: DemoSeedContext): Promise<void> {
  // Adults only: a junior joins a league through a guardian.
  const people = demoPlayers
    .filter((person) => person.age >= 18)
    .flatMap((person) => context.people.get(person.key) ?? []);
  await seedDemoLeagueSeasons(
    {
      owner: context.owner,
      now: context.clock.now,
      courtIds: context.courtIds,
      rename: (name) => profileName(context.profile, name),
      ...(context.venueId ? { venueId: context.venueId } : {}),
    },
    context.organizationId,
    people,
  );
  count(context, "leagues", 4);
}
