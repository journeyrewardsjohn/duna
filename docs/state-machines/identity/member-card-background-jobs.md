# Member card background jobs (card art generation and wallet passes)

**Kind today:** explicit for card art (`organization_card_backgrounds.status`); there is **no job** for the member card or wallet pass themselves. **Area:** identity. **Modelled in TLA+:** see README

What the brief expected in `member-card-service.ts` is not there: `packages/api/src/member-card-service.ts` (`loadPlayerMemberCard`, `loadMemberWalletPassRecord`, `verifyMemberWalletDownloadToken`) builds the card and the wallet file on request, with no queue. `packages/core/src/wallet-pass.ts` builds pass definitions (pure). Wallet passes are never pushed an update: the file is generated when downloaded and carries the static pass code. The background job that exists is the club's animated card background.

## Where it lives

| Thing            | Where                                                                                                                                                                                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status           | `organization_card_backgrounds.status`: `queued`, `making`, `ready`, `failed`, `discarded`; `published_at`, `retired_at`, `started_at`, `provider_ref`; CHECK: published only when `ready`. `packages/db/src/schema/brand.ts`                                                                                    |
| Job              | `packages/api/src/services/brand/card-backgrounds.ts` `requestCardBackground`, `advanceCardBackgrounds`, `check`, `finish`, `fail`, `publishCardBackground`, `discardCardBackground`, `restoreCardBackground`, `cardBackgroundAllowance`, `loadPublishedCardBackgrounds`                                         |
| Provider adapter | `packages/api/src/services/brand/video-provider.ts` (`generateLoopingBackground`, `status`, `fetchResult`), `higgsfield-provider.ts`; low-level client `packages/api/src/higgsfield.ts` (`createHiggsfieldImage`, `createHiggsfieldVideo`, `getHiggsfieldJob`, `isHiggsfieldTerminal`, `isHiggsfieldConfigured`) |
| Limits           | `packages/api/src/services/brand/limits.ts` `brandLimits` (`monthlyGenerations` 10, `generationTimeoutMs` 20 min)                                                                                                                                                                                                |
| Cron             | `apps/hq/app/api/cron/card-backgrounds/route.ts`, listed in `apps/hq/vercel.json` (once a minute per `docs/product/club-brand.md`)                                                                                                                                                                               |
| Reader           | `player.brand.cardBackgrounds` → `loadPublishedCardBackgrounds`                                                                                                                                                                                                                                                  |

## States

| State       | Meaning                              | Data                                                                          |
| ----------- | ------------------------------------ | ----------------------------------------------------------------------------- |
| `queued`    | Waiting its turn                     | `status = 'queued'`                                                           |
| `making`    | Handed to the video service          | `status = 'making'`, `started_at`, `provider_ref`                             |
| `ready`     | Loop, poster and still are stored    | `status = 'ready'`, measured scrim                                            |
| published   | On members' cards                    | `ready` + `published_at` set, `retired_at` null (one per club; partial index) |
| retired     | Replaced; kept for "go back"         | `retired_at` set                                                              |
| `failed`    | With a reference `CB-…` and a reason | `status = 'failed'`                                                           |
| `discarded` | The person threw the result away     | `status = 'discarded'`                                                        |

## Events

| Event                       | Source                                        |
| --------------------------- | --------------------------------------------- |
| Request a background        | owner / admin                                 |
| Job run                     | cron (every minute), or an open studio asking |
| Provider answers            | system (polled; no webhook)                   |
| Publish / discard / restore | owner / admin (a person confirms)             |

## Transitions

| From      | Event                             | Guard                                                                                      | To                          | Side effects                                              |
| --------- | --------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------- | --------------------------------------------------------- |
| (none)    | request                           | under 10 this month; none `queued` or `making` for the club; words pass the content screen | `queued`                    | inspiration assets registered                             |
| (none)    | request                           | provider refuses at once / content check refuses                                           | `failed`                    | not counted against the allowance                         |
| (none)    | add a finished video              | owner / admin; the club's own upload; passes the file checks; same id is added once        | `ready`                     | files copied; contrast measured; not counted              |
| `queued`  | job run                           | conditional update                                                                         | `making`                    | provider job created; `provider_ref` saved                |
| `making`  | job run                           | this run took the turn (`updated_at` compare-and-set); provider says done                  | `ready`                     | three files copied into Duna's storage; contrast measured |
| `making`  | job run                           | provider says failed                                                                       | `failed`                    | reason                                                    |
| `making`  | job run                           | older than 20 min                                                                          | `failed` (`timed-out`)      |                                                           |
| `making`  | job run                           | no `provider_ref` after 2 min (crash between claim and hand-over)                          | `failed` (`service-failed`) |                                                           |
| `making`  | poll throws                       |                                                                                            | `making`                    | reported; next run asks again                             |
| `ready`   | publish                           | person confirms                                                                            | published                   | the previous one is retired, not deleted                  |
| `ready`   | discard                           |                                                                                            | `discarded`                 | counts against the allowance                              |
| published | restore previous / use Duna's art |                                                                                            | retired                     | one confirmed step                                        |

