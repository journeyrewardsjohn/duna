# Organisation onboarding and set-up

**Kind today:** mixed (the AI set-up run is an explicit leased state machine; the set-up checklist is derived on every read and stored nowhere; brand publish states live in the theme record and were only partly traced). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing               | Where                                                                                                                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace creation  | `packages/api/src/organization-onboarding.ts` `provisionWorkOSOrganization` (requires the HQ terms to be accepted)                                                                                                                                            |
| Checklist (derived) | `packages/api/src/organization-setup.ts` `getOrganizationSetupReadiness`: steps `business`, `venue`, `people`, `brand`, `payments`, each with `complete`                                                                                                      |
| Set-up run          | `setup_runs.status`: `queued`, `reading`, `review`, `applied`, `failed`, `cancelled`; `outcome`: `complete`, `no-website`, `site-unreachable`, `found-very-little`; source kind `website`, `google-listing`, `description`. `packages/db/src/schema/setup.ts` |
| Run page            | `setup_run_pages.status`: `queued`, `reading`, `read`, `failed`, `skipped`                                                                                                                                                                                    |
| Proposal            | `setup_proposals.decision`: `pending`, `kept`, `edited`, `skipped`, `applied`, `superseded`; category `identity`, `contact`, `places`, `offerings`, `team`, `policies`                                                                                        |
| Field provenance    | `person`, `website`, `google-listing`, `description`, `duna`                                                                                                                                                                                                  |
| Run engine          | `packages/api/src/services/setup/runs.ts` `startSetupRun`, `advanceSetupRun`, `scheduleSetupRunAdvance`, `needsAdvance`, `getSetupRun`, `cancelSetupRun`, `failSetupRun`, `finishSetupRun`, `processPendingSetupRuns`, `purgeExpiredSetupRunData`             |
| Decisions and apply | `packages/api/src/services/setup/proposals.ts` `decideSetupProposal`, `decideSetupProposalGroup`, `applySetupProposals`                                                                                                                                       |
| Limits              | `packages/api/src/services/setup/limits.ts` `setupLimits`                                                                                                                                                                                                     |
| Brand               | `docs/product/club-brand.md`; `operator.updateTheme` (owner or admin only); `packages/api/src/services/brand/` (`logo.ts`, `studio.ts`); card backgrounds in `member-card-background-jobs.md`                                                                 |

## States

Set-up run:

| State       | Meaning                                                | Data                                                                     |
| ----------- | ------------------------------------------------------ | ------------------------------------------------------------------------ |
| `queued`    | Waiting for a step                                     | `status = 'queued'`                                                      |
| `reading`   | A worker holds the lease                               | `status = 'reading'`, `updated_at` within `leaseMs` (90 s)               |
| stalled     | The worker died                                        | **derived**: `reading` and `updated_at` older than 90 s (`needsAdvance`) |
| `review`    | Proposals are ready for the person                     |                                                                          |
| `applied`   | The person's kept proposals were written               |                                                                          |
| `failed`    | Could not finish (with a reason; `failure-reasons.ts`) |                                                                          |
| `cancelled` | The person stopped it                                  | `finished_at`; queued pages → `skipped`                                  |

Checklist step: `complete` true / false, recomputed from live data (for example `venue` needs an active venue with at least one court; `payments` needs the legal address and payout verification).

Brand (from `docs/product/club-brand.md`): "Save brand" (draft) and "Publish brand" (published); a card background is `ready` then published or discarded. "Pending" appears only as the design rule that pending states never desaturate a club's brand; no `pending` brand status was found in code.

## Events

| Event                         | Source                                         |
| ----------------------------- | ---------------------------------------------- |
| Create the organisation       | owner                                          |
| Start a run                   | owner / admin                                  |
| Step finishes / lease lapses  | system (request `waitUntil`, or the next poll) |
| Keep / edit / skip a proposal | owner / admin                                  |
| Apply                         | owner / admin                                  |
| Cancel                        | owner / admin                                  |
| Save brand / publish brand    | owner or admin                                 |

## Transitions

| From                 | Event                           | Guard                                                                                             | To          | Side effects                                                                                        |
| -------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| (none)               | start                           | providers configured; address valid; no run `queued` / `reading` for the club; under 6 runs a day | `queued`    | earlier `review` / `applied` runs are superseded (their pending proposals; not traced line by line) |
| `queued`             | claim a step                    | conditional update                                                                                | `reading`   | lease starts                                                                                        |
| `reading` (stale)    | claim a step                    | `updated_at < now - 90 s`                                                                         | `reading`   | taken over                                                                                          |
| `reading`            | step budget used (40 s)         |                                                                                                   | `queued`    | next step scheduled                                                                                 |
| `reading`            | all pages read, extraction done |                                                                                                   | `review`    | proposals inserted; unread pages `skipped`                                                          |
| `queued` / `reading` | error, or run deadline (10 min) |                                                                                                   | `failed`    | queued pages `skipped`                                                                              |
| `queued` / `reading` | cancel                          |                                                                                                   | `cancelled` |                                                                                                     |
| `review`             | decide                          |                                                                                                   | `review`    | proposal `kept` / `edited` / `skipped`                                                              |
| `review`             | apply                           | person confirms                                                                                   | `applied`   | records written; proposals `applied`                                                                |

