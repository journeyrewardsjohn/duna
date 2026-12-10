import type { PersonRole } from "@duna/core";
import type { ApiActor, ApiAgeBand } from "../context";
import { scopesForRoles } from "../role-scopes";
import type { DemoClock } from "./clock";
import type { DemoClubProfile } from "./profile";
import type { DemoRosterPerson } from "./roster";

/** What every seeding step shares. */
export interface DemoSeedContext {
  readonly organizationId: string;
  readonly slug: string;
  readonly clock: DemoClock;
  /** Names, prices, venue and coaches of the club being shown. */
  readonly profile: DemoClubProfile;
  /** The club's Owner (the real HQ user), as a synthetic actor. */
  readonly owner: ApiActor;
  /** Roster key → person id. */
  readonly people: Map<string, string>;
  readonly roster: readonly DemoRosterPerson[];
  venueId?: string;
  courtIds: string[];
  /** Counts for the report. */
  readonly counts: Record<string, number>;
}

let sequence = 0;
/** A request id that names the demo seeder in the audit log. */
export function seedRequest(step: string): string {
  sequence += 1;
  return `demo-seed:${step}:${sequence}:${crypto.randomUUID().slice(0, 8)}`;
}

export function ownerActor(input: {
  readonly personId: string;
  readonly displayName: string;
  readonly organizationId: string;
}): ApiActor {
  const roles: PersonRole[] = ["owner", "player"];
  return {
    personId: input.personId,
    displayName: input.displayName,
    roles,
    organizationId: input.organizationId,
    scopes: [...scopesForRoles(roles)],
    ageBand: "adult",
    isDemo: false,
  };
}

function ageBand(age: number): ApiAgeBand {
  return age < 13 ? "under-13" : age < 18 ? "teen" : "adult";
}

/** A demo person acting for themselves (a purchase, a booking). */
export function personActor(context: DemoSeedContext, key: string): ApiActor {
  const entry = context.roster.find((person) => person.key === key);
  if (!entry) throw new Error(`Unknown demo person ${key}`);
  const guardian = context.roster.some((person) => person.guardianKey === key);
  const roles: PersonRole[] = guardian ? ["player", "guardian"] : ["player"];
  return {
    personId: personId(context, key),
    displayName: `${entry.given} ${entry.family}`,
    roles,
    scopes: [...scopesForRoles(roles)],
    ageBand: ageBand(entry.age),
    isDemo: false,
  };
}

export function personId(context: DemoSeedContext, key: string): string {
  const id = context.people.get(key);
  if (!id) throw new Error(`Demo person ${key} was not seeded`);
  return id;
}

export function count(context: DemoSeedContext, key: string, by = 1) {
  context.counts[key] = (context.counts[key] ?? 0) + by;
}

export const demoUrls = {
  success: "https://duna.coach/app?demo=success",
  cancel: "https://duna.coach/app?demo=cancel",
};
