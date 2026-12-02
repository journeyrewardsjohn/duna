# Person and account

**Kind today:** mixed (four status columns on `people` that are set independently, plus explicit deletion and identity-verification machines). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Field                                           | Values                                                                                            | Written by                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `people.status` (enum `person_status`)          | `active`, `restricted`, `suspended`, `deleted`                                                    | `active`: `identity.ts`, `people-service.ts`, `services/people/import.ts`, `super-admin-people-service.ts`. `restricted`: `services/people/merge.ts`, `operator-service.ts`, `match-service.ts` (the merged-away row). `deleted`: `account-deletion.ts` `permanentlyDeleteAccount`. `suspended`: **no writer found**                                                     |
| `people.profile_claim_status` (CHECK)           | `claimed`, `unclaimed`, `claim-pending`, `merged`                                                 | `unclaimed`: `event-operations-service.ts`, `match-service.ts`, `database-repository.ts`, `sand-data/service.ts`. `claimed`: `people-service.ts`, `match-service.ts`, `operator-service.ts`, `account-deletion.ts`. `merged`: `services/people/merge.ts`, `match-service.ts`, `operator-service.ts`. `claim-pending`: **no writer found** (read in `catalog-service.ts`) |
| `people.profile_onboarding_status` (CHECK)      | `not-started`, `in-progress`, `guardian-required`, `complete`                                     | `packages/api/src/profile-onboarding.ts` `updatePlayingProfile`, `claimGuardianInvitation`; reset in `account-deletion.ts`                                                                                                                                                                                                                                               |
| `people.age_band`, `is_minor`                   | `unknown`, `under-13`, `teen`, `adult`                                                            | see `guardian-links-and-junior-consent.md`                                                                                                                                                                                                                                                                                                                               |
| `privacy_requests.status` (CHECK)               | `queued`, `identity-review`, `legal-hold`, `completed`, `cancelled`; kind `account-deletion` only | `packages/api/src/privacy.ts` `requestAccountDeletion`, `cancelAccountDeletion`; `account-deletion.ts` `permanentlyDeleteAccount`; `legal-hold`: **no writer found**                                                                                                                                                                                                     |
| `identity_verification_sessions.status` (CHECK) | `requires-input`, `processing`, `verified`, `canceled`, `redacted`                                | `packages/api/src/identity-verification.ts` `startStripeIdentityVerification`, `synchronizeIdentityVerification` (webhook)                                                                                                                                                                                                                                               |
| `people_merges.status`                          | `previewed`, `completed`                                                                          | `packages/api/src/services/people/merge.ts`                                                                                                                                                                                                                                                                                                                              |
| `people_import_batches.status`                  | `previewed`, `importing`, `completed`, `expired`                                                  | `packages/api/src/services/people/import.ts` (`expired`: writer not found there)                                                                                                                                                                                                                                                                                         |

Readers of `people.status = 'active'`: check-in (`loadPerson`, `readPassCode`), member card (`loadMemberWalletPassRecord`), phone messaging (`sendblue-outbox.ts`), search, and many others.

## States

| State (composite)           | Meaning                                                                     | Data                                                                       |
| --------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| placeholder                 | Created by a club, an event import or a match partner; nobody has signed in | `status = active`, `profile_claim_status = unclaimed`, no sign-in identity |
| signed up, not onboarded    | Has an account                                                              | `claimed`, `profile_onboarding_status = not-started` / `in-progress`       |
| onboarded                   | Playing profile done                                                        | `complete`                                                                 |
| junior waiting for guardian | Minor who finished their part                                               | `guardian-required`                                                        |
| merged away                 | Duplicate folded into another person                                        | `profile_claim_status = merged`, `status = restricted`                     |
| deletion pending            | Asked to delete; 7-day recovery window                                      | `privacy_requests.status = queued`                                         |
| deletion paused             | A money, subscription or ownership blocker appeared                         | `identity-review`                                                          |
| deleted                     | De-identified shell                                                         | `status = deleted`, request `completed`                                    |

Identity verification: `not-started` (no row) → `requires-input` ⇄ `processing` → `verified`; `canceled`; `redacted`.

## Events

| Event                             | Source                                     |
| --------------------------------- | ------------------------------------------ |
| Club adds / imports a person      | staff                                      |
| Sign-up / first sign-in           | user (identity provider)                   |
| Claim a placeholder profile       | user                                       |
| Complete playing profile          | user or guardian                           |
| Merge two people                  | staff (preview, then confirm)              |
| Request / cancel account deletion | user                                       |
| Deletion job runs                 | cron (workflow `privacy.account-deletion`) |
| Identity verification result      | webhook (Stripe Identity)                  |

## Transitions

| From                      | Event                      | Guard                                                                                      | To                                         | Side effects                                                                             |
| ------------------------- | -------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| (none)                    | club import / add          |                                                                                            | placeholder                                | club participant row; junior gets a guardian link `pending`                              |
| placeholder               | claim                      | invitation or matching identity (not traced in full)                                       | claimed                                    |                                                                                          |
| claimed, not-started      | `updatePlayingProfile`     | subject authority (`assertProfileSubjectAuthority`)                                        | complete, or guardian-required for a minor | audit                                                                                    |
| guardian-required         | guardian claims invitation | adult guardian                                                                             | in-progress / complete                     | guardianship `pending`                                                                   |
| two people                | merge confirm              | preview exists; both juniors or both adults; same guardians (per `docs/product/people.md`) | one `merged` + `restricted`                | rows moved in one transaction; `people_merges.completed`                                 |
| active                    | request deletion           | readiness (`getAccountDeletionReadiness`)                                                  | deletion pending                           | workflow job scheduled at `created_at + 7 days`; media contained (`containAccountMedia`) |
| deletion pending / paused | cancel                     | status in `queued`, `identity-review`                                                      | active                                     | job marked done                                                                          |
| deletion pending          | job runs                   | recovery window passed; `deletionStillReady`                                               | deleted                                    | provider copies removed; row de-identified                                               |
| deletion pending          | job runs                   | a blocker appeared                                                                         | deletion paused                            | audit `privacy.account_deletion_paused`                                                  |
| verification any          | webhook                    |                                                                                            | per Stripe status                          | `kyc_status`, `payout_held = (status != verified)`, `age_verified_at` on verified        |

