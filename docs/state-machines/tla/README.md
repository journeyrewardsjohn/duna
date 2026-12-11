# TLA+ specifications

Eleven modules for the machines where concurrency, money or cross-machine interaction make errors likely. Each module models the code **as built**, step by step, and carries boolean constants (`Fix…`) for the smallest change that removes a failure. A configuration in `cfg/` picks the constants and the properties to check; `checks.tsv` lists every configuration with the result it must give; `check.sh` reruns them all and rewrites [`RESULTS.md`](RESULTS.md).

## Running

```
make tools                       # once: downloads the official tla2tools.jar (TLA+ release v1.8.0) into ~/.cache/duna-tla
JAVA=/path/to/java make check    # all 87 checks, about two minutes; rewrites RESULTS.md
make check MODULE=Premium        # one module
```

A Java runtime (11 or newer) is needed; nothing is installed system-wide and the jar is not committed. The last run (11 December 2026, the partner board) used OpenJDK 21 and the jar from release tag v1.8.0: 87 of 87 as expected.

Since PR #467 the as-built configurations of every fixed finding (F1, F2, F3, F4, F6, F9, F10, F12, F18, F19, F20, F24, F26, F27) carry the constants the code now has, and pass. CheckoutHosted gained `FixRetakeHold` (a lapsed court hold is taken again when the court is free, rather than always refunding); CheckIn gained `FixRepairOnRetry` and `RetryRepairsLedger` (F24 is fixed by repairing on the retry, not by one transaction); the Premium web half models one row per processor subscription. How to read a result: an **as-built** row that says `violates:<Property>` is a finding still open (the trace is in the TLC log, the plain-words scenario is in `../FINDINGS.md`). A **fixed** row must say `pass`. Two rows are controls: `premium-noguard-apple` shows the Apple signed-date guard is what makes that half correct, and `streams-asbuilt-recovers` is the witness that a lost camera can become live again.

## How the environment is modelled

- **Webhooks late, duplicated, out of order:** the outside system's truth (a payment, a subscription, a provider event) is kept in the state and the handler may fire at any later moment, in any order. Where the code de-duplicates by event id, a repeat is a no-op and is not modelled; where it does not (the video provider webhook), repeats are allowed.
- **Crash between two steps:** every handler that commits more than once is split into one action per commit. A crash is the next action never happening; where the code cannot resume, there is an explicit `Crash` action or the resuming action is left out of the fairness condition.
- **People** (buyers, staff, the other team) are never forced to act. **System actors** (webhook projection, the sweep, crons, timers) are weakly fair, but only where such an actor exists in the code.

## The models

