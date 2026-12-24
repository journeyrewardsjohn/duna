/**
 * College accounts: which school an organization speaks for, who confirmed
 * it, and asking a school's existing account to let you in.
 */
import { type RecruitingProgram } from "@duna/core";
import {
  auditLog,
  collegeAccounts,
  collegeJoinRequests,
  getDatabase,
  getTransactionalDatabase,
  organizationMemberships,
  organizations,
  people,
} from "@duna/db";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import type {
  RecruitingAccount,
  RecruitingCollegeAccounts,
} from "../../contracts/recruiting";
import { noticeCollegeReviewed, noticeJoinAsked } from "./notices";
import { isDemoOrganization } from "../../demo-workspaces";
import { grantOrganizationAccess } from "../../organization-access-service";
import {
  assertManager,
  audit,
  badRequest,
  conflict,
  forbidden,
  isTrainingManager,
  notFound,
} from "../training-programs/shared";
import { staffPersonRef } from "../training-teams/shared";
import { hasResearchCredential } from "./ai";
import { ensureUniversity, loadCollege } from "./colleges";
import type { PlayerContext } from "./player-service";
import { type AccountRow, findAccount, type RecruitingContext } from "./shared";

const programsOf = (row: Pick<AccountRow, "programs">) =>
  row.programs as RecruitingProgram[];
type Status = NonNullable<RecruitingAccount["status"]>;

export async function account(
  context: RecruitingContext,
): Promise<RecruitingAccount> {
  const database = getDatabase();
  const [[organization], row] = await Promise.all([
    database
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, context.organizationId)),
    findAccount(context.organizationId),
  ]);
  if (!organization) notFound("This organization was not found.");
  const canManage = isTrainingManager(context.actor);
  if (!row) {
    return {
      kind: "club",
      organization,
      programs: [],
      siblings: [],
      joinRequests: [],
      canManage,
      aiConfigured: hasResearchCredential(),
    };
  }
  const [college, siblings, requests] = await Promise.all([
    loadCollege(row.universityId),
    database
      .select({ account: collegeAccounts, name: organizations.name })
      .from(collegeAccounts)
      .innerJoin(
        organizations,
        eq(organizations.id, collegeAccounts.organizationId),
      )
      .where(
        and(
          eq(collegeAccounts.universityId, row.universityId),
          ne(collegeAccounts.organizationId, row.organizationId),
          ne(collegeAccounts.status, "declined"),
        ),
      )
      .orderBy(asc(organizations.name)),
    canManage
      ? database
          .select({ request: collegeJoinRequests, person: people })
          .from(collegeJoinRequests)
          .innerJoin(people, eq(people.id, collegeJoinRequests.personId))
          .where(
            and(
              eq(collegeJoinRequests.organizationId, row.organizationId),
              eq(collegeJoinRequests.status, "pending"),
            ),
          )
          .orderBy(asc(collegeJoinRequests.createdAt))
          .limit(50)
      : [],
  ]);
  return {
    kind: "college",
    organization,
    college,
    programs: programsOf(row),
    status: row.status as Status,
    ...(row.reviewNote ? { reviewNote: row.reviewNote } : {}),
    ...(row.roleTitle ? { roleTitle: row.roleTitle } : {}),
    ...(row.staffPageUrl ? { staffPageUrl: row.staffPageUrl } : {}),
    sharesInterest: row.sharesInterest,
    siblings: siblings.map((item) => ({
      organizationId: item.account.organizationId,
      name: item.name,
      programs: programsOf(item.account),
      status: item.account.status as Status,
    })),
    joinRequests: requests.map(({ request, person }) => ({
      id: request.id,
      person: staffPersonRef({ ...person, personId: person.id }, person.id),
      ...(person.email ? { email: person.email } : {}),
      ...(request.message ? { message: request.message } : {}),
      createdAt: request.createdAt.toISOString(),
    })),
    canManage,
    aiConfigured: hasResearchCredential(),
  };
}

