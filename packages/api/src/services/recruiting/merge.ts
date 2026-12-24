/**
 * Merging two people records (services/people/merge.ts): the kept record
 * gets the recruiting page, list and marks of the merged one where it has
 * none. Nobody said yes for the kept record, so the page comes across
 * paused and off the open listing.
 */
import { sql } from "drizzle-orm";
import type { Transaction } from "../training-programs/shared";

export async function mergeRecruiting(
  transaction: Transaction,
  input: { readonly keepId: string; readonly mergeId: string },
): Promise<void> {
  const { keepId, mergeId } = input;
  await transaction.execute(sql`
    update recruiting_family_contacts set person_id = ${keepId}
      where person_id = ${mergeId}
        and not exists (select 1 from recruiting_profiles where person_id = ${keepId})
        and not exists (select 1 from recruiting_family_contacts where person_id = ${keepId})`);
  await transaction.execute(sql`
    update recruiting_profiles set person_id = ${keepId}, listed_publicly = false,
        status = case when status = 'live' then 'paused' else status end
      where person_id = ${mergeId}
        and not exists (select 1 from recruiting_profiles where person_id = ${keepId})`);
  await transaction.execute(sql`
    update recruiting_profiles set status = 'paused', listed_publicly = false
      where person_id = ${mergeId} and status = 'live'`);
  await transaction.execute(sql`
    update recruiting_profile_colleges set person_id = ${keepId}
      where person_id = ${mergeId}
        and not exists (select 1 from recruiting_profile_colleges where person_id = ${keepId})`);
  await transaction.execute(sql`
    insert into recruiting_favorites (organization_id, person_id, interest, shared, note, created_by_person_id, created_at, updated_at)
      select organization_id, ${keepId}, interest, shared, note, created_by_person_id, created_at, updated_at
        from recruiting_favorites where person_id = ${mergeId}
      on conflict do nothing`);
  await transaction.execute(sql`
    delete from recruiting_favorites where person_id = ${mergeId}`);
  await transaction.execute(sql`
    insert into recruiting_list_players (list_id, person_id)
      select list_id, ${keepId} from recruiting_list_players where person_id = ${mergeId}
      on conflict do nothing`);
  await transaction.execute(sql`
    delete from recruiting_list_players where person_id = ${mergeId}`);
}
