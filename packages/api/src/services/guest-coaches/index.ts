/**
 * Guest coaches: a name the club puts on its set-date offerings. The person
 * has a private, unclaimed Duna record and a staff profile marked `guest`,
 * and never an organization membership, so there is nothing to sign in to,
 * invite, message, schedule or pay. Rules: docs/product/team.md.
 */
import {
  auditLog,
  catalogFulfillments,
  catalogItems,
  catalogSessionOccurrences,
  getTransactionalDatabase,
  organizations,
  organizationStaffProfiles,
  people,
} from "@duna/db";
import {
  and,
  arrayContains,
  asc,
  desc,
  eq,
  gt,
  inArray,
  ne,
  sql,
} from "drizzle-orm";
import type { ApiActor } from "../../context";
import type { GuestCoach } from "../../contracts/guest-coaches";

/** A refusal in words the club reads. */
export class GuestCoachError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "CONFLICT" | "PRECONDITION_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "GuestCoachError";
  }
}

export interface GuestCoachContext {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly now: Date;
  readonly requestId: string;
  readonly ipAddress?: string;
}

type Transaction = Parameters<
  Parameters<ReturnType<typeof getTransactionalDatabase>["transaction"]>[0]
>[0];

/** One guest change at a time in a club, so a name is added once. */
async function lockClub(transaction: Transaction, organizationId: string) {
  await transaction
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .for("no key update");
}

const guestColumns = {
  profileId: organizationStaffProfiles.id,
  personId: organizationStaffProfiles.personId,
  displayName: people.displayName,
  active: organizationStaffProfiles.active,
};

async function guestNamed(
  transaction: Transaction,
  organizationId: string,
  displayName: string,
) {
  const [guest] = await transaction
    .select(guestColumns)
    .from(organizationStaffProfiles)
    .innerJoin(people, eq(people.id, organizationStaffProfiles.personId))
    .where(
      and(
        eq(organizationStaffProfiles.organizationId, organizationId),
        eq(organizationStaffProfiles.guest, true),
        sql`lower(${people.displayName}) = lower(${displayName})`,
      ),
    )
    .orderBy(
      desc(organizationStaffProfiles.active),
      asc(organizationStaffProfiles.createdAt),
    )
    .limit(1);
  return guest;
}

async function guestOf(
  transaction: Transaction,
  organizationId: string,
  personId: string,
) {
  const [guest] = await transaction
    .select(guestColumns)
    .from(organizationStaffProfiles)
    .innerJoin(people, eq(people.id, organizationStaffProfiles.personId))
    .where(
      and(
        eq(organizationStaffProfiles.organizationId, organizationId),
        eq(organizationStaffProfiles.personId, personId),
        eq(organizationStaffProfiles.guest, true),
      ),
    );
  if (!guest?.active) {
    throw new GuestCoachError(
      "NOT_FOUND",
      "That guest coach isn't on your team.",
    );
  }
  return guest;
}

async function record(
  transaction: Transaction,
  context: GuestCoachContext,
  entry: {
    readonly action: "added" | "renamed" | "removed";
    readonly profileId: string;
    readonly reason: string;
  },
) {
  await transaction.insert(auditLog).values({
    organizationId: context.organizationId,
    actorPersonId: context.actor.personId,
    actorType: "person",
    action: `guest-coach.${entry.action}`,
    entityType: "staff-profile",
    entityId: entry.profileId,
    reason: entry.reason,
    traceId: context.requestId,
    ipAddress: context.ipAddress,
    createdAt: context.now,
  });
}

function names(displayName: string) {
  const [givenName, ...family] = displayName.split(" ");
  return { displayName, givenName, familyName: family.join(" ") || null };
}

const nameTaken = (displayName: string) =>
  new GuestCoachError(
    "CONFLICT",
    `${displayName} is already a guest coach on your team.`,
  );

