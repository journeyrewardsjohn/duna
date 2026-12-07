/**
 * The demo club's people. No service creates a sample person (people come
 * from sign-in or an invitation that sends a message), so they are written
 * directly, each offline by construction: `demo_organization_id` set, an
 * `@example.invalid` address, no phone and a private profile (the database
 * check `people_demo_offline` refuses anything else).
 */
import {
  getDatabase,
  guardianships,
  householdMembers,
  households,
  organizationMemberships,
  organizationParticipants,
  people,
  ratings,
} from "@duna/db";
import { count, type DemoSeedContext } from "./context";
import type { DemoRosterPerson } from "./roster";

export const DEMO_EMAIL_DOMAIN = "example.invalid";

function handleFor(context: DemoSeedContext, entry: DemoRosterPerson) {
  return `${entry.key}-${context.organizationId.replaceAll("-", "").slice(0, 10)}`.slice(
    0,
    48,
  );
}

export function demoPersonRow(
  context: DemoSeedContext,
  entry: DemoRosterPerson,
  id: string,
): typeof people.$inferInsert {
  const minor = entry.age < 18;
  const handle = handleFor(context, entry);
  return {
    id,
    demoOrganizationId: context.organizationId,
    email: `${handle}@${DEMO_EMAIL_DOMAIN}`,
    phoneE164: null,
    givenName: entry.given,
    familyName: entry.family,
    displayName: `${entry.given} ${entry.family}`,
    handle,
    genderCategory: entry.gender,
    birthDate: context.clock.birthDate(
      entry.age,
      (entry.key.length * 37) % 300,
    ),
    isMinor: minor,
    ageBand: entry.age < 13 ? "under-13" : minor ? "teen" : "adult",
    ageVerifiedAt: context.clock.now,
    parentalConsentAt: minor
      ? context.clock.day(-entry.joinedDaysAgo, 9).at
      : null,
    profileVisibility: "private",
    playingExperience: entry.experience,
    yearsPlaying: entry.yearsPlaying,
    profileOnboardingStatus: "complete",
    profileOnboardingCompletedAt: context.clock.day(-entry.joinedDaysAgo, 10)
      .at,
    createdAt: context.clock.day(-entry.joinedDaysAgo, 10).at,
  };
}

export async function seedPeople(context: DemoSeedContext): Promise<void> {
  const database = getDatabase();
  const { roster, organizationId, clock } = context;
  for (const entry of roster)
    context.people.set(entry.key, crypto.randomUUID());
  const id = (key: string) => context.people.get(key)!;
  const householdIds = new Map<string, string>();
  for (const entry of roster) {
    if (entry.household && !householdIds.has(entry.household)) {
      householdIds.set(entry.household, crypto.randomUUID());
    }
  }
  const guardianOf = new Map(
    roster
      .filter((entry) => entry.household && !entry.guardianKey)
      .map((entry) => [entry.household!, entry.key]),
  );
  await database.batch([
    database
      .insert(people)
      .values(
        roster.map((entry) => demoPersonRow(context, entry, id(entry.key))),
      ),
    database.insert(organizationParticipants).values(
      roster
        .filter(
          (entry) => entry.role !== "coach" && entry.role !== "front-desk",
        )
        .map((entry) => ({
          organizationId,
          personId: id(entry.key),
          relationship: entry.membership ? "member" : "player",
          status: "active",
          addedByPersonId: context.owner.personId,
          joinedAt: clock.day(-entry.joinedDaysAgo, 10).at,
          createdAt: clock.day(-entry.joinedDaysAgo, 10).at,
        })),
    ),
    database.insert(organizationMemberships).values(
      roster
        .filter(
          (entry) => entry.role === "coach" || entry.role === "front-desk",
        )
        .map((entry) => ({
          organizationId,
          personId: id(entry.key),
          role:
            entry.role === "coach"
              ? ("coach" as const)
              : ("front-desk" as const),
          scopes: [],
          active: true,
          createdAt: clock.day(-entry.joinedDaysAgo, 10).at,
        })),
    ),
    database.insert(ratings).values(
      roster
        .filter((entry) => entry.rating !== undefined)
        .map((entry) => ({
          personId: id(entry.key),
          discipline: "beach-2s" as const,
          mu: entry.rating! * 200,
          phi: 120,
          sigma: 0.06,
          display: entry.rating!,
          confidence:
            entry.joinedDaysAgo > 300
              ? ("Reliable" as const)
              : entry.joinedDaysAgo > 60
                ? ("Developing" as const)
                : ("Provisional" as const),
          current52WeekPeak: Math.min(8, entry.rating! + 0.3),
          ratedMatches: Math.min(120, Math.round(entry.joinedDaysAgo / 9)),
        })),
    ),
    database.insert(households).values(
      [...householdIds].map(([name, householdId]) => ({
        id: householdId,
        name: `${name} household`,
        createdByPersonId: id(guardianOf.get(name)!),
        createdAt: clock.day(-400, 10).at,
      })),
    ),
    database.insert(householdMembers).values(
      roster
        .filter((entry) => entry.household)
        .map((entry) => {
          const guardianKey = guardianOf.get(entry.household!)!;
          const child = entry.role === "junior";
          return {
            householdId: householdIds.get(entry.household!)!,
            personId: id(entry.key),
            role: entry.guardianKey ? (child ? "child" : "teen") : "guardian",
            accountHolderPersonId: child ? id(guardianKey) : null,
            status: "active",
          };
        }),
    ),
    database.insert(guardianships).values(
      roster
        .filter((entry) => entry.guardianKey)
        .map((entry) => ({
          guardianId: id(entry.guardianKey!),
          minorId: id(entry.key),
          relationship: "parent",
          verified: true,
          emergencyContact: true,
          canApproveSpending: true,
          reviewStatus: "verified",
          reviewedByPersonId: context.owner.personId,
          reviewedAt: clock.day(-entry.joinedDaysAgo, 11).at,
          verifiedAt: clock.day(-entry.joinedDaysAgo, 11).at,
        })),
    ),
  ]);
  count(context, "people", roster.length);
  count(context, "households", householdIds.size);
  count(context, "juniors", roster.filter((entry) => entry.age < 18).length);
}
