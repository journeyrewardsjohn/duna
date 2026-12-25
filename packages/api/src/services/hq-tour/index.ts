/**
 * The short tour of Duna HQ a person gets when they first open it after
 * accepting a club's invitation. Due once per person and club; finishing or
 * skipping it is remembered beside the other things shown once
 * (`moment_views`). What the tour shows is decided by HQ from their role.
 */
import {
  getDatabase,
  momentViews,
  organizationStaffInvitations,
  organizationStaffProfiles,
} from "@duna/db";
import { and, eq } from "drizzle-orm";
import type { HqTour } from "../../contracts/hq-tour";
import { markMomentsSeen } from "../moments";

export const hqTourKey = (organizationId: string) =>
  `hq-tour:${organizationId}`;

export async function loadHqTour(input: {
  readonly personId: string;
  readonly organizationId: string;
}): Promise<HqTour> {
  const database = getDatabase();
  const [accepted, seen, profile] = await Promise.all([
    database.query.organizationStaffInvitations.findFirst({
      where: and(
        eq(organizationStaffInvitations.organizationId, input.organizationId),
        eq(organizationStaffInvitations.claimedByPersonId, input.personId),
        eq(organizationStaffInvitations.status, "claimed"),
      ),
      columns: { id: true },
    }),
    database.query.momentViews.findFirst({
      where: and(
        eq(momentViews.personId, input.personId),
        eq(momentViews.momentKey, hqTourKey(input.organizationId)),
      ),
      columns: { id: true },
    }),
    database.query.organizationStaffProfiles.findFirst({
      where: and(
        eq(organizationStaffProfiles.organizationId, input.organizationId),
        eq(organizationStaffProfiles.personId, input.personId),
        eq(organizationStaffProfiles.active, true),
      ),
      columns: { staffRole: true },
    }),
  ]);
  return {
    due: Boolean(accepted) && !seen,
    director: profile?.staffRole === "director",
  };
}

/** Finished or skipped: either way it does not come back by itself. */
export async function finishHqTour(input: {
  readonly personId: string;
  readonly organizationId: string;
  readonly now: Date;
}): Promise<void> {
  await markMomentsSeen({
    personId: input.personId,
    keys: [hqTourKey(input.organizationId)],
    surface: "hq",
    now: input.now,
  });
}