| Module           | What it covers                                                                                                                                                                                                                                                                                                      | Actors                                                           | Bounds                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `CheckoutBundle` | A purchase held for a required membership: two orders, card authorisation captured later or credits debited first, settle, release, the cleanup sweep, a manual membership refund                                                                                                                                   | buyer, payment webhook / direct read, sweep, staff               | one bundle, one credit; a staff refund only after the hold resolves                                                 |
| `CheckoutHosted` | One order on the hosted page: decline, success, page expiry, the three webhooks in any order, a court hold that lapses, automatic refund                                                                                                                                                                            | buyer, three webhooks, clock                                     | one order, one decline, one success                                                                                 |
| `Premium`        | Entitlement from Apple and the web: purchase, renew, fail, expire, refund; notices reordered, repeated or lost; sandbox and production; the purchase block in each direction                                                                                                                                        | person, Apple, web processor, a re-read job (only when fixed)    | 3 Apple changes, 3 web changes; all 8 environment combinations at 2 and 1                                           |
| `Scoring`        | The scorekeeper turn, two devices with offline queues, stale replacement, staff removal, the club's score override                                                                                                                                                                                                  | two scorers, staff, clock                                        | 2 devices, 3 points, 1 override                                                                                     |
| `Bracket`        | Reported / standing results, advancement, a correction with replay or let-it-stand racing the start of the final                                                                                                                                                                                                    | scorers, the other team, desk, timer (only when fixed)           | two semi-finals and a final, one correction                                                                         |
| `Session`        | Capacity, pre-check and claim, payment lapse, waitlist offers by two concurrent runs, the minimum-players decision and refunds                                                                                                                                                                                      | three people, two offer runs, decision cron                      | 3 people; capacity 2 / minimum 2 and capacity 1 / minimum 1                                                         |
| `Event`          | Draft → Published → Closed → Seeded → Live → Finished → Confirmed, unpublish, reopen, a scoring claim racing finish, prize awards across result versions                                                                                                                                                            | owner, entrants, scorer, desk                                    | 2 teams, 1 match, 2 result versions                                                                                 |
| `Streams`        | A camera stream and its video: heartbeat, lost, revive, dead, reports and hide, removal, provider webhooks, Premium lapse, the three public read paths                                                                                                                                                              | adder, viewers, club, provider, readers, a job (only when fixed) | 1 camera, 3 viewers, 2 provider events repeated freely                                                              |
| `CheckIn`        | Window, payment blocker, desk override, self check-in with a client time, two desks at once, a crash between the two commits, cancellation racing check-in                                                                                                                                                          | two desk staff, the member, clock                                | 1 person, 1 session, 3 time points                                                                                  |
| `Arrival`        | Two switch changes at once; an ETA report racing "stop sharing"                                                                                                                                                                                                                                                     | two writers, one reporter                                        | 3 switches, 1 report                                                                                                |
| `PartnerBoard`   | Tournament partner posts and the team entries they feed: post with or without a team, ask to team up, the poster or a junior's guardian deciding, joining, invitations, payment, cancelling, the registration deadline, the refunding withdrawal sweep and the post sweep, opening the team page after the deadline | adults, juniors (never acting), guardians, both sweeps           | 3 players (2 adults, 1 junior) in a mixed division; 3 (1 adult, 2 juniors) in a juniors-only division; teams of two |

## Properties

Safety (invariants) and liveness (under the fairness above). "As built" says what TLC found on the unmodified model.

