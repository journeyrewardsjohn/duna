/**
 * Marketing (H-MARKETING) against every real migration in in-memory
 * Postgres, called through the procedures as each staff role:
 * - an audience on payment facts shows its rule and its members only to
 *   roles that may see club money (owner, director, manager), never to a
 *   coach, in the Marketing procedures AND the existing `operator.audiences`
 *   / `operator.audienceDetail`;
 * - a campaign's review sends nothing; only a confirm with the reviewed
 *   hash sends, once, each person in their own thread;
 * - a person who said no to club marketing, before or after the review, is
 *   not sent it; quiet hours hold a conversation message on the server;
 * - roles without the scopes are refused.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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

import type { PersonRole } from "@duna/core";
import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import { createApiContext } from "../../context";
import { directorExtraScopes, scopesForRoles } from "../../role-scopes";
import { createCaller } from "../../router";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, coach, owner, players, now } = academy;
const key = () => crypto.randomUUID();

function staff(personId: string, role: PersonRole | "director"): ApiActor {
  const roles: PersonRole[] = [role === "director" ? "manager" : role];
  return {
    ...testActor(personId, org),
    roles,
    scopes:
      role === "director"
        ? [...scopesForRoles(["manager"]), ...directorExtraScopes]
        : [...scopesForRoles(roles)],
  };
}

const api = (actor: ApiActor, at = now) =>
  createCaller(createApiContext({ actor, now: at }));

async function rows<T>(sql: string) {
  return (await pg.query<T>(sql)).rows;
}

const paymentRule = {
  version: 1 as const,
  root: {
    kind: "group" as const,
    operator: "all" as const,
    rules: [
      {
        kind: "condition" as const,
        fact: "payment-state" as const,
        operator: "is" as const,
        value: "failed",
      },
    ],
  },
};
const playerRule = {
  version: 1 as const,
  root: {
    kind: "group" as const,
    operator: "all" as const,
    rules: [
      {
        kind: "condition" as const,
        fact: "person-type" as const,
        operator: "is" as const,
        value: "player",
      },
    ],
  },
};

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  vi.stubEnv("SENT_DM_API", "");
  vi.stubEnv("SENT_DM_API_KEY", "");
  await seedAcademy(pg);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function paymentAudience() {
  // Hybrid: a payment rule plus one hand-picked person, so it has a member.
  return api(staff(owner, "owner")).operator.marketing.saveAudience({
    name: "Payment needs attention",
    mode: "hybrid",
    ruleAst: paymentRule,
    includePersonIds: [players[0]!],
    excludePersonIds: [],
    idempotencyKey: key(),
  });
}

describe("audiences on payment facts: rule and members only for money roles", () => {
  it("shows the rule and members to owner, director and manager, never to a coach", async () => {
    const spend = await paymentAudience();
    const roster = await api(
      staff(owner, "owner"),
    ).operator.marketing.saveAudience({
      name: "Clinic roster",
      mode: "static",
      ruleAst: playerRule,
      includePersonIds: [players[1]!, players[2]!],
      excludePersonIds: [],
      idempotencyKey: key(),
    });
    expect(spend.usesPaymentFacts).toBe(true);

    for (const role of ["owner", "director", "manager"] as const) {
      const actor = staff(role === "owner" ? owner : coach, role);
      const { audiences } = await api(actor).operator.marketing.audiences();
      const found = audiences.find((a) => a.id === spend.id)!;
      expect(found, role).toMatchObject({ restricted: false });
      expect(found.ruleAst, role).toEqual(paymentRule);
      expect(
        found.members.map((m) => m.id),
        role,
      ).toEqual([players[0]]);
      const detail = await api(actor).operator.marketing.audience({
        audienceId: spend.id,
      });
      expect(detail.includePersonIds, role).toEqual([players[0]]);
    }

    const coachApi = api(staff(coach, "coach"));
    const { audiences, canSeePaymentRules } =
      await coachApi.operator.marketing.audiences();
    expect(canSeePaymentRules).toBe(false);
    const hidden = audiences.find((a) => a.id === spend.id)!;
    expect(hidden).toMatchObject({
      name: "Payment needs attention",
      restricted: true,
      usesPaymentFacts: true,
      members: [],
    });
    expect(hidden.ruleAst).toBeUndefined();
    // An audience without payment facts stays fully visible to the coach.
    expect(
      audiences
        .find((a) => a.id === roster.id)!
        .members.map((m) => m.id)
        .sort(),
    ).toEqual([players[1], players[2]].sort());
    const detail = await coachApi.operator.marketing.audience({
      audienceId: spend.id,
    });
    expect(detail).toMatchObject({
      restricted: true,
      includePersonIds: [],
      excludePersonIds: [],
      members: [],
    });
    expect(detail.ruleAst).toBeUndefined();

    // The existing procedures answer the same way (the server decides).
    const legacy = await coachApi.operator.audiences();
    expect(legacy.find((a) => a.id === spend.id)!.members).toEqual([]);
    const legacyDetail = await coachApi.operator.audienceDetail({
      audienceId: spend.id,
    });
    expect(legacyDetail.ruleAst).toBeNull();
    expect(legacyDetail.includePersonIds).toEqual([]);
    const ownerDetail = await api(
      staff(owner, "owner"),
    ).operator.audienceDetail({ audienceId: spend.id });
    expect(ownerDetail.includePersonIds).toEqual([players[0]]);

    // Nor can the coach change it, archive it or message its people.
    await expect(
      coachApi.operator.marketing.archiveAudience({
        audienceId: spend.id,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      coachApi.operator.marketing.reviewCampaign({
        name: "Reminder",
        audienceId: spend.id,
        body: "Hello",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      await rows("select count(*)::int as n from concierge_send_proposals"),
    ).toEqual([{ n: 0 }]);
  });

  it("refuses audiences to roles without the audience scopes", async () => {
    for (const role of ["accountant", "front-desk", "scorekeeper"] as const) {
      await expect(
        api(staff(coach, role)).operator.marketing.audiences(),
        role,
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(
      api(staff(coach, "coach")).operator.marketing.saveAudience({
        name: "Live rule",
        mode: "dynamic",
        ruleAst: playerRule,
        includePersonIds: [],
        excludePersonIds: [],
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("registration rules count who is registered", () => {
  it("includes the people booked into an offering", async () => {
    const { startCatalogCheckout } = await import("../../catalog-checkout");
    await startCatalogCheckout({
      actor: testActor(players[3]!),
      catalogItemId: academy.item,
      catalogVariantId: academy.variant,
      paymentMethod: "credit",
      quantity: 1,
      catalogSessionOccurrenceId: academy.occurrence,
      successUrl: "",
      cancelUrl: "",
      idempotencyKey: key(),
      requestId: key(),
      now,
    });
    const preview = await api(
      staff(owner, "owner"),
    ).operator.marketing.previewAudience({
      mode: "dynamic",
      ruleAst: {
        version: 1,
        root: {
          kind: "group",
          operator: "all",
          rules: [
            {
              kind: "condition",
              fact: "registration",
              operator: "is",
              value: {
                kind: "product",
                referenceId: academy.item,
                status: "registered",
              },
            },
          ],
        },
      },
      includePersonIds: [],
      excludePersonIds: [],
    });
    expect(preview.unavailableFactKeys).toEqual([]);
    expect(preview.memberIds).toEqual([players[3]]);
  });
});

describe("campaigns: a person confirms, opt-outs and quiet hours hold on the server", () => {
  async function setup() {
    const audience = await api(
      staff(owner, "owner"),
    ).operator.marketing.saveAudience({
      name: "Winter league",
      mode: "static",
      ruleAst: playerRule,
      includePersonIds: players.slice(0, 4),
      excludePersonIds: [],
      idempotencyKey: key(),
    });
    // Player 2 said no to club marketing in the app.
    await pg.exec(`
      INSERT INTO consents (person_id, scope, granted, disclosure_text, disclosure_text_hash, occurred_at)
        VALUES ('${players[1]}', 'marketing-push', true, 'Yes', 'h1', '2026-01-01T00:00:00Z'),
               ('${players[1]}', 'marketing-push', false, 'No', 'h2', '2026-06-01T00:00:00Z');
    `);
    // Player 3 prefers WhatsApp, agreed to marketing there and is inside
    // their quiet hours.
    vi.stubEnv("SENT_DM_API", "test-key-for-recorded-fixture");
    await pg.exec(`
      INSERT INTO person_channel_endpoints (person_id, channel, destination, status, verified_at)
        VALUES ('${players[2]}', 'whatsapp', '+13105550142', 'connected', '${now.toISOString()}');
      INSERT INTO person_channel_preferences (person_id, preferred_channel, quiet_hours_start, quiet_hours_end, timezone)
        VALUES ('${players[2]}', 'whatsapp', '00:00', '23:59', 'UTC');
      INSERT INTO consents (person_id, scope, granted, disclosure_text, disclosure_text_hash, occurred_at)
        VALUES ('${players[2]}', 'marketing-sms', true, 'Yes', 'h4', '2026-06-01T00:00:00Z');
    `);
    return audience;
  }

  const sentMessages = () =>
    rows<{ n: number }>(
      "select count(*)::int as n from conversation_messages where body = 'Winter league opens Monday.'",
    );

  it("reviews without sending, refuses a changed review, sends once on confirm", async () => {
    const audience = await setup();
    const coachApi = api(staff(coach, "coach"));
    const review = await coachApi.operator.marketing.reviewCampaign({
      name: "Winter league",
      audienceId: audience.id,
      body: "Winter league opens Monday.",
    });
    const reached = Object.fromEntries(
      review.recipients.map((r) => [r.displayName, r.channel]),
    );
    expect(reached).toEqual({ "Player 1": "duna", "Player 4": "duna" });
    const held = Object.fromEntries(
      review.unreachable.map((r) => [r.displayName, r.reason]),
    );
    expect(held).toEqual({
      "Player 2": "marketing-opt-out",
      "Player 3": "quiet-hours",
    });
    // A review is not a send.
    expect(await sentMessages()).toEqual([{ n: 0 }]);
    expect(
      await rows("select count(*)::int as n from concierge_deliveries"),
    ).toEqual([{ n: 0 }]);

    await expect(
      coachApi.operator.marketing.confirmCampaign({
        campaignId: review.campaignId,
        reviewHash: "0".repeat(64),
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await sentMessages()).toEqual([{ n: 0 }]);

    const idempotencyKey = key();
    const sent = await coachApi.operator.marketing.confirmCampaign({
      campaignId: review.campaignId,
      reviewHash: review.reviewHash,
      idempotencyKey,
    });
    expect(sent.status).toBe("sent");
    expect(sent.sentCount).toBe(2);
    const outcome = Object.fromEntries(
      sent.deliveries.map((d) => [
        d.displayName,
        [d.status, d.reason ?? d.channel],
      ]),
    );
    expect(outcome["Player 1"]?.[1]).toBe("duna");
    expect(outcome["Player 4"]?.[1]).toBe("duna");
    expect(outcome["Player 2"]).toEqual(["not-sent", "marketing-opt-out"]);
    expect(outcome["Player 3"]).toEqual(["not-sent", "quiet-hours"]);
    expect(await sentMessages()).toEqual([{ n: 2 }]);

    // Each person got it in their own thread: nobody sees who else did.
    const threads = await rows<{ people: number }>(`
      select count(p.person_id)::int as people
        from conversation_messages m
        join messaging_conversation_participants p
          on p.conversation_id = m.conversation_id and p.principal_type = 'user'
       where m.body = 'Winter league opens Monday.'
       group by m.conversation_id`);
    expect(threads.map((t) => t.people)).toEqual([1, 1]);

    // A repeat of the same confirm never sends twice.
    await coachApi.operator.marketing.confirmCampaign({
      campaignId: review.campaignId,
      reviewHash: review.reviewHash,
      idempotencyKey,
    });
    expect(await sentMessages()).toEqual([{ n: 2 }]);
    const { campaigns } = await coachApi.operator.marketing.campaigns();
    expect(campaigns[0]).toMatchObject({
      name: "Winter league",
      status: "sent",
      sentCount: 2,
    });
  });

  it("honours an opt-out recorded after the review", async () => {
    const audience = await setup();
    // The send rate limit is per person per minute: act after it refills.
    const coachApi = api(
      staff(coach, "coach"),
      new Date(now.getTime() + 10 * 60_000),
    );
    const review = await coachApi.operator.marketing.reviewCampaign({
      name: "Winter league",
      audienceId: audience.id,
      body: "Winter league opens Monday.",
    });
    await pg.exec(`
      INSERT INTO consents (person_id, scope, granted, disclosure_text, disclosure_text_hash, occurred_at)
        VALUES ('${players[0]}', 'marketing-push', false, 'No', 'h3', '${now.toISOString()}');
    `);
    const sent = await coachApi.operator.marketing.confirmCampaign({
      campaignId: review.campaignId,
      reviewHash: review.reviewHash,
      idempotencyKey: key(),
    });
    expect(
      sent.deliveries.find((d) => d.displayName === "Player 1"),
    ).toMatchObject({ status: "not-sent", reason: "marketing-opt-out" });
    expect(await sentMessages()).toEqual([{ n: 1 }]);
  });

  it("needs a recorded yes before marketing goes to a phone number", async () => {
    const audience = await setup();
    // Player 3 never answered: choosing WhatsApp is not a yes to marketing.
    await pg.exec(
      `DELETE FROM consents WHERE person_id = '${players[2]}' AND scope = 'marketing-sms';
       UPDATE person_channel_preferences SET quiet_hours_start = NULL, quiet_hours_end = NULL
       WHERE person_id = '${players[2]}'`,
    );
    const review = await api(
      staff(coach, "coach"),
      new Date(now.getTime() + 20 * 60_000),
    ).operator.marketing.reviewCampaign({
      name: "Winter league",
      audienceId: audience.id,
      body: "Winter league opens Monday.",
    });
    const held = Object.fromEntries(
      review.unreachable.map((r) => [r.displayName, r.reason]),
    );
    expect(held["Player 3"]).toBe("marketing-opt-out");
    // No answer about messages inside Duna is not a no.
    expect(review.recipients.map((r) => r.displayName)).toContain("Player 1");
  });

  it("needs the message scopes to review and to send", async () => {
    const audience = await setup();
    await expect(
      api(staff(coach, "front-desk")).operator.marketing.reviewCampaign({
        name: "Winter league",
        audienceId: audience.id,
        body: "Winter league opens Monday.",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const review = await api(
      staff(coach, "coach"),
    ).operator.marketing.reviewCampaign({
      name: "Winter league",
      audienceId: audience.id,
      body: "Winter league opens Monday.",
    });
    await expect(
      api(staff(coach, "accountant")).operator.marketing.confirmCampaign({
        campaignId: review.campaignId,
        reviewHash: review.reviewHash,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await sentMessages()).toEqual([{ n: 0 }]);
  });
});
