# Guardian links and junior consent

**Kind today:** mixed (a guardian link has an explicit review status plus a redundant boolean; "is a junior" is a stored flag that goes stale; the households tables are schema only). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing                  | Where                                                                                                                                                                                                                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guardian link          | `guardianships` (`packages/db/src/schema.ts`): `review_status` (`pending`, `verified`, `rejected`; CHECK), `verified` boolean, `verified_at`, `reviewed_at`, `can_approve_spending` (default true), `relationship`                                                                                              |
| Guardian invitation    | `guardian_invitations.status` (`pending`, `claimed`, `expired`, `cancelled`; CHECK), `expires_at`                                                                                                                                                                                                               |
| Age                    | `people.birth_date`, `people.age_band` (`unknown`, `under-13`, `teen`, `adult`), `people.is_minor`; CHECK: a junior band implies `is_minor`                                                                                                                                                                     |
| Consent records        | `consents` (`scope` enum `consent_scope`, `granted`, `occurred_at`, `accepted_as` in `self`, `guardian`, `organization-authority`); `health_consents` (see `health-connection.md`)                                                                                                                              |
| Households (W3 schema) | `packages/db/src/schema/households.ts`: `households`, `household_members` (`active`, `removed`), `household_invitations` (`pending`, `accepted`, `declined`, `expired`, `cancelled`), `household_consents` (kinds `account`, `verifiable-parental-consent`, `public-profile`, `video`, `messaging`, `location`) |
| Households router      | `packages/api/src/routers/households.ts`: demo fixtures in demo mode, `notImplementedYet` otherwise. **No service writes these tables.**                                                                                                                                                                        |
| Create link (pending)  | `packages/api/src/profile-onboarding.ts` `claimGuardianInvitation`; `services/people/household.ts` (`linkGuardian`); `services/people/import.ts`; `identity.ts`                                                                                                                                                 |
| Review link            | `packages/api/src/identity.ts` `reviewGuardianship`                                                                                                                                                                                                                                                             |
| Invitation             | `profile-onboarding.ts` `createGuardianInvitation`, `issueGuardianInvitation`, `loadGuardianInvitation`, `claimGuardianInvitation`                                                                                                                                                                              |
| Age now                | `packages/api/src/age-band.ts` `currentAgeBand` (computed from the birth date per request), `refreshStoredAgeBands` (daily, from `services/health/retention.ts`)                                                                                                                                                |
| Guardian reads         | `services/arrival/index.ts` `juniorsOf`; `services/check-in/index.ts` `guardedJunior`; `messaging-guardian-access.ts` `verifiedGuardianMembership`; `waiver-service.ts` `executeWaiver`; `services/health/consent.ts`                                                                                           |

## States

Guardian link:

| State      | Meaning                                    | Data                                                           |
| ---------- | ------------------------------------------ | -------------------------------------------------------------- |
| `pending`  | Claimed or entered by a club; not reviewed | `review_status = 'pending'`, `verified = false`                |
| `verified` | Duna confirmed the relationship            | `review_status = 'verified'`, `verified = true`, `verified_at` |
| `rejected` | Refused                                    | `review_status = 'rejected'`, `verified = false`               |
| ended      | The junior became an adult                 | **no data change**: the row stays `verified`                   |

Guardian invitation: `pending` → `claimed` / `cancelled` (replaced by a new one) / expired (derived in `loadGuardianInvitation` when `expires_at <= now`).

Junior's age: `under-13` → `teen` at 13 → `adult` at 18 (computed live by `currentAgeBand`; the stored columns follow at the next daily run).

## Events

| Event                            | Source                                         |
| -------------------------------- | ---------------------------------------------- |
| Junior asks a guardian to finish | junior (invitation link)                       |
| Club links or imports a guardian | staff                                          |
| Guardian accepts the invitation  | guardian (adult account)                       |
| Review decision                  | Duna reviewer (`reviewGuardianship`)           |
| Birthday (13th, 18th)            | time                                           |
| Daily age refresh                | cron (`/api/cron/health-retention`, 04:40 UTC) |
| Consent given / withdrawn        | guardian or the person                         |

## Transitions

| From                 | Event               | Guard                                               | To                                   | Side effects                                                       |
| -------------------- | ------------------- | --------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------ |
| (none)               | invitation issued   | minor exists                                        | invitation `pending`                 | earlier pending invitations → `cancelled`; expires in 14 days      |
| invitation `pending` | guardian claims     | guardian has completed adult age setup; not expired | invitation `claimed`; link `pending` | junior's onboarding status moves on                                |
| (none)               | club links / import |                                                     | link `pending`                       | consent "not recorded"                                             |
| link `pending`       | review: verified    | recorded parental consent exists                    | `verified`                           | `verified = true`, `verified_at`, reviewer recorded                |
| link `pending`       | review: rejected    |                                                     | `rejected`                           |                                                                    |
| link reviewed        | review again        |                                                     | refused ("already …")                |                                                                    |
| junior `teen`        | 18th birthday       |                                                     | adult                                | `currentAgeBand` changes at once; `is_minor` at the next daily run |

## Who may cause each transition

| Role           | May                                                                              |
| -------------- | -------------------------------------------------------------------------------- |
| Junior         | start an invitation                                                              |
| Guardian       | claim; then act for the junior where the link is `verified`                      |
| Manager, owner | `linkGuardian`, `inviteGuardian` (creates `pending` only)                        |
| Duna reviewer  | verify / reject (role check inside `reviewGuardianship`; exact scope not traced) |
| Cron           | refresh stored age bands                                                         |

