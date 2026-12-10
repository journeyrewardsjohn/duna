/**
 * Builds a demo club's sample data through the real services, as the club's
 * Owner. Everything is relative to `now` and the same every time.
 */
import { getDatabase, people } from "@duna/db";
import { eq } from "drizzle-orm";
import { seedCatalog, seedPurchases } from "./catalog";
import { DemoClock } from "./clock";
import { type DemoSeedContext, ownerActor } from "./context";
import { seedLeagues } from "./leagues";
import { seedCoachProfiles, seedPeople } from "./people";
import { seedRentals } from "./rentals";
import {
  type DemoPersonaKey,
  demoRoster,
  type DemoRosterPerson,
} from "./roster";
import { seedSessions } from "./sessions";
import { seedTournaments } from "./tournaments";
import { seedFacility } from "./facility";
import { type DemoClubProfile, harborSandsProfile } from "./profile";

export interface DemoSeedResult {
  readonly personas: Readonly<Record<DemoPersonaKey, string>>;
  readonly counts: Readonly<Record<string, number>>;
  readonly milliseconds: number;
}

export async function seedDemoClub(input: {
  readonly organizationId: string;
  readonly slug: string;
  readonly ownerPersonId: string;
  readonly now: Date;
  readonly profile?: DemoClubProfile;
}): Promise<DemoSeedResult> {
  const profile = input.profile ?? harborSandsProfile;
  const started = Date.now();
  const owner = await getDatabase().query.people.findFirst({
    where: eq(people.id, input.ownerPersonId),
    columns: { displayName: true },
  });
  const context: DemoSeedContext = {
    organizationId: input.organizationId,
    slug: input.slug,
    clock: new DemoClock(input.now, profile.timezone),
    profile,
    owner: ownerActor({
      personId: input.ownerPersonId,
      displayName: owner?.displayName ?? "Club owner",
      organizationId: input.organizationId,
    }),
    people: new Map(),
    roster: rosterFor(profile),
    courtIds: [],
    counts: {},
  };
  await seedPeople(context);
  await seedFacility(context);
  const products = await seedCatalog(context);
  await seedPurchases(context, products);
  await seedSessions(context);
  await seedRentals(context);
  await seedTournaments(context);
  await seedLeagues(context);
  if (profile.coachProfiles) await seedCoachProfiles(context);
  const personas = Object.fromEntries(
    demoRoster
      .filter((entry) => entry.persona)
      .map((entry) => [entry.persona!, context.people.get(entry.key)!]),
  ) as Record<DemoPersonaKey, string>;
  return {
    personas,
    counts: context.counts,
    milliseconds: Date.now() - started,
  };
}

/** The sample roster with this club's coaches in the coaches' places. */
function rosterFor(profile: DemoClubProfile): readonly DemoRosterPerson[] {
  let coach = 0;
  return demoRoster.map((entry) => {
    if (entry.role !== "coach") return entry;
    const named = profile.coaches[coach];
    coach += 1;
    if (!named) return entry;
    return { ...entry, given: named.given, family: named.family };
  });
}
