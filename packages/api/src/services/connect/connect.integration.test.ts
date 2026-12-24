import { TRPCError } from "@trpc/server";
import {
  afterAll,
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
  getTransactionalDatabase: () => state.db,
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import { bookCatalogSessions } from "../../catalog-session-bookings";
import {
  type ApiActor,
  createApiContext,
  createApiContextFromRequest,
  resolveSiteActor,
} from "../../context";
import { appRouter, createCaller } from "../../router";
import {
  addSiteOrigin,
  ConnectGrantError,
  ConnectOriginError,
  exchangeAuthorizationCode,
  hasActiveGrant,
  isSiteSessionActive,
  issueAuthorizationCode,
  listMemberSiteConnections,
  refreshSiteSession,
  removeSiteOrigin,
  resolveConnectClient,
  revokeMemberSiteConnection,
  revokeSiteSessionByRefreshToken,
} from "./service";
import { SITE_PROCEDURE_POLICIES, siteProcedureDecision } from "./site-gate";
import { pkceChallengeFor, verifySiteAccessToken } from "./tokens";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const clubA = academy.org; // slug beach-test
const clubB = "10000000-0000-4000-8000-0000000000b2";
const itemB = "40000000-0000-4000-8000-0000000000b1";
const occurrenceB = "50000000-0000-4000-8000-0000000000b1";
const member = academy.players[0]!;
const owner = academy.owner;
const SITE = "https://beachelite.org";
const CALLBACK = `${SITE}/auth/duna/callback?from=nav`;
const VERIFIER = "v".repeat(20) + "-._~" + "A1".repeat(12);
const CHALLENGE = pkceChallengeFor(VERIFIER);
let now = new Date("2026-12-01T12:00:00.000Z");

process.env.DUNA_CONNECT_TOKEN_SECRET = "test-connect-secret-0123456789abcdef";

function operatorWrite(organizationId: string = clubA) {
  return {
    actor: testActor(owner, organizationId),
    organizationId,
    requestId: crypto.randomUUID(),
    now,
  };
}

async function client(redirectUri = CALLBACK, slug = "beach-test") {
  const resolved = await resolveConnectClient({
    organizationSlug: slug,
    redirectUri,
  });
  if (!resolved.ok) throw new Error(resolved.problem);
  return resolved.client;
}

async function signIn(personId = member) {
  const code = await issueAuthorizationCode({
    personId,
    client: await client(),
    codeChallenge: CHALLENGE,
    now,
  });
  return exchangeAuthorizationCode({
    code,
    codeVerifier: VERIFIER,
    redirectUri: CALLBACK,
    now,
  });
}

async function siteActor(accessToken: string): Promise<ApiActor> {
  const actor = await resolveSiteActor(accessToken, now);
  if (!actor) throw new Error("no site actor");
  return actor;
}

function siteCaller(actor: ApiActor) {
  return createCaller(createApiContext({ actor, now, useDemoActor: false }));
}

async function code(error: Promise<unknown>): Promise<string | undefined> {
  try {
    await error;
    return undefined;
  } catch (caught) {
    return caught instanceof TRPCError
      ? caught.code
      : (caught as { code?: string }).code;
  }
}

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  now = new Date("2026-12-01T12:00:00.000Z");
  await seedAcademy(pg);
  // The second club's address name ends in capitals and digits, as the ones
  // Duna generates do: a club named that way signs in like any other.
  await pg.exec(`
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${clubB}', 'other-club-X3N0ZSW4', 'Other Club', 'USD', 'UTC');
    INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, allow_card, allow_credits, configuration)
      VALUES ('${itemB}', '${clubB}', 'service', 'group-lesson', 'other-training', 'Other training', 'active', false, true, '{}'::jsonb);
    INSERT INTO catalog_session_occurrences (id, organization_id, catalog_item_id, starts_at, ends_at, timezone, local_date, local_time, coach_person_ids, capacity, created_at)
      VALUES ('${occurrenceB}', '${clubB}', '${itemB}', '2026-12-10T17:00:00.000Z', '2026-12-10T18:00:00.000Z', 'UTC', '2026-12-10', '17:00', ARRAY['${academy.coach}']::uuid[], 8, '2026-11-01T00:00:00.000Z');
    UPDATE people SET email = 'member@example.com', given_name = 'Mia', family_name = 'Player' WHERE id = '${member}';
  `);
  await addSiteOrigin({
    ...operatorWrite(),
    origin: "https://BeachElite.org/",
  });
});