## Invariants

1. `verified = true` iff `review_status = 'verified'`. **Code only**: every reader that matters checks both, or only one (gap 3); no DB CHECK ties them.
2. A link is reviewed once. Code (`reviewGuardianship` refuses a second decision).
3. Verification needs a recorded parental consent. Code.
4. A junior band implies `is_minor`. DB CHECK.
5. A guardian acts only for a current minor. **Enforced in some readers only** (gap 1).

## Terminal states

`rejected` (no path back was found); invitation `claimed`, `cancelled`. `verified` has no exit in data.

## Timeouts and background jobs

| What                     | Value      | Where                                                    |
| ------------------------ | ---------- | -------------------------------------------------------- |
| Guardian invitation life | 14 days    | `profile-onboarding.ts` `issueGuardianInvitation`        |
| Stored age band refresh  | daily      | `services/health/retention.ts` → `refreshStoredAgeBands` |
| Review SLA               | none found |                                                          |

## What the user sees

| State              | Player web                                                          | Player native                                             | HQ                                | Pro  |
| ------------------ | ------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------- | ---- |
| invitation pending | `/join/guardian/[token]` page                                       | none                                                      | household: guardian invited       | none |
| link pending       | guardian cannot yet act (not traced)                                | junior sections absent (`juniorsOf` needs verified)       | household: review state "pending" | none |
| verified           | acting-for switcher (`apps/web/components/app-shell/acting-for.ts`) | junior sections in Location, arrival sheet for the junior | household: verified               | none |
| rejected           | not traced                                                          | none                                                      | household: rejected               | none |
| junior turned 18   | not traced                                                          | junior sections disappear after the daily run             | not traced                        | none |

## Interactions with other machines

| Other machine     | Direction | Where                                                         | One transaction? |
| ----------------- | --------- | ------------------------------------------------------------- | ---------------- |
| Check-in          | read      | `guardedJunior` (self check-in for a junior)                  | no               |
| Arrival switches  | read      | `juniorsOf`, `locationSwitchRule`                             | no               |
| Waivers           | read      | `executeWaiver` (guardian signs for a minor)                  | no               |
| Messaging         | read      | `verifiedGuardianMembership`                                  | n/a              |
| Health            | read      | `services/health/consent.ts`, `policy.ts`                     | no               |
| Person onboarding | write     | `claimGuardianInvitation` sets the junior's onboarding status | not traced       |
| Account deletion  | delete    | `account-deletion.ts` deletes links and invitations           | batch            |

## If implicit: the explicit machine it should be

`pending → verified → ended (aged-out | revoked)`, `pending → rejected`, with `verified` the only stored truth (drop the boolean) and `ended` written when the junior turns 18 or a guardian is removed. Today: `review_status` and `verified` are both set in `reviewGuardianship`; both are set to pending / false in `claimGuardianInvitation`, `household.ts`, `import.ts`, `identity.ts`; "is still a minor" is read from `people.is_minor` in `juniorsOf` and from nothing in `guardedJunior` and `verifiedGuardianMembership`.

## Gaps and risks noticed

1. **Fixed (G8) for check-in and messaging.** `guardedJunior` (with the request's `now`) and `verifiedGuardianMembership` (`CURRENT_DATE`) now refuse a link whose junior's birth date is 18 or more years back; the link row is not ended (gap 2), and a junior with no birth date is still judged by the link alone (gap 4). Tests: `check-in.integration.test.ts` and `club-service-contact.integration.test.ts` "G8: …". Was: **A guardian keeps powers over an adult.** `guardedJunior` (check-in for `forPersonId`) and `verifiedGuardianMembership` (reading conversations as a guardian) check the link and the guardian, not that the junior is still a minor. After the 18th birthday the former guardian can still check them in and still passes the messaging guardian test. Health and arrival do stop. Severity: privacy (wrong result). Confirmed in code.
2. **Nothing ends or revokes a verified link.** No update sets a verified link back, and no delete exists outside account deletion and merge. A guardian who should lose access (custody change) cannot be removed. Severity: stuck / privacy. Confirmed (no writer found).
3. **Readers disagree on what "verified" is.** `executeWaiver` checks `review_status = 'verified'` only; `juniorsOf`, `guardedJunior` and messaging check both columns. They agree only while invariant 1 holds, which no constraint guarantees. Severity: latent wrong result. Confirmed in code.
4. **Stored `is_minor` lags by up to a day**, and only for people with a birth date. A junior imported without a birth date and marked a minor never ages out. Severity: wrong result. Confirmed in code (`refreshStoredAgeBands` filters on `birth_date IS NOT NULL`).
5. **Households are designed but not built.** The four `household_*` tables and the frozen contract exist; the router throws `notImplementedYet` outside demo mode. Consent kinds `location`, `video`, `messaging`, `public-profile` therefore have no record anywhere except the audit log of the arrival switches. Severity: missing machine. Confirmed in code.
6. **A pending link has no timeout and no reviewer queue was found.** A club-entered guardian stays `pending`; the junior stays "contacted through a verified guardian only", so cannot be messaged. Severity: stuck user. Possible, not confirmed (the review surface was not traced).
7. **`can_approve_spending` defaults to true** on every new link, including club-entered ones, and takes effect the moment the link is verified. Severity: money adjacent. Confirmed in schema.
8. **`rejected` is a dead end.** `reviewGuardianship` refuses a second decision; a wrongly rejected parent has no path except a new link, and the unique rule on the pair was not checked. Severity: stuck user. Possible, not confirmed.