## Who may cause each transition

Owner or admin for request, publish, discard and restore. Cron and the studio's own polling advance the job. No webhook.

## Invariants

1. One request in progress per club. Code (`requestCardBackground`).
2. Only a `ready` background can be published. DB CHECK.
3. One published background per club. DB partial unique index (on `published_at` not null and `retired_at` null; the index columns were not read in full).
4. Two job runs never finish the same row. Code: compare-and-set on `updated_at` in `check`.
5. A request ends within 20 minutes of starting. Code, when the job runs.
6. A failed request does not use the monthly allowance; a discarded one does. Code.

## Terminal states

`failed`, `discarded`, retired (restorable).

## Timeouts and background jobs

| What            | Value                       | Where                                               |
| --------------- | --------------------------- | --------------------------------------------------- |
| Job cadence     | every minute                | `apps/hq/vercel.json`                               |
| Time to make    | 20 min                      | `brandLimits.generationTimeoutMs`                   |
| Hand-over grace | 2 min                       | `card-backgrounds.ts` `check`                       |
| Allowance       | 10 per calendar month (UTC) | `brandLimits.monthlyGenerations`, `allowanceWindow` |

There are no retries: a failure is final and the person asks again.

## What the user sees

| State                   | Player web                    | Player native                 | HQ (Brand studio)                                                            | Pro  |
| ----------------------- | ----------------------------- | ----------------------------- | ---------------------------------------------------------------------------- | ---- |
| `queued`                | none                          | none                          | "Waiting its turn. This page updates by itself."                             | none |
| `making`                | none                          | none                          | "This usually takes a few minutes. You can leave and come back."             | none |
| `ready`                 | none                          | none                          | the result as a real looping card, with publish / discard                    | none |
| published               | card background in the wallet | card background in the wallet | marked as published                                                          | none |
| `failed`                | none                          | none                          | why, in plain words, and the reference                                       | none |
| provider not configured | Duna's own art                | Duna's own art                | honest "not configured yet" (per `AGENTS.md`; the exact text was not traced) | none |

## Interactions with other machines

| Other machine | Direction | Where                                                 | One transaction? |
| ------------- | --------- | ----------------------------------------------------- | ---------------- |
| Member card   | read      | `loadPlayerMemberCard` shows the published background | n/a              |
| Check-in pass | separate  | the card's QR is `issuePassCode` (`check-in.md`)      | n/a              |
| Moderation    | calls     | content screen on the person's words                  | no               |
| Storage       | writes    | `services/brand/storage.ts`                           | no               |

## If implicit: the explicit machine it should be

Already explicit. "Published" and "retired" are timestamps beside the status; folding them into the status (`ready → published → retired`) would make one column tell the whole story.

## Gaps and risks noticed

1. **A failed poll and a dead provider look the same for 20 minutes.** Poll errors are swallowed and retried each minute until the timeout; the studio says "making" throughout. Severity: confusing. Confirmed in code.
2. **Files can be half stored.** `finish` copies three files, then sets `ready`; a crash between leaves stored objects with the row still `making`, and the 20-minute timeout then marks it `failed` without removing them (cleanup not traced). Severity: wasted storage; the allowance is not charged. Possible, not confirmed.
3. **Without the cron and with the studio closed, nothing moves.** The job depends on the HQ cron; a paused cron leaves `queued` rows that also block new requests (one at a time). The 20-minute timeout is checked only inside the job. Severity: stuck user. Confirmed in code.
4. **Wallet files never update.** A pass saved to Apple Wallet keeps its art and static code until the member downloads it again; replacing a pass (`replacePass`) makes the saved file's code answer `pass-revoked` with no push to the wallet. Severity: confusing at the door. Confirmed in code (no update or push path found); wallet certificates are not configured yet per `docs/product/check-in.md`.
5. **`discarded` counts against the allowance but `failed` does not**, so a provider that returns unusable-but-valid videos consumes the month. Severity: confusing. Confirmed in `docs/product/club-brand.md`.
