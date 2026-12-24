/**
 * Setting a college up in one go: the club-creation step has just made the
 * organization and its owner, so the person has no session in it yet.
 */
import type { RecruitingProgram } from "@duna/core";
import { getDatabase, organizationMemberships, people } from "@duna/db";
import { and, eq } from "drizzle-orm";
import { checkAffiliation } from "./affiliation-check";
import { hasResearchCredential } from "./ai";
import { startCollege } from "./college-service";
import { forbidden } from "../training-programs/shared";

export async function startCollegeForOwner(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly universityId: string;
  readonly programs: readonly RecruitingProgram[];
  readonly roleTitle: string;
  readonly staffPageUrl: string;
  readonly requestId: string;
  readonly now: Date;
}): Promise<void> {
  const [owner] = await getDatabase()
    .select({ name: people.displayName })
    .from(organizationMemberships)
    .innerJoin(people, eq(people.id, organizationMemberships.personId))
    .where(
      and(
        eq(organizationMemberships.organizationId, input.organizationId),
        eq(organizationMemberships.personId, input.personId),
        eq(organizationMemberships.role, "owner"),
        eq(organizationMemberships.active, true),
      ),
    )
    .limit(1);
  if (!owner) forbidden("Only the owner sets a college account up.");
  await startCollege(
    {
      actor: {
        personId: input.personId,
        displayName: owner.name,
        roles: ["owner"],
        organizationId: input.organizationId,
        scopes: ["members:write"],
        ageBand: "adult",
        isDemo: false,
      },
      organizationId: input.organizationId,
      requestId: input.requestId,
      now: input.now,
    },
    input,
  );
}

/** Looks up the school's association now rather than at the next run. */
export async function checkCollegeSoon(universityId: string, now: Date) {
  if (hasResearchCredential()) await checkAffiliation(universityId, now);
}
