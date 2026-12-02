# Health connection and consent (brief)

**Kind today:** mixed (`health_connections.status` is explicit; a junior's permission to collect is derived from an append-only consent log, guardian links and today's age). **Area:** identity. **Modelled in TLA+:** see README

It is a real lifecycle. Traced at outline level; `docs/HEALTH_PRIVACY.md` is the reference.

## Where it lives

| Thing          | Where                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connection     | `health_connections.status`: `active`, `paused`, `revoked` (CHECK); `consent_version`, `revoked_at`, `purge_requested_at`. `packages/db/src/schema.ts`                                                                                                                                                                                                               |
| Consent log    | `health_consents` (append-only): `actor_role` (`subject`, `guardian`, `system`), `kind` (`collection`, `grant`), `decision` (`granted`, `denied`, `withdrawn`). `packages/db/src/schema/health.ts`                                                                                                                                                                   |
| Sharing grant  | `health_sharing_grants` (`revoked_at`); a junior's grant needs a guardian's approval                                                                                                                                                                                                                                                                                 |
| Retention runs | `health_retention_runs`                                                                                                                                                                                                                                                                                                                                              |
| Connect / sync | `packages/api/src/health-service.ts` `syncHealthSamples` (creates or reactivates the connection as `active`), `saveHealthCheckIn`                                                                                                                                                                                                                                    |
| Disconnect     | `health-service.ts` `disconnectHealth` (`revoked`, deletes immediately)                                                                                                                                                                                                                                                                                              |
| Grants         | `health-service.ts` `createHealthSharingGrant`, `revokeHealthSharingGrant`; `healthGrantAllows`, `healthAccessAllows`, `healthSummaryVisibleTo`                                                                                                                                                                                                                      |
| Juniors        | `packages/api/src/services/health/consent.ts` `deriveMinorCollectionConsent`, `loadHealthSubjectState`, `decideForSubject`, `requireHealthEligibility`, `recordHealthConsent`, `loadGuardedMinorIds`; `services/health/minor-service.ts` (`recordTeenOptIn`; a withdrawal path sets `paused` + `purge_requested_at` and revokes grants); `services/health/policy.ts` |
| Retention      | `services/health/retention.ts` `runHealthRetention` (also calls `refreshStoredAgeBands`); cron `apps/web/app/api/cron/health-retention`, `40 4 * * *`                                                                                                                                                                                                                |

## States

| State     | Meaning                                                    | Data                                          |
| --------- | ---------------------------------------------------------- | --------------------------------------------- |
| none      | Never connected                                            | no row                                        |
| `active`  | Syncing                                                    | `status = 'active'`                           |
| `paused`  | A junior's consent was withdrawn; data waits for the purge | `status = 'paused'`, `purge_requested_at` set |
| `revoked` | Disconnected; data deleted                                 | `status = 'revoked'`, `revoked_at`            |

Junior collection consent (derived by `deriveMinorCollectionConsent`): not asked → teen opted in → guardian approved → withdrawn. Under 13: not offered.

## Events

| Event                           | Source                                |
| ------------------------------- | ------------------------------------- |
| Connect and first sync          | player (device)                       |
| Teen opts in                    | player (13 to 17)                     |
| Guardian approves / withdraws   | guardian (verified, adult today)      |
| Disconnect                      | player                                |
| Create / revoke a sharing grant | player; guardian decides for a junior |
| Birthday (13th, 18th)           | time                                  |
| Daily retention                 | cron                                  |

## Transitions

| From                | Event                      | Guard                                                                                         | To                                                | Side effects                                                                                            |
| ------------------- | -------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| none / `revoked`    | sync                       | eligible (`requireHealthEligibility`): adult, or a teen with opt-in and a guardian's approval | `active`                                          | samples stored encrypted                                                                                |
| `active`            | consent withdrawn (junior) |                                                                                               | `paused`                                          | open grants revoked; purge requested                                                                    |
| `paused`            | daily retention            | `purge_requested_at` set                                                                      | data purged (the resulting status was not traced) | "Syncing can restart only after the purge and fresh consents"                                           |
| `active` / `paused` | disconnect                 |                                                                                               | `revoked`                                         | data deleted at once; `purge_requested_at` cleared                                                      |
| junior              | turns 18                   |                                                                                               | adult rules                                       | guardian-approved grants stop being readable; guardian visibility ends (links are read only for minors) |
| junior              | turns 13                   |                                                                                               | must opt in afresh                                | no earlier consent exists                                                                               |

## Who may cause each transition

| Role           | May                                                                            |
| -------------- | ------------------------------------------------------------------------------ |
| Player (adult) | connect, disconnect, grant, revoke                                             |
| Teen           | opt in; withdraw                                                               |
| Guardian       | approve, withdraw, decide a junior's grant                                     |
| Coach, staff   | read only what a grant allows (`healthAccessAllows`, `healthSummaryVisibleTo`) |
| Cron           | purge                                                                          |

## Invariants

1. Status is `active`, `paused` or `revoked`. DB CHECK.
2. Health data for an under-13 is never collected. Code (`policy.ts`).
3. A junior's data is collected only with the teen's opt-in and a current adult guardian's approval. Code (`deriveMinorCollectionConsent`, `linkedAdultGuardianIds`).
4. The consent log is append-only. Convention (no update found; not a DB rule).
5. Health never appears on check-in or arrival surfaces. Code and tests named in `docs/product/arrival.md`.

## Terminal states

`revoked` (reconnecting creates or reactivates a connection).

## Timeouts and background jobs

| What                   | Value            | Where                  |
| ---------------------- | ---------------- | ---------------------- |
| Retention run          | daily, 04:40 UTC | `apps/web/vercel.json` |
| Purge after withdrawal | next daily run   | `runHealthRetention`   |

## What the user sees

| State     | Player web | Player native                            | HQ                       | Pro                      |
| --------- | ---------- | ---------------------------------------- | ------------------------ | ------------------------ |
| none      | not traced | Health intro and consent                 | none                     | none                     |
| `active`  | not traced | Health dashboard (`loadHealthDashboard`) | only what a grant allows | only what a grant allows |
| `paused`  | not traced | not traced                               | nothing                  | nothing                  |
| `revoked` | not traced | back to the intro                        | nothing                  | nothing                  |

## Interactions with other machines

Guardian links (reads; a guardian must be verified and an adult today); age bands (`currentAgeBand`, and the daily `refreshStoredAgeBands` that other machines depend on runs inside this cron); video overlays (`loadHealthVideoOverlay`); account deletion.

## If implicit: the explicit machine it should be

Store the junior's collection consent as a state (`not-asked → teen-opted-in → guardian-approved → withdrawn`) beside the connection, written by the same functions that append to `health_consents`, so readers do not replay the log.

## Gaps and risks noticed

1. **The stored age flag for the whole platform is refreshed by the health cron.** `refreshStoredAgeBands` runs inside `runHealthRetention`. If the health retention job fails or is switched off, `people.is_minor` stops updating, which arrival (`juniorsOf`) and check-in display rely on. Severity: wrong result elsewhere. Confirmed in code.
2. **`paused` after the purge.** What status a purged connection ends in, and how a family resumes, was not traced; the doc says fresh consents are required. Severity: possible stuck user. Not found.
3. **Withdrawal purges at the next daily run, not at once**, while Disconnect deletes immediately; for up to a day the data exists with consent withdrawn (reads are blocked by policy; not verified for every reader). Severity: privacy, low. Confirmed in `docs/HEALTH_PRIVACY.md`.
4. **Player web and HQ representations were not traced.** Not found.