/** Adds a guest by name, or brings back one the club removed before. */
export async function addGuestCoach(
  context: GuestCoachContext,
  input: { readonly displayName: string },
): Promise<GuestCoach> {
  const { organizationId, now } = context;
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockClub(transaction, organizationId);
    const known = await guestNamed(
      transaction,
      organizationId,
      input.displayName,
    );
    if (known?.active) throw nameTaken(known.displayName);
    let personId = known?.personId;
    let profileId = known?.profileId;
    if (known) {
      await transaction
        .update(organizationStaffProfiles)
        .set({ active: true, updatedAt: now })
        .where(eq(organizationStaffProfiles.id, known.profileId));
    } else {
      personId = crypto.randomUUID();
      profileId = crypto.randomUUID();
      await transaction.insert(people).values({
        id: personId,
        ...names(input.displayName),
        handle: `guest-${personId.replaceAll("-", "").slice(0, 16)}`,
        profileClaimStatus: "unclaimed",
        profileVisibility: "private",
        isMinor: false,
        ageBand: "unknown",
        createdAt: now,
        updatedAt: now,
      });
      await transaction.insert(organizationStaffProfiles).values({
        id: profileId,
        organizationId,
        personId,
        staffRole: "coach",
        guest: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    await record(transaction, context, {
      action: "added",
      profileId: profileId!,
      reason: "Added a guest coach by name.",
    });
    return {
      personId: personId!,
      displayName: known?.displayName ?? input.displayName,
      active: true,
    };
  });
}

export async function renameGuestCoach(
  context: GuestCoachContext,
  input: { readonly personId: string; readonly displayName: string },
): Promise<GuestCoach> {
  const { organizationId, now } = context;
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockClub(transaction, organizationId);
    const guest = await guestOf(transaction, organizationId, input.personId);
    const same = await guestNamed(
      transaction,
      organizationId,
      input.displayName,
    );
    if (same?.active && same.personId !== guest.personId) {
      throw nameTaken(same.displayName);
    }
    await transaction
      .update(people)
      .set({ ...names(input.displayName), updatedAt: now })
      .where(eq(people.id, guest.personId));
    await record(transaction, context, {
      action: "renamed",
      profileId: guest.profileId,
      reason: "Changed a guest coach's name.",
    });
    return {
      personId: guest.personId,
      displayName: input.displayName,
      active: true,
    };
  });
}

/**
 * Takes a guest off the team. Refused while an offering names them or a
 * booked session ahead is theirs, so nobody loses the coach they were shown.
 * Sessions they already ran keep their name.
 */
export async function removeGuestCoach(
  context: GuestCoachContext,
  input: { readonly personId: string },
): Promise<GuestCoach> {
  const { organizationId, now } = context;
  return getTransactionalDatabase().transaction(async (transaction) => {
    await lockClub(transaction, organizationId);
    const guest = await guestOf(transaction, organizationId, input.personId);
    const [offering] = await transaction
      .select({ title: catalogItems.title })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.organizationId, organizationId),
          ne(catalogItems.status, "archived"),
          sql`${catalogItems.configuration} @> ${JSON.stringify({
            coachAssignmentMode: "selected",
            coachPersonIds: [guest.personId],
          })}::jsonb`,
        ),
      )
      .orderBy(asc(catalogItems.title))
      .limit(1);
    if (offering) {
      throw new GuestCoachError(
        "PRECONDITION_FAILED",
        `${guest.displayName} is chosen to run ${offering.title}. Choose someone else in its People first.`,
      );
    }
    const [booked] = await transaction
      .select({ title: catalogItems.title })
      .from(catalogSessionOccurrences)
      .innerJoin(
        catalogItems,
        eq(catalogItems.id, catalogSessionOccurrences.catalogItemId),
      )
      .innerJoin(
        catalogFulfillments,
        and(
          eq(
            catalogFulfillments.catalogSessionOccurrenceId,
            catalogSessionOccurrences.id,
          ),
          inArray(catalogFulfillments.status, [
            "held",
            "pending",
            "ready",
            "fulfilled",
          ]),
        ),
      )
      .where(
        and(
          eq(catalogSessionOccurrences.organizationId, organizationId),
          eq(catalogSessionOccurrences.status, "scheduled"),
          gt(catalogSessionOccurrences.endsAt, now),
          arrayContains(catalogSessionOccurrences.coachPersonIds, [
            guest.personId,
          ]),
        ),
      )
      .limit(1);
    if (booked) {
      throw new GuestCoachError(
        "PRECONDITION_FAILED",
        `People have booked a session of ${booked.title} with ${guest.displayName}. They can be removed once it has been played.`,
      );
    }
    await transaction
      .update(organizationStaffProfiles)
      .set({ active: false, updatedAt: now })
      .where(eq(organizationStaffProfiles.id, guest.profileId));
    await record(transaction, context, {
      action: "removed",
      profileId: guest.profileId,
      reason: "Removed a guest coach.",
    });
    return {
      personId: guest.personId,
      displayName: guest.displayName,
      active: false,
    };
  });
}