/** Ties this organization to a school. It still sees nobody until confirmed. */
export async function startCollege(
  context: RecruitingContext,
  input: {
    readonly universityId: string;
    readonly programs: readonly RecruitingProgram[];
    readonly roleTitle: string;
    readonly staffPageUrl: string;
  },
): Promise<RecruitingAccount> {
  assertManager(context);
  await getTransactionalDatabase().transaction(async (transaction) => {
    await ensureUniversity(transaction, input.universityId);
    const [current] = await transaction
      .select()
      .from(collegeAccounts)
      .where(eq(collegeAccounts.organizationId, context.organizationId))
      .for("update");
    if (current?.status === "verified") {
      conflict(
        "This account is already confirmed for a college. Write to Duna to change the college.",
      );
    }
    const values = {
      universityId: input.universityId,
      programs: [...new Set(input.programs)],
      status: "pending",
      reviewedAt: null,
      reviewedByPersonId: null,
      reviewNote: null,
      roleTitle: input.roleTitle || null,
      staffPageUrl: input.staffPageUrl || null,
      updatedAt: context.now,
    };
    await transaction
      .insert(collegeAccounts)
      .values({
        organizationId: context.organizationId,
        ...values,
        createdByPersonId: context.actor.personId,
      })
      .onConflictDoUpdate({
        target: collegeAccounts.organizationId,
        set: values,
      });
    await audit(transaction, context, {
      action: "recruiting.college.started",
      entityType: "organization",
      entityId: context.organizationId,
      after: values,
      reason: `Set this account up for ${input.universityId}.`,
    });
  });
  return account(context);
}

export async function saveAccount(
  context: RecruitingContext,
  input: {
    readonly programs: readonly RecruitingProgram[];
    readonly sharesInterest: boolean;
  },
): Promise<RecruitingAccount> {
  assertManager(context);
  await getTransactionalDatabase().transaction(async (transaction) => {
    const [saved] = await transaction
      .update(collegeAccounts)
      .set({
        programs: [...new Set(input.programs)],
        sharesInterest: input.sharesInterest,
        updatedAt: context.now,
      })
      .where(eq(collegeAccounts.organizationId, context.organizationId))
      .returning({ id: collegeAccounts.organizationId });
    if (!saved) notFound("This is not a college account.");
    await audit(transaction, context, {
      action: "recruiting.college.saved",
      entityType: "organization",
      entityId: context.organizationId,
      after: input,
      reason: "Changed the college account.",
    });
  });
  return account(context);
}

/** Before setting up: does the school have an account already? */
export async function collegeAccountsOf(
  actor: ApiActor,
  universityId: string,
): Promise<RecruitingCollegeAccounts> {
  const college = await loadCollege(universityId);
  const rows = await getDatabase()
    .select({
      account: collegeAccounts,
      name: organizations.name,
      asked: sql<boolean>`exists (
        select 1 from ${collegeJoinRequests} r
          where r.organization_id = ${collegeAccounts.organizationId}
            and r.person_id = ${actor.personId} and r.status = 'pending')`,
    })
    .from(collegeAccounts)
    .innerJoin(
      organizations,
      eq(organizations.id, collegeAccounts.organizationId),
    )
    .where(
      and(
        eq(collegeAccounts.universityId, universityId),
        eq(collegeAccounts.status, "verified"),
      ),
    )
    .orderBy(asc(organizations.name));
  return {
    college,
    accounts: rows.map((row) => ({
      organizationId: row.account.organizationId,
      name: row.name,
      programs: programsOf(row.account),
      asked: Boolean(row.asked),
    })),
  };
}

