/**
 * League notices: the schedule is published, this week's reminder, a result
 * is in, the playoffs are set, the season is cancelled. They go out through
 * the same queue as calendar changes (an in-app notice and a push per
 * person; a junior's verified guardians get copies). A demo club sends
 * nothing: its people are sample people (demo-workspaces.ts).
 */
import { getDatabase, guardianships, messages, people } from "@duna/db";
import { and, eq, inArray } from "drizzle-orm";
import { isSuppressedRecipient } from "../../demo-workspaces";
import { enforceGuardianCopies } from "../../messaging";

export type LeagueNoticeKind =
  | "league-schedule"
  | "league-reminder"
  | "league-result"
  | "league-playoffs"
  | "league-cancelled";

export async function queueLeagueNotices(input: {
  readonly organizationId: string;
  readonly senderPersonId?: string;
  readonly personIds: readonly string[];
  readonly kind: LeagueNoticeKind;
  readonly subject: string;
  readonly body: string;
  readonly now: Date;
}): Promise<number> {
  const personIds = [...new Set(input.personIds)];
  if (personIds.length === 0) return 0;
  if (await isSuppressedRecipient({ organizationId: input.organizationId })) {
    return 0;
  }
  const database = getDatabase();
  const recipients = await database
    .select({ personId: people.id, isMinor: people.isMinor })
    .from(people)
    .where(inArray(people.id, personIds));
  const minorIds = recipients
    .filter((recipient) => recipient.isMinor)
    .map((recipient) => recipient.personId);
  const guardianRows =
    minorIds.length === 0
      ? []
      : await database
          .select({
            minorId: guardianships.minorId,
            guardianId: guardianships.guardianId,
          })
          .from(guardianships)
          .where(
            and(
              inArray(guardianships.minorId, minorIds),
              eq(guardianships.verified, true),
              eq(guardianships.reviewStatus, "verified"),
            ),
          );
  const rows = [];
  for (const recipient of recipients) {
    if (await isSuppressedRecipient({ personId: recipient.personId })) continue;
    let guardianCopyPersonIds: readonly string[];
    try {
      guardianCopyPersonIds = enforceGuardianCopies({
        recipientPersonId: recipient.personId,
        recipientIsMinor: recipient.isMinor,
        verifiedGuardianPersonIds: guardianRows
          .filter((row) => row.minorId === recipient.personId)
          .map((row) => row.guardianId),
      }).guardianCopyPersonIds;
    } catch {
      // A junior without a verified guardian is not messaged directly.
      continue;
    }
    for (const channel of ["in-app", "push"] as const) {
      rows.push({
        id: crypto.randomUUID(),
        organizationId: input.organizationId,
        senderPersonId: input.senderPersonId ?? null,
        recipientPersonId: recipient.personId,
        guardianCopyPersonIds: [...guardianCopyPersonIds],
        channel,
        kind: input.kind,
        subject: input.subject,
        body: input.body,
        status: "queued",
        scheduledAt: input.now,
      });
    }
  }
  if (rows.length > 0) await database.insert(messages).values(rows);
  return new Set(rows.map((row) => row.recipientPersonId)).size;
}
