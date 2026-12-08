/**
 * Stripe Identity on profile claims, against every real migration in
 * in-memory Postgres with Stripe mocked (never the live API): a pro claim
 * waits for the check, the webhook's verified result is compared with the
 * profile (match and mismatch), handling is idempotent, and the player's
 * explicit "send without verifying" is the only other way into review.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ApiActor } from "../../context";

const state = vi.hoisted(() => ({
  db: null as unknown,
  create: vi.fn(),
  retrieve: vi.fn(),
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));
vi.mock("../../payments", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isStripeConfigured: () => true,
  getStripeClient: () => ({
    identity: {
      verificationSessions: {
        create: state.create,
        retrieve: state.retrieve,
      },
    },
  }),
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { synchronizeIdentityVerification } from "../../identity-verification";
import { requestProfileClaim } from "../../sand-data/service";
import {
  requestProfileClaimIdentityCheck,
  sendProfileClaimWithoutIdentity,
  startProfileClaimIdentityCheck,
} from "./service";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const subjectId = "71000000-0000-4000-8000-000000000001";
const proId = "71000000-0000-4000-8000-000000000002";
const localId = "71000000-0000-4000-8000-000000000003";
const adminId = "71000000-0000-4000-8000-000000000004";
const now = new Date("2026-12-07T12:00:00Z");

const player: ApiActor = {
  personId: subjectId,
  displayName: "Kerri Walsh",
  roles: ["player"],
  scopes: ["*"],
  ageBand: "adult",
  isDemo: false,
};
const superAdmin: ApiActor = {
  ...player,
  personId: adminId,
  displayName: "Admin",
  roles: ["super-admin"],
};

async function claim(handle: string) {
  return requestProfileClaim({
    actor: player,
    targetHandle: handle,
    idempotencyKey: crypto.randomUUID(),
    requestId: "test",
    now,
  });
}

async function row<T>(query: string): Promise<T> {
  const result = await pg.query<T>(query);
  return result.rows[0] as T;
}

async function verify(sessionId: string, eventId: string) {
  await synchronizeIdentityVerification({
    object: { id: sessionId, status: "verified" },
    eventType: "identity.verification_session.verified",
    occurredAt: now,
    traceId: eventId,
  });
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 180_000);

beforeEach(async () => {
  state.create.mockReset();
  state.retrieve.mockReset();
  let session = 0;
  state.create.mockImplementation(async () => ({
    id: `vs_test_${++session}`,
    status: "requires_input",
    livemode: false,
    url: `https://verify.stripe.test/${session}`,
    last_error: null,
  }));
  await pg.exec(`
    TRUNCATE people CASCADE;
    TRUNCATE workflow_jobs CASCADE;
    INSERT INTO people (id, display_name, handle, legal_given_name, legal_family_name, birth_date, age_band)
      VALUES ('${subjectId}', 'Kerri W', 'kerri-w', 'Kerri', 'Walsh', '1978-08-15', 'adult'),
             ('${adminId}', 'Admin', 'admin', NULL, NULL, NULL, 'adult');
    INSERT INTO people (id, display_name, handle, profile_claim_status, is_professional)
      VALUES ('${proId}', 'Kerri Walsh', 'kerri-walsh-pro', 'unclaimed', true);
    INSERT INTO people (id, display_name, handle, profile_claim_status, birth_date)
      VALUES ('${localId}', 'Kerri Walsh', 'kerri-walsh-local', 'unclaimed', '1978-08-15');
  `);
});

afterAll(async () => {
  await pg.close();
});

describe("profile claims and Stripe Identity", () => {
  it("holds a pro claim for the ID check and sends a local claim straight to review", async () => {
    const pro = await claim("kerri-walsh-pro");
    expect(pro).toMatchObject({
      status: "identity-required",
      identityVerification: "unverified",
    });
    const job = await row<{ status: string; record: string }>(
      `SELECT status, payload ->> 'identityVerification' AS record FROM workflow_jobs WHERE id = '${pro.jobId}'`,
    );
    expect(job).toEqual({ status: "identity-required", record: "unverified" });
    const target = await row<{ profile_claim_status: string }>(
      `SELECT profile_claim_status FROM people WHERE id = '${proId}'`,
    );
    expect(target.profile_claim_status).toBe("unclaimed");
    // Asking again returns the same waiting claim, still not in review.
    expect(await claim("kerri-walsh-pro")).toMatchObject({
      jobId: pro.jobId,
      status: "identity-required",
    });

    const local = await claim("kerri-walsh-local");
    expect(local).toMatchObject({
      status: "review-required",
      identityVerification: "not-required",
    });
  });

  it("goes to review unverified only when the player chooses to", async () => {
    const pro = await claim("kerri-walsh-pro");
    const view = await sendProfileClaimWithoutIdentity({
      actor: player,
      claimId: pro.jobId,
      requestId: "test",
      now,
    });
    expect(view).toMatchObject({
      claimStatus: "review-required",
      sentWithoutVerifying: true,
      status: "not-started",
    });
    const target = await row<{ profile_claim_status: string }>(
      `SELECT profile_claim_status FROM people WHERE id = '${proId}'`,
    );
    expect(target.profile_claim_status).toBe("claim-pending");
  });

  it("opens a document-and-selfie check with the claim in its metadata", async () => {
    const pro = await claim("kerri-walsh-pro");
    const started = await startProfileClaimIdentityCheck({
      actor: player,
      claimId: pro.jobId,
      platform: "app",
      idempotencyKey: crypto.randomUUID(),
      requestId: "test",
      now,
    });
    expect(started.url).toBe("https://verify.stripe.test/1");
    const [params] = state.create.mock.calls[0]!;
    expect(params).toMatchObject({
      type: "document",
      options: { document: { require_matching_selfie: true } },
      metadata: {
        dunaPersonId: subjectId,
        dunaClaimId: pro.jobId,
        purpose: "profile-claim",
      },
    });
    expect(params.return_url).toContain(
      `/identity-check/return?claim=${pro.jobId}&via=app`,
    );
  });

  it("on a matching verified result, sends the claim to review flagged verified, once", async () => {
    const pro = await claim("kerri-walsh-pro");
    await startProfileClaimIdentityCheck({
      actor: player,
      claimId: pro.jobId,
      platform: "web",
      idempotencyKey: crypto.randomUUID(),
      requestId: "test",
      now,
    });
    state.retrieve.mockResolvedValue({
      id: "vs_test_1",
      status: "verified",
      verified_outputs: {
        first_name: "Kerri",
        last_name: "Walsh",
        dob: { day: 15, month: 8, year: 1978 },
        id_number: null,
      },
    });
    await verify("vs_test_1", "evt_1");
    await verify("vs_test_1", "evt_1_retry");
    expect(state.retrieve).toHaveBeenCalledTimes(1);
    expect(state.retrieve).toHaveBeenCalledWith("vs_test_1", {
      expand: ["verified_outputs"],
    });

    const session = await row<Record<string, unknown>>(
      `SELECT status, match_status, mismatch_reasons, verified_given_name, verified_family_name, verified_birth_date::text AS verified_birth_date FROM identity_verification_sessions`,
    );
    expect(session).toEqual({
      status: "verified",
      match_status: "matched",
      mismatch_reasons: [],
      verified_given_name: "Kerri",
      verified_family_name: "Walsh",
      verified_birth_date: "1978-08-15",
    });
    const job = await row<{ status: string; record: string }>(
      `SELECT status, payload ->> 'identityVerification' AS record FROM workflow_jobs WHERE id = '${pro.jobId}'`,
    );
    expect(job).toEqual({ status: "review-required", record: "verified" });
    const audits = await row<{ count: number }>(
      `SELECT count(*)::int AS count FROM audit_log WHERE action = 'profile-claim.identity-check.verified'`,
    );
    expect(audits.count).toBe(1);
  });

  it("on a mismatched verified result, flags the claim for review with the reason", async () => {
    const pro = await claim("kerri-walsh-pro");
    await startProfileClaimIdentityCheck({
      actor: player,
      claimId: pro.jobId,
      platform: "web",
      idempotencyKey: crypto.randomUUID(),
      requestId: "test",
      now,
    });
    state.retrieve.mockResolvedValue({
      id: "vs_test_1",
      status: "verified",
      verified_outputs: {
        first_name: "Kerri",
        last_name: "Walsh",
        dob: { day: 1, month: 1, year: 1990 },
      },
    });
    await verify("vs_test_1", "evt_2");
    const session = await row<Record<string, unknown>>(
      `SELECT match_status, mismatch_reasons FROM identity_verification_sessions`,
    );
    expect(session).toEqual({
      match_status: "mismatched",
      mismatch_reasons: ["birth-date-differs-from-profile"],
    });
    const job = await row<{ status: string }>(
      `SELECT status FROM workflow_jobs WHERE id = '${pro.jobId}'`,
    );
    expect(job.status).toBe("review-required");
    // The profile's own birth date is never overwritten.
    const subject = await row<{ birth_date: string }>(
      `SELECT birth_date::text AS birth_date FROM people WHERE id = '${subjectId}'`,
    );
    expect(subject.birth_date).toBe("1978-08-15");
  });

  it("keeps a claim waiting while Stripe asks for another try", async () => {
    const pro = await claim("kerri-walsh-pro");
    await startProfileClaimIdentityCheck({
      actor: player,
      claimId: pro.jobId,
      platform: "web",
      idempotencyKey: crypto.randomUUID(),
      requestId: "test",
      now,
    });
    await synchronizeIdentityVerification({
      object: {
        id: "vs_test_1",
        status: "requires_input",
        last_error: { code: "document_expired" },
      },
      eventType: "identity.verification_session.requires_input",
      occurredAt: now,
      traceId: "evt_3",
    });
    const job = await row<{ status: string }>(
      `SELECT status FROM workflow_jobs WHERE id = '${pro.jobId}'`,
    );
    expect(job.status).toBe("identity-required");
    expect(state.retrieve).not.toHaveBeenCalled();
  });

  it("lets a Super Admin request a check once, with an in-app message and a push", async () => {
    const local = await claim("kerri-walsh-local");
    expect(
      await requestProfileClaimIdentityCheck({
        actor: superAdmin,
        claimId: local.jobId,
        requestId: "test",
        now,
      }),
    ).toEqual({ claimId: local.jobId, notified: true });
    expect(
      await requestProfileClaimIdentityCheck({
        actor: superAdmin,
        claimId: local.jobId,
        requestId: "test",
        now,
      }),
    ).toEqual({ claimId: local.jobId, notified: false });
    const requested = await row<{ record: string }>(
      `SELECT payload ->> 'identityVerification' AS record FROM workflow_jobs WHERE id = '${local.jobId}'`,
    );
    expect(requested.record).toBe("unverified");
    const sent = await pg.query<{ channel: string }>(
      `SELECT channel FROM messages WHERE recipient_person_id = '${subjectId}' AND kind = 'profile-claim-id-check' ORDER BY channel::text`,
    );
    expect(sent.rows.map((message) => message.channel)).toEqual([
      "in-app",
      "push",
    ]);
    await expect(
      requestProfileClaimIdentityCheck({
        actor: player,
        claimId: local.jobId,
        requestId: "test",
        now,
      }),
    ).rejects.toThrow(/super administrator/);
  });
});
