/**
 * Duna Rating against every real migration in in-memory Postgres: a Super
 * Admin edit replays the ratings, records the before and after, and tells
 * everyone involved; a level crossed upward pushes once and only once.
 */
import * as schema from "@duna/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { stubPush } from "../live/live-event.test-support";
import { celebrateLevelUps } from "./level-ups";
import { currentDunaRatings, rebuildDunaRatingProjection } from "./projection";
import { editMatchResult, previewMatchResultEdit } from "./result-edits";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const now = new Date("2026-12-07T18:00:00.000Z");
const id = (n: number) =>
  `7d000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const admin = id(1);
const players = [id(11), id(12), id(13), id(14)] as const;
const teamA = id(21);
const teamB = id(22);
const match = id(31);

describe("Duna Rating corrections and level-ups", () => {
  let push: ReturnType<typeof stubPush>;

  beforeAll(async () => {
    await applyAllMigrations(pg);
    push = stubPush(vi, true);
    await pg.exec(`
      INSERT INTO people (id, display_name, handle) VALUES
        ('${admin}', 'Admin', 'admin'),
        ('${players[0]}', 'Ana Lima', 'ana'),
        ('${players[1]}', 'Bea Cruz', 'bea'),
        ('${players[2]}', 'Cy Park', 'cy'),
        ('${players[3]}', 'Di Moss', 'di');
      INSERT INTO teams (id, name) VALUES ('${teamA}', 'A'), ('${teamB}', 'B');
      INSERT INTO team_members (team_id, person_id) VALUES
        ('${teamA}', '${players[0]}'), ('${teamA}', '${players[1]}'),
        ('${teamB}', '${players[2]}'), ('${teamB}', '${players[3]}');
      INSERT INTO messaging_push_devices (person_id, app, platform, expo_push_token)
        VALUES ('${players[2]}', 'player', 'ios', 'ExponentPushToken[cy]');
      INSERT INTO matches (id, team_a_id, team_b_id, status, format, verification,
          verification_weight_bps, winner_team_id, rating_eligible, rating_evidence,
          rating_applied_at, completed_at)
        VALUES ('${match}', '${teamA}', '${teamB}', 'verified', '{}', 'both-confirmed',
          10000, '${teamA}', true,
          '{"setScores":[{"a":21,"b":15},{"a":21,"b":17}],"actualTeamA":0.9,"pointShareTeamA":0.57,"marginMultiplier":1.05}',
          '2026-11-30T18:00:00Z', '2026-11-30T17:00:00Z');
    `);
    await rebuildDunaRatingProjection({
      reason: "seed",
      requestId: "seed",
      now,
    });
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("previews, then edits a confirmed result: replay, audit and notices", async () => {
    const sets = [
      { a: 15, b: 21 },
      { a: 17, b: 21 },
    ];
    const preview = await previewMatchResultEdit({
      matchId: match,
      change: { kind: "edit", sets },
      now,
    });
    const cy = preview.participants.find((row) => row.personId === players[2])!;
    expect(cy.projected!).toBeGreaterThan(cy.current!);

    const outcome = await editMatchResult({
      actorPersonId: admin,
      matchId: match,
      sets,
      reason: "Support confirmed the scores were entered the wrong way round.",
      idempotencyKey: "support-ticket-4417",
      notify: true,
      requestId: "request-1",
      now,
    });
    expect(outcome.via).toBe("duna-rating");
    const cyEffect = outcome.ratingEffect.find(
      (row) => row.personId === players[2],
    )!;
    expect(cyEffect.after).toBeCloseTo(cy.projected!, 2);

    const [stored] = await db
      .select()
      .from(schema.matches)
      .where(eq(schema.matches.id, match));
    expect(stored!.winnerTeamId).toBe(teamB);
    expect(stored!.correctedByPersonId).toBe(admin);
    const [correction] = await db.select().from(schema.matchResultCorrections);
    expect(correction!.before).toMatchObject({
      sets: [
        { a: 21, b: 15 },
        { a: 21, b: 17 },
      ],
    });
    expect(correction!.after).toMatchObject({ sets });

    const inApp = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.channel, "in-app"));
    expect(inApp).toHaveLength(4);
    const cyNotice = inApp.find((row) => row.recipientPersonId === players[2])!;
    // Their own side first: they won 21-15, 21-17.
    expect(cyNotice.body).toContain("from 15-21, 17-21 to 21-15, 21-17");
    expect(cyNotice.body).toContain("Your Duna Rating moved from");
    expect(
      push.sent.some((message) => message.to === "ExponentPushToken[cy]"),
    ).toBe(true);

    // The same request again changes nothing.
    const again = await editMatchResult({
      actorPersonId: admin,
      matchId: match,
      sets,
      reason: "Support confirmed the scores were entered the wrong way round.",
      idempotencyKey: "support-ticket-4417",
      notify: true,
      requestId: "request-2",
      now,
    });
    expect(again.correctionId).toBe(outcome.correctionId);
    expect(await db.select().from(schema.matchResultCorrections)).toHaveLength(
      1,
    );
  });

  it("keeps each rating as of its last result and ages it only when read", async () => {
    const [row] = await db
      .select()
      .from(schema.ratings)
      .where(eq(schema.ratings.personId, players[0]));
    expect(row!.lastResultAt?.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(row!.verifiedFloor).toBeNull();
    const fiveYearsOn = new Date("2031-11-30T17:00:00.000Z");
    const [now5] = (
      await currentDunaRatings([players[0]], fiveYearsOn)
    ).values();
    // Two years past the three-year mark: 0.1 a year off.
    expect(now5).toBeCloseTo(row!.display - 0.2, 2);
    const [today] = (await currentDunaRatings([players[0]], now)).values();
    expect(today).toBe(row!.display);
  });

  it("pushes a level-up once, never again for the same level, never on a drop", async () => {
    const before = push.sent.length;
    const cross = {
      personId: players[2],
      before: 3.9,
      after: 4.05,
      matchId: match,
    };
    expect(
      await celebrateLevelUps({ moves: [cross], source: "match", now }),
    ).toBe(1);
    expect(
      await celebrateLevelUps({ moves: [cross], source: "match", now }),
    ).toBe(0);
    expect(
      await celebrateLevelUps({
        moves: [{ ...cross, before: 4.2, after: 3.8 }],
        source: "match",
        now,
      }),
    ).toBe(0);
    const levelPushes = push.sent
      .slice(before)
      .filter((message) => message.data.kind === "duna-rating-level-up");
    expect(levelPushes).toHaveLength(1);
    expect(levelPushes[0]!.title).toBe("Level 4 reached");
  });
});