## Who may cause each transition

| Role                       | May                                                        |
| -------------------------- | ---------------------------------------------------------- |
| Owner, admin               | everything here                                            |
| Manager, front desk, coach | read the brand section only (`docs/product/club-brand.md`) |
| System                     | advance, fail on deadline                                  |
| Cron                       | none found for set-up runs (gap 1)                         |

## Invariants

1. One run in progress per club. Code (`startSetupRun` checks `queued` / `reading`); no DB unique was seen.
2. A step is worked by one worker at a time. Code: conditional update on status and lease.
3. Nothing found on a website is written to the club until a person applies it. Code (`applySetupProposals`).
4. A run ends within 10 minutes. Code (`runDeadlineMs`), only when something advances it.
5. At most 6 runs per club per day. Code.

## Terminal states

`applied`, `failed`, `cancelled`. `review` has no timeout: it waits for the person.

## Timeouts and background jobs

| What                          | Value       | Where                                                   |
| ----------------------------- | ----------- | ------------------------------------------------------- |
| Lease                         | 90 s        | `setupLimits.leaseMs`                                   |
| Step budget                   | 40 s        | `setupLimits.stepBudgetMs`                              |
| Reader / model                | 20 s / 60 s | `setupLimits`                                           |
| Run deadline                  | 10 min      | `setupLimits.runDeadlineMs`                             |
| Pages per run                 | 8           | `setupLimits.maxPages`                                  |
| Retention of pages and quotes | 180 days    | `setupLimits.retentionDays`, `purgeExpiredSetupRunData` |

## What the user sees

| State                   | Player web                    | Player native            | HQ                                                                                      | Pro  |
| ----------------------- | ----------------------------- | ------------------------ | --------------------------------------------------------------------------------------- | ---- |
| checklist               | none                          | none                     | set-up home with the five steps                                                         | none |
| `queued` / `reading`    | none                          | none                     | "Duna is reading…" with page progress                                                   | none |
| `review`                | none                          | none                     | proposals by category with keep / edit / skip                                           | none |
| `failed`                | none                          | none                     | reason in plain words; hard cases `no-website`, `site-unreachable`, `found-very-little` | none |
| `applied`               | none                          | none                     | fields tagged with where they came from                                                 | none |
| brand draft / published | published brand on club pages | published brand on cards | Brand studio                                                                            | none |

## Interactions with other machines

| Other machine           | Direction        | Where                                            | One transaction? |
| ----------------------- | ---------------- | ------------------------------------------------ | ---------------- |
| Identity provider       | creates          | `provisionWorkOSOrganization`                    | no               |
| Platform agreements     | requires         | terms acceptance in `organization-onboarding.ts` | not traced       |
| Payments onboarding     | read             | checklist step `payments`                        | n/a              |
| Venues, offerings, team | written by apply | `applySetupProposals`                            | not traced       |
| Card background jobs    | sibling          | `services/brand/card-backgrounds.ts`             | n/a              |

## If implicit: the explicit machine it should be

The checklist: store nothing, but name the states `not-started → in-progress → ready-to-sell`, defined once from the five booleans, so HQ, Ask Duna and readiness checks agree. The brand kit: `draft → published`, with the previous published kit kept; where the draft is stored was not found by search (no `theme_draft`-style column in `packages/db/src/schema.ts`), so this part is "not found".

## Gaps and risks noticed

1. **No cron advances set-up runs.** `processPendingSetupRuns` and `purgeExpiredSetupRunData` are exported but nothing in `apps/*/app/api` or any `vercel.json` calls them. A run whose background step died moves again only when someone polls `getSetupRun`; if the person closed the tab it stays `queued` or `reading` for ever, and it blocks a new run ("Duna is already reading for this club") until cancelled. The 180-day purge also never runs. Severity: stuck user; data kept past its stated retention. Confirmed (no caller found).
2. **The run deadline is only checked when the run is advanced**, so gap 1 also defeats the 10-minute limit. Severity: stuck user. Confirmed in code.
3. **`review` never expires.** Proposals extracted months ago can still be applied over newer hand-entered data; whether apply checks for a newer value was not traced. Severity: wrong result. Possible, not confirmed.
4. **The checklist has no stored state**, so "set-up complete" can flip back to incomplete (a venue archived, payouts restricted) with no event and no notice. Severity: confusing. Confirmed in code.
5. **Brand draft / published storage was not found.** The doc describes both; the column or table holding the draft was not located. Not found.
6. **Workspace creation spans the identity provider and the database** without a recorded intermediate state; a failure after the provider call leaves an organisation at the provider with no Duna row (not traced beyond the function's first lines). Severity: stuck user. Possible, not confirmed.
