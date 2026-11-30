/**
 * Seed for the Duna Live integration tests: one club running a tournament
 * day on 16 courts with three divisions.
 *
 * - Open: 16 teams in 4 pools of 4, top 2 of each pool into a single
 *   elimination bracket (drawn without the bracket, as older draws were).
 * - Women: 8 teams, true double elimination.
 * - Juniors: 4 teams of juniors, single elimination. One junior has a
 *   verified guardian; the others have none.
 *
 * The test file must mock `@duna/db` so `getDatabase()` returns `db`.
 */
import type { PGlite } from "@electric-sql/pglite";
import * as schema from "@duna/db/schema";
import {
  generateDoubleElimination,
  generatePoolPlay,
  generateSingleElimination,
  type Bracket,
} from "@duna/league-engine";
import type { drizzle } from "drizzle-orm/pglite";

type Db = ReturnType<typeof drizzle<typeof schema>>;

const uid = (prefix: string, n: number) =>
  `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const live = {
  org: uid("a0000000", 1),
  otherOrg: uid("a0000000", 2),
  owner: uid("b0000000", 1),
  director: uid("b0000000", 2),
  coach: uid("b0000000", 3),
  desk: uid("b0000000", 4),
  scorer: uid("b0000000", 5),
  accountant: uid("b0000000", 6),
  guardian: uid("b0000000", 7),
  spectator: uid("b0000000", 8),
  venue: uid("c0000000", 1),
  session: uid("c0000000", 2),
  otherVenue: uid("c0000000", 3),
  otherSession: uid("c0000000", 4),
  slug: "golden-hour-open",
  courts: Array.from({ length: 16 }, (_, index) => uid("c1000000", index + 1)),
  open: uid("d0000000", 1),
  women: uid("d0000000", 2),
  juniors: uid("d0000000", 3),
  openBracket: uid("d1000000", 1),
  womenBracket: uid("d1000000", 2),
  juniorsBracket: uid("d1000000", 3),
  /** Team ids by division and seed (1-based). */
  team: (division: "open" | "women" | "juniors", seed: number) =>
    uid(
      division === "open"
        ? "e1000000"
        : division === "women"
          ? "e2000000"
          : "e3000000",
      seed,
    ),
  /** The two players of a team (index 0 or 1). */
  player: (
    division: "open" | "women" | "juniors",
    seed: number,
    index: 0 | 1,
  ) =>
    uid(
      division === "open"
        ? "f1000000"
        : division === "women"
          ? "f2000000"
          : "f3000000",
      seed * 2 - 1 + index,
    ),
  now: new Date("2026-12-05T17:00:00.000Z"),
  start: new Date("2026-12-05T17:00:00.000Z"),
} as const;

const SIZES = { open: 16, women: 8, juniors: 4 } as const;

const FIRST = [
  "Mara",
  "Theo",
  "Noa",
  "Kai",
  "Ana",
  "Lena",
  "Iris",
  "Omar",
  "Zoe",
  "Finn",
  "Ada",
  "Hugo",
  "Nina",
  "Eli",
  "Vera",
  "Sami",
];
const LAST = [
  "Lewis",
  "Park",
  "Williams",
  "Ortega",
  "Lim",
  "Brooks",
  "Nakata",
  "Haddad",
];

export function playerName(
  division: "open" | "women" | "juniors",
  seed: number,
  index: 0 | 1,
) {
  const n = seed * 2 - 2 + index;
  const offset = division === "open" ? 0 : division === "women" ? 5 : 11;
  const given = `${FIRST[(n + offset) % FIRST.length]}${division === "open" && n >= FIRST.length ? "a" : ""}`;
  const family = `${LAST[(n * 3 + offset) % LAST.length]}${division === "juniors" ? "son" : ""}`;
  return { given, family, display: `${given} ${family}` };
}

function teamName(division: "open" | "women" | "juniors", seed: number) {
  return `${playerName(division, seed, 0).display} / ${playerName(division, seed, 1).display}`;
}

async function seedDraw(
  db: Db,
  input: {
    divisionId: string;
    bracketId: string;
    generated: Bracket & {
      pools?: Readonly<Record<string, readonly string[]>>;
    };
    schedule: (match: Bracket["matches"][number]) => {
      courtId?: string;
      scheduledAt?: Date;
    };
  },
) {
  const bySeed = new Map(
    input.generated.teams.map((team) => [team.seed, team.id]),
  );
  await db.insert(schema.brackets).values({
    id: input.bracketId,
    divisionId: input.divisionId,
    version: 1,
    format: input.generated.format,
    structure: input.generated as unknown as Record<string, unknown>,
    liveAt: live.now,
    createdAt: live.now,
  });
  await db.insert(schema.matches).values(
    input.generated.matches.map((match) => ({
      id: crypto.randomUUID(),
      divisionId: input.divisionId,
      bracketId: input.bracketId,
      teamAId:
        match.sideA.kind === "seed" ? bySeed.get(match.sideA.seed) : undefined,
      teamBId:
        match.sideB.kind === "seed" ? bySeed.get(match.sideB.seed) : undefined,
      venueId: live.venue,
      status: "scheduled" as const,
      ...input.schedule(match),
      format: {
        logicalId: match.id,
        bracket: match.bracket,
        round: match.round,
        position: match.position,
        sideA: match.sideA,
        sideB: match.sideB,
        ifNecessary: match.ifNecessary,
        label: match.label,
      },
      createdAt: live.now,
      updatedAt: live.now,
    })),
  );
}

/** Resets the database to the tournament at 17:00 UTC, nothing played. */
export async function seedTournament(pg: PGlite, db: Db): Promise<void> {
  await pg.exec(`TRUNCATE organizations, people CASCADE;`);
  await db.insert(schema.organizations).values([
    {
      id: live.org,
      slug: "golden-hour",
      name: "Golden Hour Beach Club",
      currency: "USD",
      timezone: "America/Los_Angeles",
    },
    {
      id: live.otherOrg,
      slug: "other-club",
      name: "Other Club",
      currency: "USD",
      timezone: "UTC",
    },
  ]);
  const staff = [
    [live.owner, "Olive Owner"],
    [live.director, "Dana Director"],
    [live.coach, "Cory Coach"],
    [live.desk, "Fran Desk"],
    [live.scorer, "Sky Scorer"],
    [live.accountant, "Acton Books"],
    [live.guardian, "Gale Guardian"],
    [live.spectator, "Spencer Fan"],
  ] as const;
  const players = (["open", "women", "juniors"] as const).flatMap((division) =>
    Array.from({ length: SIZES[division] }, (_, team) =>
      ([0, 1] as const).map((index) => {
        const name = playerName(division, team + 1, index);
        return {
          id: live.player(division, team + 1, index),
          givenName: name.given,
          familyName: name.family,
          displayName: name.display,
          handle: `${division}-${team + 1}-${index}`,
          isMinor: division === "juniors",
          ageBand: division === "juniors" ? "teen" : "adult",
          avatarUrl: `https://images.example/${division}-${team + 1}-${index}.jpg`,
        };
      }),
    ).flat(),
  );
  await db.insert(schema.people).values([
    ...staff.map(([id, displayName]) => ({
      id,
      displayName,
      handle: displayName.toLowerCase().replace(/\s+/g, "-"),
      ageBand: "adult",
    })),
    ...players,
  ]);
  await db.insert(schema.organizationMemberships).values([
    { organizationId: live.org, personId: live.owner, role: "owner" },
    { organizationId: live.org, personId: live.coach, role: "coach" },
  ]);
  await db.insert(schema.guardianships).values([
    // Juniors' seed 1, first player: a verified guardian.
    {
      guardianId: live.guardian,
      minorId: live.player("juniors", 1, 0),
      relationship: "parent",
      verified: true,
      reviewStatus: "verified",
    },
    // Seed 1, second player: asked, not verified.
    {
      guardianId: live.spectator,
      minorId: live.player("juniors", 1, 1),
      relationship: "parent",
      verified: false,
      reviewStatus: "pending",
    },
  ]);
  await db.insert(schema.venues).values([
    {
      id: live.venue,
      organizationId: live.org,
      slug: "pier",
      name: "Pier Courts",
      timezone: "America/Los_Angeles",
    },
    {
      id: live.otherVenue,
      organizationId: live.otherOrg,
      slug: "other",
      name: "Other Courts",
      timezone: "UTC",
    },
  ]);
  await db.insert(schema.courts).values(
    live.courts.map((id, index) => ({
      id,
      venueId: live.venue,
      name: `Court ${index + 1}`,
      qrToken: `court-${index + 1}`,
    })),
  );
  const end = new Date(live.start.getTime() + 9 * 3_600_000);
  await db.insert(schema.sessions).values([
    {
      id: live.session,
      venueId: live.venue,
      title: "Golden Hour Open",
      slug: live.slug,
      startsAt: live.start,
      endsAt: end,
      timezone: "America/Los_Angeles",
      status: "live",
      capacity: 200,
    },
    {
      id: live.otherSession,
      venueId: live.otherVenue,
      title: "Other Open",
      slug: "other-open",
      startsAt: live.start,
      endsAt: end,
      timezone: "UTC",
      status: "live",
      capacity: 50,
    },
  ]);
  const division = (
    id: string,
    name: string,
    settings: Record<string, unknown>,
  ) => ({
    id,
    sessionId: live.session,
    name,
    discipline: "beach-2s" as const,
    capacity: 64,
    entryFeeMinor: 8000,
    currency: "USD",
    settings,
  });
  await db.insert(schema.divisions).values([
    division(live.open, "Open", {
      tournamentFormat: "single-elimination",
      poolPlay: {
        enabled: true,
        teamsPerPool: 4,
        format: "full",
        teamsAdvancing: 2,
      },
    }),
    division(live.women, "Women", {
      tournamentFormat: "double-elimination-true",
    }),
    division(live.juniors, "Juniors", {
      tournamentFormat: "single-elimination",
    }),
  ]);
  for (const key of ["open", "women", "juniors"] as const) {
    const divisionId = live[key];
    await db.insert(schema.teams).values(
      Array.from({ length: SIZES[key] }, (_, index) => ({
        id: live.team(key, index + 1),
        divisionId,
        name: teamName(key, index + 1),
        seed: index + 1,
      })),
    );
    await db.insert(schema.teamMembers).values(
      Array.from({ length: SIZES[key] }, (_, index) =>
        ([0, 1] as const).map((member) => ({
          teamId: live.team(key, index + 1),
          personId: live.player(key, index + 1, member),
        })),
      ).flat(),
    );
    await db.insert(schema.registrations).values(
      Array.from({ length: SIZES[key] }, (_, index) =>
        ([0, 1] as const).map((member) => ({
          sessionId: live.session,
          divisionId,
          personId: live.player(key, index + 1, member),
          status: "confirmed" as const,
          eligibilityDecision: {},
        })),
      ).flat(),
    );
  }
  const seeded = (key: "open" | "women" | "juniors") =>
    Array.from({ length: SIZES[key] }, (_, index) => ({
      id: live.team(key, index + 1),
      seed: index + 1,
      name: teamName(key, index + 1),
    }));
  const at = (minutes: number) =>
    new Date(live.start.getTime() + minutes * 60_000);
  // Open: Pool A on courts 1-2, B on 5-6, C on 9-10, D on 13-14.
  const pools = generatePoolPlay({
    id: "open",
    teams: seeded("open"),
    poolCount: 4,
  });
  await seedDraw(db, {
    divisionId: live.open,
    bracketId: live.openBracket,
    generated: pools,
    schedule: (match) => {
      const pool = "ABCD".indexOf(match.id.split("-pool-")[1]![0]!);
      return {
        courtId: live.courts[pool * 4 + (match.position - 1)],
        scheduledAt: at((match.round - 1) * 45),
      };
    },
  });
  // Women: first round on courts 3, 4, 7 and 8.
  await seedDraw(db, {
    divisionId: live.women,
    bracketId: live.womenBracket,
    generated: generateDoubleElimination({
      id: "women",
      teams: seeded("women"),
      variant: "true-reset",
    }),
    schedule: (match) =>
      match.bracket === "winners" && match.round === 1
        ? {
            courtId: live.courts[[2, 3, 6, 7][match.position - 1]!],
            scheduledAt: at(0),
          }
        : {},
  });
  // Juniors: semi-finals on courts 11 and 12, the final on 11.
  await seedDraw(db, {
    divisionId: live.juniors,
    bracketId: live.juniorsBracket,
    generated: generateSingleElimination({
      id: "juniors",
      teams: seeded("juniors"),
    }),
    schedule: (match) =>
      match.round === 1
        ? { courtId: live.courts[9 + match.position], scheduledAt: at(0) }
        : { courtId: live.courts[10], scheduledAt: at(60) },
  });
}

