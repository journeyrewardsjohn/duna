/**
 * The two emails a college account sends: someone asks to join, and Duna's
 * answer. Each follows a person's own action (asking, or deciding). They are
 * best effort: the request and the answer stand in Duna without them, and a
 * demo club never sends (../../resend.ts). Logs hold counts only.
 */
import {
  collegeAccounts,
  getDatabase,
  organizationMemberships,
  organizations,
  people,
} from "@duna/db";
import { log, report } from "@duna/observability";
import { and, eq, inArray } from "drizzle-orm";
import { sendTransactionalEmail } from "../../resend";

const hqUrl = () =>
  (process.env.NEXT_PUBLIC_HQ_URL ?? "https://hq.duna.coach").replace(
    /\/$/,
    "",
  );

async function send(
  kind: string,
  mails: readonly Parameters<typeof sendTransactionalEmail>[0][],
): Promise<void> {
  const results = await Promise.allSettled(mails.map(sendTransactionalEmail));
  for (const result of results) {
    if (result.status === "rejected") {
      report(result.reason, { event: "recruiting.notice_failed" });
    }
  }
  log.info("recruiting.notices", {
    kind,
    sent: results.filter(
      (result) => result.status === "fulfilled" && result.value.sent,
    ).length,
    of: mails.length,
  });
}

/** Tells the account's owners and managers that a coach asked to join. */
export async function noticeJoinAsked(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly message: string;
}): Promise<void> {
  try {
    const database = getDatabase();
    const [[account], [asker], managers] = await Promise.all([
      database
        .select({ name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, input.organizationId)),
      database
        .select({ name: people.displayName, email: people.email })
        .from(people)
        .where(eq(people.id, input.personId)),
      database
        .selectDistinct({ id: people.id, email: people.email })
        .from(organizationMemberships)
        .innerJoin(people, eq(people.id, organizationMemberships.personId))
        .where(
          and(
            eq(organizationMemberships.organizationId, input.organizationId),
            eq(organizationMemberships.active, true),
            inArray(organizationMemberships.role, ["owner", "manager"]),
          ),
        ),
    ]);
    if (!account || !asker) return;
    await send(
      "join-asked",
      managers.flatMap((manager) =>
        manager.email
          ? [
              {
                to: manager.email,
                personId: manager.id,
                organizationId: input.organizationId,
                subject: `${asker.name} asks to join ${account.name} on Duna`,
                text: [
                  `${asker.name}${asker.email ? ` (${asker.email})` : ""} asks to join ${account.name} on Duna.`,
                  input.message ? `They wrote: ${input.message}` : "",
                  `Let them in, or say no: ${hqUrl()}/recruiting/account`,
                  "Nobody joins until an owner or manager says yes.",
                ]
                  .filter(Boolean)
                  .join("\n\n"),
                idempotencyKey: `recruiting-join-${input.organizationId}-${input.personId}-${manager.id}`,
              },
            ]
          : [],
      ),
    );
  } catch (error) {
    report(error, { event: "recruiting.notice_failed" });
  }
}

/** Tells the coach who set the account up what Duna decided. */
export async function noticeCollegeReviewed(input: {
  readonly organizationId: string;
  readonly decision: "verified" | "declined";
  readonly note: string;
  readonly now: Date;
}): Promise<void> {
  try {
    const [row] = await getDatabase()
      .select({
        name: organizations.name,
        personId: people.id,
        email: people.email,
      })
      .from(collegeAccounts)
      .innerJoin(
        organizations,
        eq(organizations.id, collegeAccounts.organizationId),
      )
      .innerJoin(people, eq(people.id, collegeAccounts.createdByPersonId))
      .where(eq(collegeAccounts.organizationId, input.organizationId));
    if (!row?.email) return;
    const yes = input.decision === "verified";
    await send("reviewed", [
      {
        to: row.email,
        personId: row.personId,
        organizationId: input.organizationId,
        subject: yes
          ? `${row.name} is confirmed on Duna`
          : `Duna could not confirm ${row.name} yet`,
        text: [
          yes
            ? "Player pages are open to your staff. Search, mark favorites and see which tournaments they play next."
            : "We could not confirm that this account speaks for the school.",
          input.note,
          `${hqUrl()}/recruiting${yes ? "" : "/account"}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
        idempotencyKey: `recruiting-review-${input.organizationId}-${input.now.getTime()}`,
      },
    ]);
  } catch (error) {
    report(error, { event: "recruiting.notice_failed" });
  }
}
