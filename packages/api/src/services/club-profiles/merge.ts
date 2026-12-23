/**
 * Merging two people records in one club (services/people/merge.ts): the
 * kept record gets the merged record's club page, or fills the blanks of
 * its own. Nobody said yes for the kept record, so what the merged one
 * allowed on the website is not carried over.
 */
import { clubPlayerProfiles, clubPlayerProfileValues } from "@duna/db";
import { eq, sql } from "drizzle-orm";
import type { Transaction } from "../training-programs/shared";
import { lockProfile } from "./shared";

export async function mergeClubProfiles(
  transaction: Transaction,
  input: {
    readonly organizationId: string;
    readonly keepId: string;
    readonly mergeId: string;
    readonly now: Date;
  },
): Promise<void> {
  const from = await lockProfile(
    transaction,
    input.organizationId,
    input.mergeId,
  );
  if (!from) return;
  const offWebsite = {
    asked: null,
    askedAt: null,
    shared: null,
    sharedAt: null,
    updatedAt: input.now,
  };
  const to = await lockProfile(transaction, input.organizationId, input.keepId);
  if (!to) {
    await transaction
      .update(clubPlayerProfiles)
      .set({ ...offWebsite, personId: input.keepId })
      .where(eq(clubPlayerProfiles.id, from.id));
    return;
  }
  await transaction
    .update(clubPlayerProfiles)
    .set({
      jerseyNumber: to.jerseyNumber ?? from.jerseyNumber,
      position: to.position ?? from.position,
      headline: to.headline ?? from.headline,
      photoUrl: to.photoUrl ?? from.photoUrl,
      filmUrl: to.filmUrl ?? from.filmUrl,
      updatedAt: input.now,
    })
    .where(eq(clubPlayerProfiles.id, to.id));
  await transaction.execute(sql`
    insert into ${clubPlayerProfileValues} (profile_id, field_id, value, updated_by_person_id)
    select ${to.id}, field_id, value, updated_by_person_id
      from ${clubPlayerProfileValues} where profile_id = ${from.id}
    on conflict do nothing`);
  await transaction
    .update(clubPlayerProfiles)
    .set({ ...offWebsite, leftAt: from.leftAt ?? input.now })
    .where(eq(clubPlayerProfiles.id, from.id));
}