describe("allowed site origins", () => {
  it("normalizes, refuses duplicates, Duna hosts and anything past the cap", async () => {
    const rows = await pg.query<{ origin: string }>(
      `select origin from connect_site_origins where organization_id = '${clubA}'`,
    );
    expect(rows.rows.map((row) => row.origin)).toEqual([SITE]);
    await expect(
      addSiteOrigin({ ...operatorWrite(), origin: SITE }),
    ).rejects.toMatchObject({ code: "ORIGIN_DUPLICATE" });
    for (const bad of [
      "http://beachelite.org",
      "https://duna.coach",
      "https://clubs.duna.coach",
      "https://*.beachelite.org",
      "https://beachelite.org/members",
      "https://user:pass@beachelite.org",
      "https://beachelite.org.",
      "https://10.0.0.1",
    ]) {
      await expect(
        addSiteOrigin({ ...operatorWrite(), origin: bad }),
        bad,
      ).rejects.toBeInstanceOf(ConnectOriginError);
    }
    await addSiteOrigin({
      ...operatorWrite(),
      origin: "http://localhost:3005",
    });
    for (let index = 0; index < 8; index += 1) {
      await addSiteOrigin({
        ...operatorWrite(),
        origin: `https://site${index}.example.com`,
      });
    }
    await expect(
      addSiteOrigin({ ...operatorWrite(), origin: "https://eleven.example" }),
    ).rejects.toMatchObject({ code: "ORIGIN_LIMIT" });
    const audit = await pg.query<{ n: number }>(
      `select count(*)::int as n from audit_log where action = 'connect.site_origin_added'`,
    );
    expect(audit.rows[0]!.n).toBe(10);
  });
});

describe("redirect validation", () => {
  it("accepts only the exact listed origin", async () => {
    expect((await client()).redirectUri).toBe(CALLBACK);
    for (const redirectUri of [
      "https://beachelite.org.evil.example/cb",
      "https://evil-beachelite.org/cb",
      "https://beachelite.org.:443/cb",
      "https://beachelite.org./cb",
      "https://attacker@beachelite.org/cb",
      "https://beachelite.org@evil.example/cb",
      "https://beachelite.org:8443/cb",
      "http://beachelite.org/cb",
      "https://www.beachelite.org/cb",
      "https://beachelite.org/cb#fragment",
      "//beachelite.org/cb",
      "/cb",
      "https:\\\\beachelite.org/cb",
      "javascript:alert(1)//beachelite.org",
    ]) {
      const resolved = await resolveConnectClient({
        organizationSlug: "beach-test",
        redirectUri,
      });
      expect(resolved.ok, redirectUri).toBe(false);
    }
  });

  it("refuses an origin listed by another club and an unknown club", async () => {
    expect(
      await resolveConnectClient({
        organizationSlug: "other-club-X3N0ZSW4",
        redirectUri: CALLBACK,
      }),
    ).toEqual({ ok: false, problem: "unregistered-redirect" });
    expect(
      await resolveConnectClient({
        organizationSlug: "nope",
        redirectUri: CALLBACK,
      }),
    ).toEqual({ ok: false, problem: "unknown-organization" });
  });
});