| Module         | Property                                                                                     | Kind     | As built                                                              |
| -------------- | -------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------- |
| CheckoutBundle | `CreditsConserved`: credits are never created, lost or spent twice                           | safety   | holds                                                                 |
| CheckoutBundle | `HoldNeverReleasedOncePaid`, `PaidPurchaseKeepsItsPlace`, `NoCaptureForAnEndedOrder`         | safety   | hold                                                                  |
| CheckoutBundle | `BothOrNeither`: never a paid membership whose purchase was let go                           | safety   | holds as built since PR #467 (was F1)                                 |
| CheckoutBundle | `SettledMeansAlive`: a purchase marked settled is not a cancelled order                      | safety   | holds as built since PR #467 (was F1)                                 |
| CheckoutBundle | `HeldResolves`: every held purchase is eventually completed or released                      | liveness | holds for card since PR #467 (was F1); **violated** for credits (F22) |
| CheckoutBundle | `PaidMembershipDelivers`: a paid membership eventually delivers the purchase or is refunded  | liveness | holds as built since PR #467 (was F1)                                 |
| CheckoutHosted | `NoMoneyOnADeadOrder`: no money held for a failed or cancelled order                         | safety   | holds as built since PR #467 (was F2)                                 |
| CheckoutHosted | `PaidStaysPaid`: a late webhook never ends a paid order                                      | safety   | holds as built since PR #467 (was F12)                                |
| CheckoutHosted | `ChargeResolves`: every charge is applied or returned                                        | liveness | holds as built since PR #467 (was F2; F3)                             |
| Premium        | `EntitledIffASource`, `ProductionStaysInProduction`, `SandboxOffMeansOff`                    | safety   | hold in all 8 environment combinations                                |
| Premium        | `AppleConverges`: all notices delivered, in any order ⇒ the row is Apple's truth             | safety   | holds (and fails without the guard)                                   |
| Premium        | `NoAccessAfterDeliveredRefund`                                                               | safety   | holds                                                                 |
| Premium        | `WebConverges`: the same for web events                                                      | safety   | **violated** (F8)                                                     |
| Premium        | `NeverBilledTwice`                                                                           | safety   | holds as built since PR #467 (was F9)                                 |
| Premium        | `PayingAppleGetsPremium`: a paying subscriber eventually has Premium                         | liveness | holds as built since PR #467 (was F10)                                |
| Scoring        | `OnlyHolderAppends`: only the holder's points land                                           | safety   | **violated** (F13)                                                    |
| Scoring        | `RemovedStaysOut`: a removed scorekeeper returns only by claiming                            | safety   | holds as built since PR #467 (was F6)                                 |
| Scoring        | `ServerNeverAhead`: no point is counted twice                                                | safety   | **violated** (F7)                                                     |
| Scoring        | `NothingPutAside`: no recorded point is thrown away                                          | safety   | **violated**, also with every fix on (F5)                             |
| Scoring        | `QuietMeansRight`: everything sent ⇒ the server has the true score                           | safety   | holds once fixed                                                      |
| Bracket        | `ChampionPlayed`                                                                             | safety   | holds                                                                 |
| Bracket        | `FinalHasTheWinners`: a final in play has the winners on record unless a person let it stand | safety   | **violated** (F14)                                                    |
| Bracket        | `BothDecidedSeatsTheFinal`                                                                   | liveness | **violated** (F11)                                                    |
| Bracket        | `ReportedResolves`: a reported score is eventually confirmed or corrected                    | liveness | holds as built since PR #467 (was F4)                                 |
| Session        | `CapacityHolds`: capacity is never exceeded                                                  | safety   | holds                                                                 |
| Session        | `CancelledRefundsEveryone`                                                                   | liveness | holds                                                                 |
| Session        | `OffersFit`: places taken plus places offered fit the capacity                               | safety   | **violated** (F15)                                                    |
| Session        | `NeverCancelledWithTheMinimum`                                                               | safety   | **violated** (F16)                                                    |
| Event          | `DraftHasNoEntries`, `LiveHasEveryone`, `OneAwardPerTeamAndVersion`                          | safety   | hold                                                                  |
| Event          | `FinishedIsQuiet`, `ConfirmedIsDecided`                                                      | safety   | **violated** (F17)                                                    |
| Event          | `OwedMeansConfirmed`, `NeverPaidOnOpenResults`                                               | safety   | holds as built since PR #467 (was F18)                                |
| Streams        | `HiddenNotListed`                                                                            | safety   | holds                                                                 |
| Streams        | `LostResolves`: a lost camera returns, ends or dies                                          | liveness | holds                                                                 |
| Streams        | `RemovedShowsNowhere`                                                                        | safety   | holds as built since PR #467 (was F19)                                |
| Streams        | `LapsedFanNotPublic`                                                                         | safety   | holds as built since PR #467 (was F20)                                |
| Streams        | `DeletedStaysDeleted`                                                                        | safety   | **violated** (F21)                                                    |
| Streams        | `DeadIsEnded`                                                                                | liveness | **violated** (F23)                                                    |
| CheckIn        | `OwingNeedsOverride`, `AttendedMeansCheckedIn`                                               | safety   | hold                                                                  |
| CheckIn        | `LedgerMatchesAttendance`                                                                    | safety   | holds as built since PR #467 (was F24)                                |
| CheckIn        | `CancelledStaysCancelled`                                                                    | safety   | **violated** (F25)                                                    |
| CheckIn        | `SelfOnlyInTheWindow`                                                                        | safety   | holds as built since PR #467 (was F26)                                |
| Arrival        | `EveryChangeSticks`                                                                          | safety   | holds as built since PR #467 (was F27)                                |
| Arrival        | `OffMeansDeleted`                                                                            | safety   | **violated** (F28)                                                    |
| PartnerBoard   | `JuniorsNeverAct` (assumption), `AgeRulesHold`, `JuniorWithAdultNeedsGuardian`               | safety   | hold                                                                  |
| PartnerBoard   | `ReadyMeansComplete`, `RosterFrozenAfterClose`, `DeclinedIsFinal`                            | safety   | hold                                                                  |
| PartnerBoard   | `OneTeamPerPlayer`: a player is on one team in a division, as captain or teammate            | safety   | holds since this change (was F29)                                     |
| PartnerBoard   | `FilledMeansPartnered`: a post shown as "found a partner" has one                            | safety   | holds since this change (was F30)                                     |
| PartnerBoard   | `RefundsExact`: a team that ends without playing is refunded; one that plays is not          | safety   | holds since this change (was F31)                                     |
| PartnerBoard   | `DeadlineSettles`: after the deadline every entry, post and request is settled by the sweeps | liveness | holds                                                                 |