## Who may cause each transition

| Role           | May                                                                      |
| -------------- | ------------------------------------------------------------------------ |
| Player         | sign up, claim, onboard, request and cancel deletion, start verification |
| Guardian       | onboard a dependant                                                      |
| Manager, owner | import, add, merge (roles per `docs/product/people.md`)                  |
| Super admin    | create / activate people (`super-admin-people-service.ts`)               |
| Webhook        | identity verification                                                    |
| Cron           | permanent deletion                                                       |

## Invariants

1. At most one open deletion request per person. DB partial unique index (`privacy_request_active_unique`).
2. Deletion never runs before `created_at + 7 days`. Code (`permanentlyDeleteAccount` throws).
3. `age_band` in `under-13` / `teen` implies `is_minor`. DB CHECK.
4. A merged person is `restricted`. Code, same transaction as the merge.
5. A deleted person keeps no profile fields. Code (one batch in `permanentlyDeleteAccount`).

## Terminal states

`deleted`; `merged`; request `completed` / `cancelled`; verification `redacted`.

## Timeouts and background jobs

| What                     | Value                                                                                       | Where                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Deletion recovery window | 7 days                                                                                      | `account-deletion.ts` `ACCOUNT_DELETION_GRACE_PERIOD_MS` |
| Deletion job             | workflow `privacy.account-deletion`, run by `apps/hq/app/api/cron/workflows` (every minute) | `workflows.ts`                                           |
| Paused deletion          | no timeout found                                                                            |                                                          |

## What the user sees

| State             | Player web                                      | Player native    | HQ                               | Pro         |
| ----------------- | ----------------------------------------------- | ---------------- | -------------------------------- | ----------- |
| placeholder       | none (no account)                               | none             | person in People, not yet joined | roster name |
| onboarding        | onboarding steps                                | onboarding steps | none                             | none        |
| guardian-required | "a parent must finish" (not traced)             | same             | household shows guardian pending | none        |
| deletion pending  | settings shows the date and Cancel (not traced) | same             | none found                       | none        |
| deletion paused   | not traced                                      | not traced       | none found                       | none        |
| merged away       | none                                            | none             | hidden from People               | none        |

## Interactions with other machines

| Other machine        | Direction | Where                                                                                                      | One transaction? |
| -------------------- | --------- | ---------------------------------------------------------------------------------------------------------- | ---------------- |
| Guardian links       | writes    | import, `claimGuardianInvitation`, deletion                                                                | partly           |
| Org membership       | reads     | deletion readiness (organisation ownership)                                                                | no               |
| Money, subscriptions | reads     | `deletionStillReady`                                                                                       | no               |
| Payouts              | writes    | `synchronizeIdentityVerification` (`payout_held`)                                                          | not traced       |
| Check-in pass        | cascade   | `member_passes.person_id` on delete cascade (rows survive de-identification, since the person row is kept) | n/a              |

## If implicit: the explicit machine it should be

`placeholder → claimed → onboarded`, with `merged`, `deletion-pending`, `deletion-paused`, `deleted` as explicit states of one account lifecycle. Today it takes `people.status`, `profile_claim_status`, `profile_onboarding_status` and `privacy_requests.status` together; the writers per field are in the table above.

## Gaps and risks noticed

1. **`suspended` has no writer.** The enum value exists and contracts expose it; nothing sets it, so there is no way to suspend an account. Severity: dead state / missing control. Confirmed (no writer found).
2. **`claim-pending` and `legal-hold` have no writer.** `catalog-service.ts` reads `claim-pending`; `privacy.ts` handles `legal-hold`; nothing produces either. Severity: dead states. Confirmed (no writer found).
3. **A paused deletion never resumes by itself.** `permanentlyDeleteAccount` moves `queued → identity-review` when a blocker appears and returns; later runs answer `identity-review` without re-checking. The person must cancel and ask again. No surface for this state was found. Severity: stuck user. Confirmed in code (surfaces not traced).
4. **No sign-in check on `people.status` was found** in `context.ts`, `auth.ts` or `identity.ts` (searched for a status filter). A `restricted` (merged-away) person with a session may still act. Severity: wrong result. Possible, not confirmed.
5. **A deleted person keeps their check-in pass row.** `permanentlyDeleteAccount` de-identifies the person row instead of deleting it, so the cascade never fires; `readPassCode` refuses because the person is not `active`, which is safe, but the pass key and secret remain. Severity: data kept longer than promised. Possible, not confirmed (the deletion batch was not read line by line for `member_passes`).
6. **Merged-away is expressed as `restricted`.** The same value would mean a moderation restriction; readers cannot tell them apart without `profile_claim_status`. Severity: confusing. Confirmed in code.
7. **Import batch `expired`** exists in the list; its writer was not found in `import.ts`. Severity: dead state or lazy expiry. Possible, not confirmed.