describe("authorization codes", () => {
  it("are single use, bound to the redirect and the PKCE verifier", async () => {
    const issued = await issueAuthorizationCode({
      personId: member,
      client: await client(),
      codeChallenge: CHALLENGE,
      now,
    });
    const stored = await pg.query<{ code_hash: string }>(
      "select code_hash from connect_authorization_codes",
    );
    expect(stored.rows[0]!.code_hash).not.toContain(issued);
    expect(stored.rows[0]!.code_hash).toMatch(/^[0-9a-f]{64}$/);

    const tokens = await exchangeAuthorizationCode({
      code: issued,
      codeVerifier: VERIFIER,
      redirectUri: CALLBACK,
      now,
    });
    expect(tokens.user).toEqual({
      id: member,
      email: "member@example.com",
      firstName: "Mia",
      lastName: "Player",
    });
    expect(tokens.organization).toMatchObject({
      id: clubA,
      slug: "beach-test",
    });
    const claims = await verifySiteAccessToken(tokens.accessToken, now);
    expect(claims).toMatchObject({
      personId: member,
      organizationId: clubA,
      origin: SITE,
    });
    await expect(
      exchangeAuthorizationCode({
        code: issued,
        codeVerifier: VERIFIER,
        redirectUri: CALLBACK,
        now,
      }),
    ).rejects.toBeInstanceOf(ConnectGrantError);
  });

  it("refuse a wrong verifier, a different redirect and an expired code", async () => {
    const wrongVerifier = await issueAuthorizationCode({
      personId: member,
      client: await client(),
      codeChallenge: CHALLENGE,
      now,
    });
    await expect(
      exchangeAuthorizationCode({
        code: wrongVerifier,
        codeVerifier: "w".repeat(43),
        redirectUri: CALLBACK,
        now,
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
    // The failed attempt spent the code.
    await expect(
      exchangeAuthorizationCode({
        code: wrongVerifier,
        codeVerifier: VERIFIER,
        redirectUri: CALLBACK,
        now,
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });

    const otherRedirect = await issueAuthorizationCode({
      personId: member,
      client: await client(),
      codeChallenge: CHALLENGE,
      now,
    });
    await expect(
      exchangeAuthorizationCode({
        code: otherRedirect,
        codeVerifier: VERIFIER,
        redirectUri: `${SITE}/other`,
        now,
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });

    const expiring = await issueAuthorizationCode({
      personId: member,
      client: await client(),
      codeChallenge: CHALLENGE,
      now,
    });
    await expect(
      exchangeAuthorizationCode({
        code: expiring,
        codeVerifier: VERIFIER,
        redirectUri: CALLBACK,
        now: new Date(now.getTime() + 61_000),
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
  });
});

describe("refresh tokens and revocation", () => {
  it("rotate on every use; a reused token revokes the whole session", async () => {
    const first = await signIn();
    const second = await refreshSiteSession({
      refreshToken: first.refreshToken,
      now,
    });
    expect(second.refreshToken).not.toBe(first.refreshToken);
    const third = await refreshSiteSession({
      refreshToken: second.refreshToken,
      now,
    });
    // Reusing the first token well after it was rotated: refused, and the family ends.
    const later = new Date(now.getTime() + 60_000);
    await expect(
      refreshSiteSession({ refreshToken: first.refreshToken, now: later }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
    await expect(
      refreshSiteSession({ refreshToken: third.refreshToken, now: later }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
    const claims = await verifySiteAccessToken(third.accessToken, later);
    expect(await isSiteSessionActive(claims, later)).toBe(false);
    expect(await resolveSiteActor(third.accessToken, later)).toBeUndefined();
    // The approval is forgotten with it.
    expect(
      await hasActiveGrant({
        personId: member,
        organizationId: clubA,
        originId: (await client()).origin.id,
      }),
    ).toBe(false);
  });

  it("two refreshes racing: the loser is refused but the session survives", async () => {
    const first = await signIn();
    const winner = await refreshSiteSession({
      refreshToken: first.refreshToken,
      now,
    });
    // The same token again a moment later, as a second tab would send it.
    await expect(
      refreshSiteSession({
        refreshToken: first.refreshToken,
        now: new Date(now.getTime() + 2_000),
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
    const claims = await verifySiteAccessToken(winner.accessToken, now);
    expect(await isSiteSessionActive(claims, now)).toBe(true);
    // The winner's new token still works.
    const next = await refreshSiteSession({
      refreshToken: winner.refreshToken,
      now: new Date(now.getTime() + 5_000),
    });
    expect(next.refreshToken).not.toBe(winner.refreshToken);
  });

  it("expire after 30 idle days", async () => {
    const tokens = await signIn();
    await expect(
      refreshSiteSession({
        refreshToken: tokens.refreshToken,
        now: new Date(now.getTime() + 31 * 86_400_000),
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("end on sign-out, on the member's own revoke and on origin removal", async () => {
    const signedOut = await signIn();
    await revokeSiteSessionByRefreshToken({
      refreshToken: signedOut.refreshToken,
      now,
    });
    expect(await resolveSiteActor(signedOut.accessToken, now)).toBeUndefined();

    const revoked = await signIn();
    const [connection] = await listMemberSiteConnections(member);
    expect(connection).toMatchObject({ host: "beachelite.org" });
    expect(
      await revokeMemberSiteConnection({
        personId: academy.players[1]!,
        grantId: connection!.grantId,
        requestId: "r",
        now,
      }),
    ).toEqual({ revoked: false });
    await revokeMemberSiteConnection({
      personId: member,
      grantId: connection!.grantId,
      requestId: "r",
      now,
    });
    expect(await resolveSiteActor(revoked.accessToken, now)).toBeUndefined();

    const removed = await signIn();
    expect(await resolveSiteActor(removed.accessToken, now)).toBeDefined();
    await removeSiteOrigin({
      ...operatorWrite(),
      originId: (await client()).origin.id,
    });
    expect(await resolveSiteActor(removed.accessToken, now)).toBeUndefined();
    await expect(
      refreshSiteSession({ refreshToken: removed.refreshToken, now }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
    expect(
      (
        await resolveConnectClient({
          organizationSlug: "beach-test",
          redirectUri: CALLBACK,
        })
      ).ok,
    ).toBe(false);
  });

  it("another club cannot remove this club's origin", async () => {
    await expect(
      removeSiteOrigin({
        ...operatorWrite(clubB),
        originId: (await client()).origin.id,
      }),
    ).rejects.toMatchObject({ code: "ORIGIN_NOT_FOUND" });
  });
});

describe("site tokens in the API", () => {
  it("are accepted only where the route opts in, never as a WorkOS token", async () => {
    const { accessToken } = await signIn();
    const request = new Request("https://duna.coach/api/trpc/x", {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const accepted = await createApiContextFromRequest(request, {
      acceptSiteTokens: true,
      now,
    });
    expect(accepted.actor?.siteSession).toEqual({
      organizationId: clubA,
      origin: SITE,
      sessionId: expect.any(String),
    });
    expect(accepted.actor?.roles).toEqual(["player"]);
    expect(accepted.actor?.organizationId).toBe(clubA);
    // MCP, Ask Duna, uploads, HQ: the same token is anonymous.
    const refused = await createApiContextFromRequest(request, { now });
    expect(refused.actor).toBeUndefined();
    // A forged token signed with another key is anonymous.
    const forged = await createApiContextFromRequest(
      new Request("https://duna.coach/api/trpc/x", {
        headers: {
          authorization: `Bearer ${accessToken.slice(0, -4)}AAAA`,
        },
      }),
      { acceptSiteTokens: true, now },
    );
    expect(forged.actor).toBeUndefined();
  });

  it("refuse every procedure that is not on the list (walks the router)", async () => {
    const actor = await siteActor((await signIn()).accessToken);
    const caller = siteCaller(actor) as unknown as Record<string, unknown>;
    const procedures = (
      appRouter._def as unknown as {
        procedures: Record<string, { _def: { type: string } }>;
      }
    ).procedures;
    const paths = Object.keys(procedures);
    expect(paths.length).toBeGreaterThan(300);
    let refused = 0;
    for (const path of paths) {
      const type = procedures[path]!._def.type;
      const listed =
        (path.startsWith("public.") && type === "query") ||
        SITE_PROCEDURE_POLICIES[path]?.type === type;
      if (listed) {
        expect(() => siteProcedureDecision(path, type)).not.toThrow();
        continue;
      }
      const procedure = path
        .split(".")
        .reduce<unknown>(
          (node, key) => (node as Record<string, unknown>)[key],
          caller,
        ) as (input?: unknown) => Promise<unknown>;
      expect(await code(procedure(undefined)), path).toBe("FORBIDDEN");
      refused += 1;
    }
    expect(refused).toBeGreaterThan(300);
    // The whole list, so adding to it is always a deliberate change here.
    expect(Object.keys(SITE_PROCEDURE_POLICIES).sort()).toEqual([
      "player.answerSoloPrivateOffer",
      "player.bookCatalogSessions",
      "player.cancelCatalogSessionBooking",
      "player.catalogCheckoutStatus",
      "player.catalogOfferEligibility",
      "player.catalogSessionBookings",
      "player.clubProfiles.mine",
      "player.familyWallets",
      "player.organizationWallets",
      "player.siteProfile",
      "player.startCatalogCheckout",
      "player.transferFamilyCredits",
    ]);
    for (const path of Object.keys(SITE_PROCEDURE_POLICIES)) {
      expect(procedures[path]?._def.type, path).toBe(
        SITE_PROCEDURE_POLICIES[path]!.type,
      );
    }
    for (const path of [
      "operator.connect.addOrigin",
      "admin.overview",
      "player.connect.signOutSite",
      "player.settings",
      "player.dashboard",
      "player.paymentOutcome",
      "player.clubProfiles.get",
      "player.clubProfiles.answerSharing",
    ]) {
      expect(paths.includes(path) ? true : path).toBe(true);
      expect(SITE_PROCEDURE_POLICIES[path]).toBeUndefined();
    }
  }, 120_000);

  it("limit every listed procedure to the token's club", async () => {
    // A real booking at club A, then a site session for club B.
    await bookCatalogSessions({
      actor: testActor(member),
      bookings: [
        {
          catalogItemId: academy.item,
          catalogVariantId: academy.variant,
          catalogSessionOccurrenceId: academy.occurrence,
          quantity: 1,
        },
      ],
      idempotencyKey: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      now,
    });
    const booking = (
      await pg.query<{ id: string }>(
        `select id from catalog_fulfillments where person_id = '${member}' limit 1`,
      )
    ).rows[0]!.id;
    await pg.exec(`
      INSERT INTO orders (id, organization_id, buyer_person_id, currency, subtotal_minor, total_minor, idempotency_key, stripe_checkout_session_id)
        VALUES ('60000000-0000-4000-8000-0000000000a1', '${clubA}', '${member}', 'USD', 100, 100, 'connect-test-a', 'cs_test_a'),
               ('60000000-0000-4000-8000-0000000000b1', '${clubB}', '${member}', 'USD', 100, 100, 'connect-test-b', 'cs_test_b');
    `);
    const actorA = await siteActor((await signIn()).accessToken);
    await addSiteOrigin({ ...operatorWrite(clubB), origin: SITE });
    const codeB = await issueAuthorizationCode({
      personId: member,
      client: await client(CALLBACK, "other-club-X3N0ZSW4"),
      codeChallenge: CHALLENGE,
      now,
    });
    const actorB = await siteActor(
      (
        await exchangeAuthorizationCode({
          code: codeB,
          codeVerifier: VERIFIER,
          redirectUri: CALLBACK,
          now,
        })
      ).accessToken,
    );
    const sessionA = actorA.siteSession!;
    const sessionB = actorB.siteSession!;
    const before = (path: string, session: typeof sessionA, input: unknown) =>
      SITE_PROCEDURE_POLICIES[path]!.before!({
        session,
        personId: member,
        input,
      });
    const refusedFor = async (
      path: string,
      input: unknown,
    ): Promise<[string | undefined, string | undefined]> => [
      await code(before(path, sessionA, input)),
      await code(before(path, sessionB, input)),
    ];

    expect(
      await refusedFor("player.catalogOfferEligibility", {
        catalogItemId: academy.item,
      }),
    ).toEqual([undefined, "NOT_FOUND"]);
    expect(
      await refusedFor("player.bookCatalogSessions", {
        bookings: [
          {
            catalogItemId: academy.item,
            catalogSessionOccurrenceId: academy.occurrence,
          },
        ],
      }),
    ).toEqual([undefined, "NOT_FOUND"]);
    expect(
      await refusedFor("player.bookCatalogSessions", {
        bookings: [
          {
            catalogItemId: academy.item,
            catalogSessionOccurrenceId: occurrenceB,
          },
        ],
      }),
    ).toEqual(["NOT_FOUND", "NOT_FOUND"]);
    expect(
      await refusedFor("player.cancelCatalogSessionBooking", {
        bookingId: booking,
      }),
    ).toEqual([undefined, "NOT_FOUND"]);
    expect(
      await refusedFor("player.answerSoloPrivateOffer", {
        bookingId: booking,
      }),
    ).toEqual([undefined, "NOT_FOUND"]);
    expect(
      await refusedFor("player.answerSoloPrivateOffer", {
        bookingId: crypto.randomUUID(),
      }),
    ).toEqual(["NOT_FOUND", "NOT_FOUND"]);
    expect(
      await refusedFor("player.catalogCheckoutStatus", {
        orderId: "60000000-0000-4000-8000-0000000000a1",
      }),
    ).toEqual([undefined, "NOT_FOUND"]);
    expect(
      await refusedFor("player.catalogCheckoutStatus", {
        checkoutSessionId: "cs_test_b",
      }),
    ).toEqual(["NOT_FOUND", undefined]);
    expect(
      await refusedFor("player.transferFamilyCredits", {
        organizationId: clubA,
      }),
    ).toEqual([undefined, "NOT_FOUND"]);
    const checkout = {
      catalogItemId: academy.item,
      successUrl: `${SITE}/paid`,
      cancelUrl: `${SITE}/cart`,
    };
    expect(await refusedFor("player.startCatalogCheckout", checkout)).toEqual([
      undefined,
      "NOT_FOUND",
    ]);
    expect(
      await refusedFor("player.startCatalogCheckout", {
        ...checkout,
        requiredMembership: { catalogItemId: itemB },
      }),
    ).toEqual(["NOT_FOUND", "NOT_FOUND"]);
    expect(
      await refusedFor("player.startCatalogCheckout", {
        ...checkout,
        catalogSessionOccurrenceId: occurrenceB,
      }),
    ).toEqual(["NOT_FOUND", "NOT_FOUND"]);

    // Lists keep only the token's club.
    const wallets = [
      { organizationId: clubA, credits: 1 },
      { organizationId: clubB, credits: 2 },
    ];
    for (const path of [
      "player.organizationWallets",
      "player.familyWallets",
      "player.clubProfiles.mine",
    ]) {
      expect(SITE_PROCEDURE_POLICIES[path]!.after!(wallets, sessionB)).toEqual([
        wallets[1],
      ]);
    }
    // A kept row is returned whole: the solo private offer rides along.
    const bookings = [
      {
        bookingId: "a",
        organization: { id: clubA },
        soloPrivateOffer: {
          status: "open",
          privateCredits: 6,
          heldCredits: 2,
          extraCredits: 4,
          canAnswer: true,
        },
      },
      { bookingId: "b", organization: { id: clubB } },
    ];
    expect(
      SITE_PROCEDURE_POLICIES["player.catalogSessionBookings"]!.after!(
        bookings,
        sessionA,
      ),
    ).toEqual([bookings[0]]);

    // Wired through the router: a club B site cannot see club A's booking.
    expect(
      await code(
        siteCaller(actorB).player.cancelCatalogSessionBooking({
          bookingId: booking,
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await code(
        siteCaller(actorB).player.answerSoloPrivateOffer({
          bookingId: booking,
          answer: "accept",
          idempotencyKey: crypto.randomUUID(),
        }),
      ),
    ).toBe("NOT_FOUND");
    const listed = await siteCaller(actorB).player.catalogSessionBookings();
    expect(listed).toEqual([]);
    const own = await siteCaller(actorA).player.catalogSessionBookings();
    expect(own.map((row) => row.bookingId)).toEqual([booking]);
  }, 60_000);

  it("send card payments back only to the session's own site", async () => {
    const actor = await siteActor((await signIn()).accessToken);
    const session = actor.siteSession!;
    const check = (successUrl: string, cancelUrl: string) =>
      code(
        SITE_PROCEDURE_POLICIES["player.startCatalogCheckout"]!.before!({
          session,
          personId: member,
          input: { catalogItemId: academy.item, successUrl, cancelUrl },
        }),
      );
    expect(await check(`${SITE}/ok`, `${SITE}/cancel`)).toBeUndefined();
    for (const [success, cancel] of [
      ["https://duna.coach/app/wallet", `${SITE}/cancel`],
      [`${SITE}/ok`, "https://evil.example/"],
      [`${SITE}.evil.example/ok`, `${SITE}/cancel`],
      [`http://beachelite.org/ok`, `${SITE}/cancel`],
      [`${SITE}:444/ok`, `${SITE}/cancel`],
    ] as const) {
      expect(await check(success, cancel), success + cancel).toBe(
        "BAD_REQUEST",
      );
    }
  });

  it("allow public reads (run without the member)", async () => {
    const actor = await siteActor((await signIn()).accessToken);
    const organization = await siteCaller(actor).public.organizationBySlug({
      slug: "beach-test",
    });
    expect(organization.id).toBe(clubA);
  });
});