/** The account's owners and managers find it on their Recruiting page. */
export async function askToJoin(
  context: PlayerContext,
  input: { readonly organizationId: string; readonly message: string },
): Promise<{ ok: true }> {
  await getTransactionalDatabase().transaction(async (transaction) => {
    const [target] = await transaction
      .select({ status: collegeAccounts.status })
      .from(collegeAccounts)
      .where(eq(collegeAccounts.organizationId, input.organizationId));
    if (target?.status !== "verified") {
      notFound("This college account was not found.");
    }
    const [person] = await transaction
      .select({ email: people.email, isMinor: people.isMinor })
      .from(people)
      .where(eq(people.id, context.actor.personId));
    if (!person || person.isMinor) {
      forbidden("Only adults can join a college account.");
    }
    if (!person.email) {
      badRequest("Add an email address to your Duna account first.");
    }
    const [member] = await transaction
      .select({ id: organizationMemberships.id })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, input.organizationId),
          eq(organizationMemberships.personId, context.actor.personId),
          eq(organizationMemberships.active, true),
        ),
      )
      .limit(1);
    if (member) conflict("You are already on this account.");
    await transaction
      .insert(collegeJoinRequests)
      .values({
        organizationId: input.organizationId,
        personId: context.actor.personId,
        message: input.message || null,
        createdAt: context.now,
      })
      .onConflictDoNothing();
    await transaction.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: context.actor.personId,
      actorType: "person",
      action: "recruiting.college.join-asked",
      entityType: "organization",
      entityId: input.organizationId,
      reason: "Asked to join this college account.",
      traceId: context.requestId,
      createdAt: context.now,
    });
  });
  await noticeJoinAsked({
    organizationId: input.organizationId,
    personId: context.actor.personId,
    message: input.message,
  });
  return { ok: true };
}

export async function answerJoin(
  context: RecruitingContext,
  input: {
    readonly id: string;
    readonly accept: boolean;
    readonly role: "manager" | "coach";
  },
): Promise<RecruitingAccount> {
  assertManager(context);
  const [request] = await getDatabase()
    .select({ request: collegeJoinRequests, person: people })
    .from(collegeJoinRequests)
    .innerJoin(people, eq(people.id, collegeJoinRequests.personId))
    .where(
      and(
        eq(collegeJoinRequests.id, input.id),
        eq(collegeJoinRequests.organizationId, context.organizationId),
      ),
    );
  if (!request) notFound("This request was not found.");
  if (request.request.status !== "pending") {
    conflict("Somebody already answered this request.");
  }
  if (input.accept) {
    if (!request.person.email) {
      badRequest("This person has no email address on Duna any more.");
    }
    // Access first: a request is only "accepted" once they can get in.
    await grantOrganizationAccess({
      actor: context.actor,
      organizationId: context.organizationId,
      email: request.person.email,
      displayName: request.person.displayName,
      role: input.role,
      workerClassification: "w2-employee",
      deliveryMode: "send",
      requestId: context.requestId,
      ipAddress: context.ipAddress,
      now: context.now,
    });
  }
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction
      .update(collegeJoinRequests)
      .set({
        status: input.accept ? "accepted" : "declined",
        answeredByPersonId: context.actor.personId,
        answeredAt: context.now,
      })
      .where(
        and(
          eq(collegeJoinRequests.id, input.id),
          eq(collegeJoinRequests.status, "pending"),
        ),
      );
    await audit(transaction, context, {
      action: input.accept
        ? "recruiting.college.join-accepted"
        : "recruiting.college.join-declined",
      entityType: "person",
      entityId: request.person.id,
      reason: input.accept
        ? `Let ${request.person.displayName} in as ${input.role}.`
        : `Did not let ${request.person.displayName} in.`,
    });
  });
  return account(context);
}

/** A Duna person says whether an account speaks for its school. */
export async function reviewAccount(
  context: PlayerContext,
  input: {
    readonly organizationId: string;
    readonly decision: "verified" | "declined";
    readonly note: string;
  },
): Promise<void> {
  if (
    input.decision === "verified" &&
    (await isDemoOrganization(input.organizationId))
  ) {
    badRequest("A demo club can't become a confirmed college.");
  }
  await getTransactionalDatabase().transaction(async (transaction) => {
    const [saved] = await transaction
      .update(collegeAccounts)
      .set({
        status: input.decision,
        reviewedByPersonId: context.actor.personId,
        reviewedAt: context.now,
        reviewNote: input.note || null,
        updatedAt: context.now,
      })
      .where(eq(collegeAccounts.organizationId, input.organizationId))
      .returning({ id: collegeAccounts.organizationId });
    if (!saved) notFound("This college account was not found.");
    await transaction.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: context.actor.personId,
      actorType: "person",
      action: `recruiting.college.${input.decision}`,
      entityType: "organization",
      entityId: input.organizationId,
      reason: input.note || `Marked the college account ${input.decision}.`,
      traceId: context.requestId,
      createdAt: context.now,
    });
  });
  await noticeCollegeReviewed({ ...input, now: context.now });
}