/** The Open division's captains paid; one entry is complimentary. */
export async function seedOpenPayments(db: Db): Promise<void> {
  const rows = await db.select().from(schema.registrations);
  for (let seed = 1; seed <= 16; seed += 1) {
    const captain = live.player("open", seed, 0);
    const registration = rows.find((row) => row.personId === captain)!;
    await db.insert(schema.teamEntries).values({
      registrationId: registration.id,
      teamId: live.team("open", seed),
      payingPersonId: captain,
      claimToken: `claim-${seed}`,
      claimExpiresAt: new Date(live.now.getTime() + 86_400_000),
    });
    if (seed === 16) continue; // unpaid
    if (seed === 15) {
      const { eq } = await import("drizzle-orm");
      await db
        .update(schema.registrations)
        .set({ eligibilityDecision: { paymentTreatment: "complimentary" } })
        .where(eq(schema.registrations.id, registration.id));
      continue;
    }
    const orderId = uid("99000000", seed);
    await db.insert(schema.orders).values({
      id: orderId,
      organizationId: live.org,
      buyerPersonId: captain,
      status: "paid",
      currency: "USD",
      subtotalMinor: 8000,
      feeTotalMinor: 400,
      totalMinor: 8400,
      idempotencyKey: `order-${seed}`,
    });
    const { eq } = await import("drizzle-orm");
    await db
      .update(schema.registrations)
      .set({ orderId })
      .where(eq(schema.registrations.id, registration.id));
  }
}