## Where a model was tightened

A first run sometimes found a trace the code does not permit, or one that is real but not the one worth reporting. These are the changes made, so nobody mistakes a bound for a proof.

- **CheckoutBundle:** the buyer can pay the membership sheet only after confirming the first sheet (`auth`), because the client shows the sheets in that order (`apps/player/src/features/clubs/page/use-club-page.ts` `pay`). A staff refund of the membership is allowed only after the hold resolves: nothing in code links the two orders, so a refund in between leaves the hold open for ever; that is reported in the inventory (held-purchases gap 6), not as a TLC finding.
- **Premium:** a purchase is stored at once on the side that sold it, because both clients verify straight after buying. Without that, TLC reports double billing through the few seconds before the first store; the trace kept is the one through a failed web card. The Apple re-read is forced only when `FixReconcile` is on, which is exactly the missing job.
- **Scoring:** "one scorekeeper" is true by construction (the claim is one transaction under the match lock plus a unique index), so the model checks the stronger statements about whose points land. `NothingPutAside` stays violated with every fix on: keeping an offline scorer's points after three silent minutes needs a product decision, not a guard.
- **Event:** results can be confirmed only once the match has been started (the "leave undecided" path is not explored).
- **Session:** the offers check uses capacity 1 because three people cannot produce two waiting entries behind a capacity of 2.

## Bounds too small to mean much

- One bundle, one order, one camera, one person at check-in: nothing here says anything about two purchases, two cameras or two people interfering with each other.
- `Premium` explores three changes per source; a longer history (two renewals and a refund of an earlier period) is not reached.
- `Bracket` has one downstream match. A replay that creates a new conflict one round later (`planCorrection` loops for this) is not explored.
- `Scoring` has no sets, no undo and no final point; the hand-over to result confirmation is modelled only in `Bracket`.
- `Event` has one division and one match; seeding, draws and schedules are single steps.
- Time is a flag or a three-value clock everywhere; no real durations are checked.

## SplitSettlement and OpenMatchCourt (5 December 2026)

- `SplitSettlement.tla`: a shared booking under the owner guarantee. Shares are units; the processor and Duna's record are separate variables, so a crash and a late, early or repeated webhook are ordinary interleavings. Safety: within the cap, at most one automatic charge, never before the deadline, refunds only for late payers, a waiver takes nothing, a booking without terms is never charged. Liveness: the deadline settles, a taken charge is recorded, the owner's net charge ends equal to the unpaid shares. Two controls switch off the idempotency key and the cap and must fail. Bounds: three shares (two for liveness).
- `OpenMatchCourt.tla`: doubles (four players), one court, time as five zones before the start, another booking that may take the court while it is free, and the job running at least once per zone. Safety: the match has the court exactly while held or locked, one player never holds, a partial match holds only while time remains, cancelled exactly when refunded, locked or refunded by the start, a lock is final, a private booking is never freed. Liveness: every match is decided. One control lets a lock lapse and must fail.
