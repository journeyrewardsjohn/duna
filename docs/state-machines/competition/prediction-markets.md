# Prediction markets (credits only)

**Kind today:** mixed (a stored status with one value, `locked`, that is mostly derived from a timestamp). **Area:** competition. **Modelled in TLA+:** see README

Brief by request: this file covers the market lifecycle only, not the order book or the credit ledger.

## Where it lives

| Thing    | Data (`packages/db/src/schema.ts`, from line 6704)                                                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Market   | `prediction_markets.status` (open, locked, settled, void), `opens_at`, `locks_at`, `settled_at`, `resolved_side` (yes, no), `subject_type` (match, pro-match, …), `subject_id`, rule version |
| Position | `prediction_positions.status` (open, won, lost, void), `payout_micros`                                                                                                                       |
| Order    | `prediction_orders` (`intent` buy / sell, `side` yes / no; status open, partially-filled, filled, void)                                                                                      |
| Credits  | `prediction_credit_accounts`, an append-only hash-chained ledger (DB triggers in migrations 0052 / 0053)                                                                                     |

Code: `packages/api/src/prediction-market.ts`: `ensurePredictionMarket`, `marketStatusForTime`, `nextPredictionMarketLocksAt`, `matchPicksAllowed`, `isDeterminedMatchStatus`, `placePredictionOrder`, `placePredictionSellOrder`, `settlePredictionMarket`, `settleResolvedPredictionMarkets`, `settleDeterminedMatchPredictionMarket`, `resettleMatchPredictionMarket`, `setPredictionMarketTradingStatus`, `updatePredictionMarketRules`, `recordManualProMatchResult`. Pure rules: `packages/core/src/prediction-market.ts`. Schedules: `apps/web/app/api/inngest/client.ts` (`settle-resolved-prediction-markets`, `*/2 * * * *`; `grant-monthly-prediction-credits`, `17 4 * * *`).

## States

| State   | Meaning                    | Data                                                                                                                    |
| ------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| open    | taking positions           | `status = open` and (`locks_at` null or in the future)                                                                  |
| locked  | no new positions           | `status = open` with `locks_at ≤ now` (derived by `marketStatusForTime`), **or** `status = locked` (an admin paused it) |
| settled | paid out                   | `status = settled`, `resolved_side`, `settled_at`                                                                       |
| void    | set aside; stakes returned | `status = void`, `resolved_side` null                                                                                   |

## Events

| Event                                       | Source                                                                        |
| ------------------------------------------- | ----------------------------------------------------------------------------- |
| first view / first order creates the market | any viewer (`ensurePredictionMarket`)                                         |
| place an order                              | signed-in adult with credits                                                  |
| lock time passes                            | clock                                                                         |
| pause / reopen trading; change rules        | super admin                                                                   |
| the match is decided                        | scheduled job (every 2 min); a match read in `router.ts` (~6338); super admin |
| a result is corrected or set aside          | `services/live/corrections.ts` `applyCorrection`                              |

## Transitions

| From                    | Event                        | Guard                                                                                 | To                   | Side effects                                                                 |
| ----------------------- | ---------------------------- | ------------------------------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------- |
| none                    | ensure                       | picks allowed: not a junior division, competitive event kind (`matchPicksAllowed`)    | open                 | `locks_at` from the definition (kept if rules version > 1 or already passed) |
| open                    | order                        | `marketStatusForTime = open`; per-market advisory lock                                | open                 | credits reserved; matching                                                   |
| open                    | `locks_at` passes            | —                                                                                     | locked (derived)     | nothing written                                                              |
| open ↔ locked           | admin sets trading status    | not settled / void                                                                    | locked / open        | `locks_at` rewritten; audit                                                  |
| open / locked           | match determined             | match status ∈ verified, complete, forfeit with a winner (or an imported winner side) | settled              | positions won / lost; payouts; open orders voided and reserves released      |
| settled                 | settle again, same side      | —                                                                                     | settled              | no-op                                                                        |
| settled                 | corrected to the other side  | from `applyCorrection`                                                                | settled (other side) | each position paid the difference; earlier payout taken back                 |
| settled / open / locked | match set aside for a replay | from `applyCorrection` (outcome void)                                                 | void                 | positions void; what was paid is taken back                                  |
| void                    | void again                   | —                                                                                     | void                 | no-op                                                                        |

