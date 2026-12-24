/** Duna Admin: confirm colleges, approve rule changes, see the checks. */
import {
  type GoverningBody,
  type NcaaDivision,
  type RecruitingProgram,
  seasonOn,
} from "@duna/core";
import {
  auditLog,
  collegeAccounts,
  getDatabase,
  getTransactionalDatabase,
  organizations,
  people,
  recruitingRulebooks,
  universityPrograms,
} from "@duna/db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { RecruitingAdmin } from "../../contracts/recruiting";
import { badRequest, conflict, notFound } from "../training-programs/shared";
import { staffPersonRef } from "../training-teams/shared";
import { hasResearchCredential } from "./ai";
import { collegeDomains, ensureUniversity, loadColleges } from "./colleges";
import type { PlayerContext } from "./player-service";
import {
  loadFreshness,
  loadRulebooks,
  parseRulebook,
  rulebookLabel,
} from "./rulebooks";
import { checkRulebook } from "./rules-check";

/** "coach@email.uscupstate.edu" is on "uscupstate.edu"; so are students. */
export function isSchoolEmail(
  email: string | null | undefined,
  domains: readonly string[],
): boolean {
  const host = email?.toLowerCase().split("@")[1];
  if (!host) return false;
  return domains.some((domain) => {
    const parts = domain.toLowerCase().split(".");
    // "upr.edu.pr" is the school; "edu.pr" is every school there.
    const country = parts.at(-1)!.length === 2 && parts.at(-2)!.length <= 3;
    const root = parts.slice(country ? -3 : -2).join(".");
    return host === root || host.endsWith(`.${root}`);
  });
}

export async function adminOverview(now: Date): Promise<RecruitingAdmin> {
  const database = getDatabase();
  const [accounts, proposals, books] = await Promise.all([
    database
      .select({
        account: collegeAccounts,
        name: organizations.name,
        person: people,
      })
      .from(collegeAccounts)
      .innerJoin(
        organizations,
        eq(organizations.id, collegeAccounts.organizationId),
      )
      .leftJoin(people, eq(people.id, collegeAccounts.createdByPersonId))
      .orderBy(
        sql`${collegeAccounts.status} <> 'pending'`,
        asc(collegeAccounts.createdAt),
      )
      .limit(200),
    database
      .select()
      .from(recruitingRulebooks)
      .where(eq(recruitingRulebooks.status, "proposed"))
      .orderBy(desc(recruitingRulebooks.createdAt)),
    loadRulebooks(),
  ]);
  const colleges = await loadColleges(
    accounts.map((row) => row.account.universityId),
  );
  const fresh = await loadFreshness([...books.keys()], books, now);
  return {
    accounts: accounts.flatMap(({ account, name, person }) => {
      const college = colleges.get(account.universityId);
      if (!college) return [];
      return [
        {
          organizationId: account.organizationId,
          name,
          college,
          programs: account.programs as RecruitingProgram[],
          status: account.status as "pending" | "verified" | "declined",
          ...(person
            ? {
                askedBy: staffPersonRef(
                  { ...person, personId: person.id },
                  person.id,
                ),
              }
            : {}),
          ...(person?.email ? { email: person.email } : {}),
          schoolEmail: isSchoolEmail(
            person?.email,
            collegeDomains(account.universityId),
          ),
          ...(account.roleTitle ? { roleTitle: account.roleTitle } : {}),
          ...(account.staffPageUrl
            ? { staffPageUrl: account.staffPageUrl }
            : {}),
          createdAt: account.createdAt.toISOString(),
        },
      ];
    }),
    proposals: proposals.flatMap((row) => {
      const proposed = parseRulebook(row.content);
      // Only the same season is replaced; a new one joins it.
      const current = books
        .get(row.key)
        ?.find((book) => book.seasonStart === row.seasonStart);
      return proposed
        ? [
            {
              id: row.id,
              key: row.key,
              summary: row.summary,
              sources: row.sources,
              ...(current ? { current } : {}),
              proposed,
              createdAt: row.createdAt.toISOString(),
            },
          ]
        : [];
    }),
    checks: [...books.values()].flatMap((seasons) => {
      const book = seasonOn(seasons, now);
      if (!book) return [];
      const state = fresh.get(book.key)!;
      return {
        key: book.key,
        label: rulebookLabel(book),
        result: (state.last?.result ??
          "never") as RecruitingAdmin["checks"][number]["result"],
        ...(state.last?.summary ? { summary: state.last.summary } : {}),
        ...(state.checkedAt ? { checkedAt: state.checkedAt } : {}),
        overdue: state.overdue,
      };
    }),
    aiConfigured: hasResearchCredential(),
  };
}

export async function reviewRules(
  context: PlayerContext,
  input: { readonly id: string; readonly decision: "approve" | "dismiss" },
): Promise<void> {
  await getTransactionalDatabase().transaction(async (transaction) => {
    const [row] = await transaction
      .select()
      .from(recruitingRulebooks)
      .where(eq(recruitingRulebooks.id, input.id))
      .for("update");
    if (!row) notFound("This proposal was not found.");
    if (row.status !== "proposed") {
      conflict("Somebody already answered this, or a newer check replaced it.");
    }
    if (input.decision === "approve") {
      if (!parseRulebook(row.content)) {
        badRequest("This proposal can't be read as a rulebook.");
      }
      await transaction
        .update(recruitingRulebooks)
        .set({ status: "superseded" })
        .where(
          and(
            eq(recruitingRulebooks.key, row.key),
            eq(recruitingRulebooks.seasonStart, row.seasonStart),
            eq(recruitingRulebooks.status, "in-force"),
          ),
        );
    }
    await transaction
      .update(recruitingRulebooks)
      .set({
        status: input.decision === "approve" ? "in-force" : "dismissed",
        reviewedByPersonId: context.actor.personId,
        reviewedAt: context.now,
      })
      .where(eq(recruitingRulebooks.id, row.id));
    await transaction.insert(auditLog).values({
      actorPersonId: context.actor.personId,
      actorType: "person",
      action: `recruiting.rules.${input.decision}`,
      entityType: "recruiting-rulebook",
      entityId: row.id,
      reason: `${input.decision === "approve" ? "Approved" : "Dismissed"} a change to ${row.key}.`,
      traceId: context.requestId,
      createdAt: context.now,
    });
  });
}

export async function checkRulesNow(key: string, now: Date): Promise<void> {
  const seasons = (await loadRulebooks()).get(key);
  if (!seasons) notFound("Duna holds no rules with this name.");
  await checkRulebook(seasons, now);
}

/** A person's word on a program; later checks leave it alone. */
export async function confirmProgram(
  context: PlayerContext,
  input: {
    readonly universityId: string;
    readonly program: RecruitingProgram;
    readonly offered: boolean;
    readonly body?: GoverningBody;
    readonly division?: NcaaDivision;
  },
): Promise<void> {
  await getTransactionalDatabase().transaction(async (transaction) => {
    await ensureUniversity(transaction, input.universityId);
    const values = {
      offered: input.offered,
      governingBody: input.offered ? (input.body ?? null) : null,
      division: input.offered ? (input.division ?? null) : null,
      standing: "confirmed",
      checkedAt: context.now,
      confirmedByPersonId: context.actor.personId,
      updatedAt: context.now,
    };
    await transaction
      .insert(universityPrograms)
      .values({
        universityId: input.universityId,
        program: input.program,
        ...values,
      })
      .onConflictDoUpdate({
        target: [universityPrograms.universityId, universityPrograms.program],
        set: values,
      });
  });
}
