/**
 * Whose address belongs to which player (docs/product/club-entries.md).
 *
 * An address waits here, never on the player's record, and nothing is sent
 * until the director presses send: `queued` with no sends is "ready",
 * `queued` with a send counted is "on its way" (./send.ts).
 */
import { clubPlayerInvitations, people } from "@duna/db";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { ClubContext, Reader, Transaction } from "../club-teams/access";
import { ClubError } from "../club-teams/access";

/** How long a link opens after it was last sent. */
export const INVITATION_DAYS = 60;
export const invitationExpiry = (now: Date) =>
  new Date(now.getTime() + INVITATION_DAYS * 864e5);

export const newInvitationToken = () =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");

/**
 * The Duna accounts these addresses sign in with. Only someone who signed in
 * counts: an address a club typed somewhere proves nothing.
 */
export async function accountsFor(
  database: Reader,
  emails: readonly (string | undefined)[],
): Promise<ReadonlyMap<string, string>> {
  const wanted = [
    ...new Set(emails.flatMap((email) => email?.trim().toLowerCase() || [])),
  ];
  const found = new Map<string, string>();
  for (let start = 0; start < wanted.length; start += 500) {
    const rows = await database
      .select({ id: people.id, email: people.email })
      .from(people)
      .where(
        and(
          inArray(
            sql`lower(${people.email})`,
            wanted.slice(start, start + 500),
          ),
          isNotNull(people.workosUserId),
          ne(people.profileClaimStatus, "merged"),
        ),
      );
    for (const row of rows) found.set(row.email!.toLowerCase(), row.id);
  }
  return found;
}

export interface PlayerAddress {
  readonly personId: string;
  readonly recipient: "player" | "guardian";
  readonly email: string;
  readonly recipientName?: string;
  readonly clubTeamId?: string;
}

/**
 * Keeps the address a player is invited at. A corrected address takes the
 * place of one that was not accepted yet, so a wrong one stops working.
 */
export async function saveAddresses(
  transaction: Transaction,
  context: ClubContext,
  clubEntryId: string | undefined,
  addresses: readonly PlayerAddress[],
): Promise<void> {
  if (addresses.length === 0) return;
  const { now, organizationId } = context;
  const accounts = await accountsFor(
    transaction,
    addresses.map((address) => address.email),
  );
  const existing = await transaction
    .select()
    .from(clubPlayerInvitations)
    .where(
      and(
        eq(clubPlayerInvitations.organizationId, organizationId),
        inArray(
          clubPlayerInvitations.personId,
          addresses.map((address) => address.personId),
        ),
        ne(clubPlayerInvitations.status, "cancelled"),
      ),
    )
    .for("update");
  for (const address of addresses) {
    const email = address.email.trim().toLowerCase();
    const own = existing.filter((row) => row.personId === address.personId);
    if (own.some((row) => row.status === "claimed")) continue;
    const same = own.find((row) => row.email.toLowerCase() === email);
    const replaced = own.filter((row) => row !== same);
    if (replaced.length > 0) {
      await transaction
        .update(clubPlayerInvitations)
        .set({ status: "cancelled", updatedAt: now })
        .where(
          inArray(
            clubPlayerInvitations.id,
            replaced.map((row) => row.id),
          ),
        );
    }
    const known = {
      recipient: address.recipient,
      recipientName: address.recipientName ?? same?.recipientName ?? null,
      clubTeamId: address.clubTeamId ?? same?.clubTeamId ?? null,
      clubEntryId: clubEntryId ?? same?.clubEntryId ?? null,
      matchedPersonId: accounts.get(email) ?? null,
      updatedAt: now,
    };
    if (same) {
      await transaction
        .update(clubPlayerInvitations)
        .set(known)
        .where(eq(clubPlayerInvitations.id, same.id));
    } else {
      await transaction.insert(clubPlayerInvitations).values({
        organizationId,
        personId: address.personId,
        email,
        ...known,
        token: newInvitationToken(),
        status: "queued",
        invitedByPersonId: context.actor.personId,
        expiresAt: invitationExpiry(now),
        createdAt: now,
      });
    }
  }
}

/** A junior is only ever reached through a parent. */
export function assertRecipient(
  recipient: "player" | "guardian",
  isMinor: boolean,
): void {
  if (isMinor && recipient === "player") {
    throw new ClubError(
      "BAD_REQUEST",
      "This player is a junior. Add a parent's or guardian's email.",
    );
  }
}