## Who may cause each transition

| Role           | May                                                     |
| -------------- | ------------------------------------------------------- |
| Player (adult) | place and sell positions with credits                   |
| Junior         | nothing: no market exists for a junior division         |
| Club staff     | indirectly, by recording or correcting a result         |
| Super admin    | pause / reopen, rules, manual settle, manual pro result |
| Scheduled job  | settle determined markets (up to 1,000 per run)         |

## Invariants

1. Status and side values: DB checks.
2. The credit ledger is append-only and hash-chained: DB triggers.
3. One matching domain per market: `pg_advisory_xact_lock(hashtext(market.id))` in order placement, settlement and resettlement.
4. Settled or void markets never reopen: code (`setPredictionMarketTradingStatus`).
5. Resettling to the value already stored is a no-op: code.
6. Credits only, no money: by construction (no order or payment tables are touched).

## Terminal states

settled and void (each can still move to the other, or to the other side, through a correction).

## Timeouts and background jobs

- Settle job every 2 minutes; monthly credit grant daily at 04:17 (both Inngest crons in `apps/web/app/api/inngest/client.ts`).
- Locking is by `locks_at`, read at order time; nothing writes `locked` on time.

## What the user sees

| State   | Player web                 | Player native          | HQ   | Pro  |
| ------- | -------------------------- | ---------------------- | ---- | ---- |
| open    | picks on the match / event | `features/predictions` | none | none |
| locked  | closed for picks           | same                   | none | none |
| settled | won / lost and the payout  | same                   | none | none |
| void    | returned                   | same                   | none | none |

Admin: super admin overview (`loadAdminPredictionOverview`). Screens were not traced beyond their folders.

## Interactions with other machines

- Matches: reads `matches.status` and `winner_team_id`; never writes a match.
- Corrections: `applyCorrection` calls `resettleMatchPredictionMarket` after its own commit, in a try / catch (a failure is only reported).
- Event lifecycle: none.

## If implicit: the explicit machine it should be

Either stop storing `locked` (derive it always) or have the settle job write it when `locks_at` passes, so `status` alone answers "can I pick?". Today `locked` is set by `setPredictionMarketTradingStatus` and derived by `marketStatusForTime`; readers that filter on the stored status (`settleResolvedPredictionMarkets` uses `IN ('open','locked')`, discovery lists) see a time-locked market as `open`.

## Gaps and risks noticed

1. **A market on a match that is cancelled without a correction is never closed.** Only determined matches are settled and only `applyCorrection` voids. A casual match removed by its creator (`removeSelfReportedMatch` → cancelled), or a pending / disputed result that is never resolved, leaves positions `open` and credits reserved for ever. Stuck credits. Possible, not confirmed (whether such matches can have a market depends on `loadPublicMatchPredictionDefinition`, not traced).
2. **A reported score that nobody confirms never settles** (`pending-verification` is not determined; see the missing auto-confirm in `result-confirmation-and-corrections.md`). Stuck credits. Confirmed in code.
3. **A disputed flag after settlement does not unsettle.** `flagMatchHistoryInaccurate` moves the match to `disputed`; the market stays settled on the flagged result unless staff run a correction. Wrong result. Confirmed in code.
4. **Resettlement failure is silent.** After a correction the market can stay settled on the old winner with `predictions_resettled` 0 and nothing retrying. Wrong credits. Confirmed in code.
5. **Stored `open` with a passed `locks_at`** reads as locked in one function and open in SQL filters. Surfaces may disagree. Confirmed in code.
6. **Whether open (resting) orders are voided when a never-settled market is voided by a replay** was not verified: `settlePredictionMarket` voids orders, the resettle path was read only for positions. Not confirmed.
