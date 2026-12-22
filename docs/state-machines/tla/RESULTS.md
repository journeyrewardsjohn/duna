# TLC results

Written by `check.sh`. Do not edit by hand. "violates" rows are the as-built models: the
violation is the finding named in the last column (see `../FINDINGS.md`). "fixed" rows switch
on the smallest fix and must pass.

| Module | Config | Distinct states | Depth | Time | Result | Versus expectation | Finding | What the config checks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CheckoutBundle | `bundle-card-asbuilt-safe` | 33 | 9 | 1s | pass | as expected | - | As built, card: credits conserved, a hold is never released once the membership is paid, a paid purchase keeps its place |
| CheckoutBundle | `bundle-card-asbuilt-both-or-neither` | 33 | 9 | 0s | pass | as expected | F1 (fixed) | As built, card: buyer ends with both or neither |
| CheckoutBundle | `bundle-card-asbuilt-settled-alive` | 33 | 9 | 1s | pass | as expected | F1 (fixed) | As built, card: a purchase marked settled is alive |
| CheckoutBundle | `bundle-card-asbuilt-held-resolves` | 33 | 9 | 1s | pass | as expected | F1 (fixed) | As built, card: every hold is eventually completed or released |
| CheckoutBundle | `bundle-card-asbuilt-delivers` | 33 | 9 | 0s | pass | as expected | F1 (fixed) | As built, card: a paid membership eventually delivers the purchase |
| CheckoutBundle | `bundle-card-fixed` | 33 | 9 | 1s | pass | as expected | - | Fixed, card: all safety and liveness |
| CheckoutBundle | `bundle-credit-asbuilt-safe` | 19 | 7 | 1s | pass | as expected | - | As built, credits: all safety |
| CheckoutBundle | `bundle-credit-asbuilt-liveness` | 19 | 7 | 0s | violates:HeldResolves | as expected | F22 | As built, credits: every hold resolves (crash between refund and key) |
| CheckoutBundle | `bundle-credit-fixed` | 19 | 7 | 1s | pass | as expected | - | Fixed, credits: all safety and liveness |
| CheckoutHosted | `hosted-asbuilt-type` | 15 | 5 | 0s | pass | as expected | - | As built: types |
| CheckoutHosted | `hosted-asbuilt-dead-order` | 15 | 5 | 1s | pass | as expected | F2 (fixed) | As built: no money held for a failed or cancelled order (decline, then a second card) |
| CheckoutHosted | `hosted-asbuilt-paid-stays` | 15 | 5 | 0s | pass | as expected | F12 (fixed) | As built: a late failed / expired webhook never ends a paid order |
| CheckoutHosted | `hosted-asbuilt-liveness` | 15 | 5 | 0s | pass | as expected | F2 (fixed) | As built: every charge is applied or returned |
| CheckoutHosted | `hosted-hold-asbuilt-liveness` | 30 | 6 | 1s | pass | as expected | F3 (fixed) | Court hold as built: a payment after the hold lapsed is applied (hold re-taken) or refunded |
| CheckoutHosted | `hosted-fixed` | 30 | 6 | 1s | pass | as expected | - | Fixed: all safety and liveness, with a court hold |
| Premium | `premium-asbuilt-safe` | 3983 | 13 | 0s | pass | as expected | - | As built: entitlement iff a stored source; environment rules; Apple row converges under reordered and duplicated notices; no access after a delivered refund |
| Premium | `premium-noguard-apple` | 123 | 5 | 1s | violates:AppleConverges | as expected | - | Control: without the signed-date guard the Apple row does not converge (shows the guard is doing the work) |
| Premium | `premium-asbuilt-web-order` | 116 | 5 | 0s | violates:WebConverges | as expected | F8 | As built: the web row converges under reordered events |
| Premium | `premium-asbuilt-billed-twice` | 3983 | 13 | 1s | pass | as expected | F9 | As built (F9 fixed: each side refuses while the other can still bill; a new web subscription is its own row): never billed by Apple and the web at once |
| Premium | `premium-asbuilt-lost-renewal` | 3983 | 13 | 1s | pass | as expected | F10 | As built (F10 fixed: an hourly job re-reads from Apple every subscription not known ended whose end has passed or is within a day): a paying Apple subscriber eventually has Premium (a notice can be lost) |
| Premium | `premium-fixed` | 2695 | 13 | 1s | pass | as expected | - | Fixed: all safety and liveness |
| Premium | `premium-env-production-on-production-sandbox-TRUE` | 51 | 7 | 0s | pass | as expected | - | Environment rules: production purchase, production deployment, sandbox allowed TRUE |
| Premium | `premium-env-production-on-production-sandbox-FALSE` | 51 | 7 | 1s | pass | as expected | - | Environment rules: production purchase, production deployment, sandbox allowed FALSE |
| Premium | `premium-env-production-on-preview-sandbox-TRUE` | 51 | 7 | 0s | pass | as expected | - | Environment rules: production purchase, preview deployment, sandbox allowed TRUE |
| Premium | `premium-env-production-on-preview-sandbox-FALSE` | 51 | 7 | 1s | pass | as expected | - | Environment rules: production purchase, preview deployment, sandbox allowed FALSE |
| Premium | `premium-env-sandbox-on-production-sandbox-TRUE` | 51 | 7 | 0s | pass | as expected | - | Environment rules: sandbox purchase, production deployment, sandbox allowed TRUE |
| Premium | `premium-env-sandbox-on-production-sandbox-FALSE` | 51 | 7 | 1s | pass | as expected | - | Environment rules: sandbox purchase, production deployment, sandbox allowed FALSE |
| Premium | `premium-env-sandbox-on-preview-sandbox-TRUE` | 51 | 7 | 0s | pass | as expected | - | Environment rules: sandbox purchase, preview deployment, sandbox allowed TRUE |
| Premium | `premium-env-sandbox-on-preview-sandbox-FALSE` | 51 | 7 | 1s | pass | as expected | - | Environment rules: sandbox purchase, preview deployment, sandbox allowed FALSE |
| Premium | `premium-asbuilt-billed-twice-pastdue` | 71 | 9 | 0s | pass | as expected | F9 | As built (F9 fixed), one Apple change only: the web card fails; the app no longer sells Premium while the web retry can still succeed |
| Scoring | `scoring-asbuilt-safe` | 151352 | 33 | 2s | pass | as expected | - | As built: types (one holder by construction of the single claim transaction) |
| Scoring | `scoring-asbuilt-holder` | 218 | 6 | 1s | violates:OnlyHolderAppends | as expected | F13 | As built (F6 fixed): only the holder's points land (gate and insert are separate) |
| Scoring | `scoring-asbuilt-removed` | 151352 | 33 | 2s | pass | as expected | F6 | As built (F6 fixed: a send never claims): a removed scorekeeper stays out until they claim again |
| Scoring | `scoring-asbuilt-double-count` | 214 | 7 | 0s | violates:ServerNeverAhead | as expected | F7 | Override as built (other two fixes on): a point is never counted twice |
| Scoring | `scoring-asbuilt-put-aside` | 86 | 5 | 1s | violates:NothingPutAside | as expected | F5 | As built: no recorded point is thrown away (stale takeover while offline) |
| Scoring | `scoring-fixed` | 57994 | 24 | 1s | pass | as expected | - | Fixed: holder-only appends, removal sticks, no double count, quiet means right |
| Scoring | `scoring-fixed-put-aside` | 49 | 5 | 1s | violates:NothingPutAside | as expected | F5 | Fixed flags do NOT stop points being put aside: this needs a product decision |
| Bracket | `bracket-asbuilt-safe` | 389 | 9 | 1s | pass | as expected | - | As built: a decided final was won by a team that played it |
| Bracket | `bracket-asbuilt-winners` | 213 | 7 | 0s | violates:FinalHasTheWinners | as expected | F14 | As built: a final in play has the winners on record unless a person let it stand |
| Bracket | `bracket-asbuilt-seating` | 389 | 9 | 1s | violates:BothDecidedSeatsTheFinal | as expected | F11 | As built: both semi-finals decided leads to a seated final |
| Bracket | `bracket-asbuilt-reported` | 389 | 9 | 1s | pass | as expected | F4 | As built (F4 fixed: the event-operations cron accepts an undisputed reported score after 30 minutes): a player-reported score is eventually resolved without a person |
| Bracket | `bracket-fixed` | 273 | 9 | 1s | pass | as expected | - | Fixed: all safety and liveness |
| Session | `session-asbuilt-safe` | 53533 | 23 | 3s | pass | as expected | - | As built: capacity never exceeded; a cancelled session refunds everyone |
| Session | `session-asbuilt-offers` | 1605 | 10 | 1s | violates:OffersFit | as expected | F15 | As built: places taken plus places offered fit the capacity (two offer runs at once) |
| Session | `session-asbuilt-minimum` | 681 | 10 | 1s | violates:NeverCancelledWithTheMinimum | as expected | F16 | As built: never cancelled for low numbers when the minimum was met at the decision |
| Session | `session-fixed` | 51825 | 23 | 3s | pass | as expected | - | Fixed: all safety and liveness |
| Session | `session-fixed-one-place` | 112431 | 28 | 5s | pass | as expected | - | Fixed, one place and three people: all safety and liveness |
| Event | `event-asbuilt-safe` | 84 | 19 | 1s | pass | as expected | - | As built: a draft has no entries; play needs the full field; one award per team and version |
| Event | `event-asbuilt-finished-quiet` | 46 | 16 | 1s | violates:FinishedIsQuiet | as expected | F17 | As built: a finished event has no scorekeeper and no match in play (claim races finish) |
| Event | `event-asbuilt-confirmed-decided` | 75 | 18 | 1s | violates:ConfirmedIsDecided | as expected | F17 | As built: results are never confirmed with a match in play |
| Event | `event-asbuilt-owed` | 84 | 19 | 0s | pass | as expected | F18 | As built (F18 fixed: reopen puts the standing awards on hold): only current, confirmed results are owed a prize |
| Event | `event-asbuilt-paid` | 84 | 19 | 1s | pass | as expected | F18 | As built (F18 fixed: an award on hold cannot be marked paid): a prize is never marked paid on reopened results |
| Event | `event-fixed` | 78 | 19 | 1s | pass | as expected | - | Fixed: all safety |
| Streams | `streams-asbuilt-safe` | 7778 | 18 | 1s | pass | as expected | - | As built: a hidden stream is not listed; a lost camera is never stuck as lost |
| Streams | `streams-asbuilt-recovers` | 29 | 5 | 1s | violates:LostNeverRecovers | as expected | - | Control: a lost camera CAN become live again (the violation is the witness) |
| Streams | `streams-asbuilt-removed` | 7778 | 18 | 0s | pass | as expected | F19 | As built (F19 fixed: a share link no longer plays a removed camera): a removed camera is shown nowhere |
| Streams | `streams-asbuilt-lapsed-fan` | 7778 | 18 | 1s | pass | as expected | F20 | As built (F20 fixed: the stream list re-checks the fan's Premium when read): a fan's camera is public only while Premium is active |
| Streams | `streams-asbuilt-deleted` | 146 | 6 | 1s | violates:DeletedStaysDeleted | as expected | F21 | As built: a deleted video stays deleted (late provider webhook) |
| Streams | `streams-asbuilt-dead` | 7778 | 18 | 1s | violates:DeadIsEnded | as expected | F23 | As built: a dead camera's row is eventually ended (no job) |
| Streams | `streams-fixed` | 5186 | 18 | 1s | pass | as expected | - | Fixed, fan adder: all safety and liveness |
| Streams | `streams-fixed-player` | 5186 | 18 | 1s | pass | as expected | - | Fixed, player adder: all safety and liveness |
| CheckIn | `checkin-asbuilt-safe` | 1016 | 12 | 1s | pass | as expected | - | As built: nobody owing money is checked in without a desk override; attended means checked in |
| CheckIn | `checkin-asbuilt-ledger` | 1016 | 12 | 1s | pass | as expected | F24 | As built (F24 fixed by repair: the "already checked in" path writes a missing ledger row): after a crash between the two commits the next attempt for that person completes the list (one commit for both, LedgerMatchesAttendance, is checked only in checkin-fixed) |
| CheckIn | `checkin-asbuilt-cancelled` | 67 | 4 | 0s | violates:CancelledStaysCancelled | as expected | F25 | As built: a cancelled booking is never checked in |
| CheckIn | `checkin-asbuilt-self-window` | 1016 | 12 | 1s | pass | as expected | F26 | As built (F26 fixed: self check-in uses the server's time): self check-in only inside the window |
| CheckIn | `checkin-fixed` | 228 | 9 | 1s | pass | as expected | - | Fixed: all safety |
| Arrival | `arrival-asbuilt-switches` | 93 | 9 | 0s | pass | as expected | F27 | As built (F27 fixed: a change writes only its own switch): two switch changes at once both stick |
| Arrival | `arrival-asbuilt-eta` | 92 | 9 | 1s | violates:OffMeansDeleted | as expected | F28 | ETA as built: sharing off leaves nothing shared |
| Arrival | `arrival-fixed` | 93 | 9 | 0s | pass | as expected | - | Fixed: all safety |
| SplitSettlement | `split-asbuilt-safe` | 1892 | 14 | 1s | pass | as expected | - | As built: never above the cap, at most one automatic charge, never before the deadline, refunds only for late payers, a waiver takes nothing |
| SplitSettlement | `split-asbuilt-liveness` | 472 | 12 | 1s | pass | as expected | - | As built: the deadline always settles, a charge the processor took is always recorded (crash, late or repeated webhook), the owner's net charge ends equal to the unpaid shares |
| SplitSettlement | `split-legacy-never-charged` | 48 | 7 | 0s | pass | as expected | - | A split booking made before the rule (no terms) is never settled or charged |
| SplitSettlement | `split-control-no-key` | 124 | 6 | 1s | violates:AtMostOneCharge | as expected | - | Control: without the idempotency key a retry charges twice |
| SplitSettlement | `split-control-no-cap` | 93 | 6 | 0s | violates:WithinCap | as expected | - | Control: without the cap an inflated share is charged |
| OpenMatchCourt | `openmatch-asbuilt-safe` | 245 | 15 | 1s | pass | as expected | - | As built (doubles): a court only while held or locked, one player never holds, held only while time remains, cancelled exactly when refunded, locked or refunded by the start, a lock is final, every match is decided |
| OpenMatchCourt | `openmatch-private-never-freed` | 36 | 12 | 1s | pass | as expected | - | A private booking opened to the public keeps its court and is never cancelled |
| OpenMatchCourt | `openmatch-control-lock-not-final` | 92 | 8 | 0s | violates:LockedStays | as expected | - | Control: without the final lock a full match that loses a player releases its court |
| PartnerBoard | `partner-mixed-before-safe` | 281490 | 20 | 15s | pass | as expected | - | Before this change, adults and a junior in one division: age rules hold, an adult is only paired with a junior after the guardian agreed, a complete team is claimed and paid, nothing joins after close, a decline is final |
| PartnerBoard | `partner-mixed-before-oneteam` | 129 | 5 | 1s | violates:OneTeamPerPlayer | as expected | F29 (fixed) | Before this change (controls show the model catches it): a player is on at most one team in the division (a captain could take a place on another team) |
| PartnerBoard | `partner-mixed-before-filled` | 113 | 5 | 0s | violates:FilledMeansPartnered | as expected | F30 (fixed) | Before this change: a post shown as "found a partner" has one (a cancelled team's post was marked filled) |
| PartnerBoard | `partner-mixed-before-refunds` | 111 | 5 | 1s | violates:RefundsExact | as expected | F31 (fixed) | Before this change: a withdrawn team is refunded (opening the team page after the deadline marked it expired with no refund) |
| PartnerBoard | `partner-mixed-fixed` | 158204 | 19 | 17s | pass | as expected | - | Fixed (the code on this branch): all safety, and once registration closes the sweeps settle every entry, post and request |
| PartnerBoard | `partner-mixed-fixed-captains` | 831716 | 22 | 94s | pass | as expected | - | Fixed, with every player able to captain: all safety and liveness |
| PartnerBoard | `partner-juniors-before-safe` | 16137 | 16 | 3s | pass | as expected | - | Before this change, juniors-only division: no adult can post, ask or join |
| PartnerBoard | `partner-juniors-fixed` | 8969 | 15 | 2s | pass | as expected | - | Fixed, juniors-only division: all safety and liveness |
| PartnerBoard | `partner-mixed-witness-approved` | 1501 | 7 | 1s | violates:NoApprovedAdultOnJuniorTeam | as expected | - | Witness: an adult reaches a junior's team after the guardian approves (the approval path is not vacuous) |
| PartnerBoard | `partner-mixed-witness-mixed-team` | 203 | 5 | 1s | violates:NoCompleteMixedTeam | as expected | - | Witness: a complete adult-and-junior team is reachable |
| VideoUploadQueue | `upload-queue-asbuilt-safe` | 138 | 10 | 1s | pass | as expected | - | As built: the original never leaves the phone before the server holds the upload |
| VideoUploadQueue | `upload-queue-asbuilt-quick` | 138 | 10 | 0s | violates:QuickMatchUploads | as expected | F32 (fixed) | As built: a video filmed on a quick match never uploads |
| VideoUploadQueue | `upload-queue-asbuilt-honest` | 28 | 3 | 1s | violates:HonestBanner | as expected | F33 (fixed) | As built: a refusal is shown as "paused, Duna will retry automatically" |
| VideoUploadQueue | `upload-queue-asbuilt-blocked` | 138 | 10 | 0s | violates:AcceptedUploads | as expected | F33 (fixed) | As built: a refused video holds every saved video behind it |
| VideoUploadQueue | `upload-queue-server-only` | 156 | 10 | 1s | violates:AcceptedUploads | as expected | F33 (fixed) | Server fix alone: a video for a deleted match still holds the queue |
| VideoUploadQueue | `upload-queue-fixed` | 210 | 10 | 1s | pass | as expected | - | Fixed: all safety and liveness |
| WatchScorer | `watch-scorer-asbuilt-older-draft` | 850 | 6 | 0s | violates:PhoneCaughtUp | as expected | F35 (fixed) | As built: an older immediate message lands after the newer context and the phone keeps a stale score (a finished match is never offered) |
| WatchScorer | `watch-scorer-fixed` | 246340 | 18 | 16s | pass | as expected | - | Fixed: serve order alternates, undo restores the server, the phone always ends on the newest score |
| RunDay | `runday-fixed` | 31955 | 19 | 5s | pass | as expected | - | Run-day desk design: one match per court and per team, nobody plays in a hold or on a closed court, a withdrawn team never plays, and the day ends |
| RunDay | `runday-asbuilt-start` | 269 | 5 | 1s | violates:OneMatchPerTeam | as expected | courts gap 3 | As built: starting a match checks neither its court nor the teams' other matches |
| RunDay | `runday-asbuilt-replay` | 34062 | 12 | 4s | violates:DayEnds | as expected | result gap 7, courts gap 6 | As built: a match with no open court (a replay, or a closed court) is on no list, so it can wait for ever |
| RunDay | `runday-asbuilt-call` | 31948 | 19 | 3s | violates:DayEnds | as expected | courts gap 1 | As built: a call never expires and a team that does not arrive is on no list |
| RunDay | `runday-asbuilt-closed` | 135 | 4 | 1s | violates:NothingOnClosedCourt | as expected | courts gap 5 | As built: closing a court leaves its called and live matches on it |
| RunDay | `runday-nohold-suspend` | 944 | 6 | 1s | violates:NothingPlaysInHold | as expected | event gap 3 | Control: a weather hold that does not suspend play lets matches continue |
| RunDay | `runday-nowithdraw-forfeit` | 99 | 4 | 0s | violates:WithdrawnDoNotPlay | as expected | - | Control: withdrawing a team without forfeiting its matches leaves it in play |
| RunDay | `runday-list-only-replay` | 47542 | 20 | 7s | pass | as expected | - | Listing a replay that has no court is enough for the day to end; keeping the replaced match's court saves the desk a step |
| PoolCut | `poolcut-fixed-adv1` | 2161 | 12 | 8s | pass | as expected | - | Pool cut design, one advancing: nobody goes through or out on points; a tie at the line is played off; the right number advance |
| PoolCut | `poolcut-fixed-adv2` | 2449 | 12 | 9s | pass | as expected | - | Pool cut design, two advancing: same |
| PoolCut | `poolcut-asbuilt-adv1` | 1423 | 8 | 2s | violates:NeverOutOnPoints | as expected | - | As built: a tie at the line is always broken by points, then a hashed coin flip |
| PoolCut | `poolcut-asbuilt-adv2` | 1401 | 8 | 3s | violates:NeverOutOnPoints | as expected | - | As built, two advancing: same |
| PoolCut | `poolcut-nostale-adv1` | 2737 | 12 | 8s | pass | as expected | - | Without voiding a stale play-off: no trace in this bound (with wins and head to head, one correction cannot move a pool of four from one tie to another); the guard stays in the design |
| PoolCut | `poolcut-nostale-adv2` | 3601 | 12 | 12s | pass | as expected | - | Same, two advancing |
| TryoutRegistration | `tryoutreg-one-place` | 8450 | 20 | 2s | pass | as expected | - | Tryout registration, one place, three players: holds, payment, late payment, withdrawal and refund |
| TryoutRegistration | `tryoutreg-two-places` | 9698 | 20 | 1s | pass | as expected | - | Same, two places |
| TryoutRegistration | `tryoutreg-control-late-lost` | 27 | 5 | 1s | violates:PaidMeansPlace | as expected | - | Control: dropping a payment that lands after the hold ended leaves a family who paid without a place |
| TryoutRegistration | `tryoutreg-control-wait-for-sweep` | 14 | 4 | 0s | violates:FreePlaceIsUsable | as expected | - | Control: counting an ended hold until the sweep runs turns families away from a free place |
| TeamInvitation | `teaminvite-one-one` | 16126 | 16 | 2s | pass | as expected | - | Team invitations, one place on each team: accept, decline, step down, answer-by, staff changes |
| TeamInvitation | `teaminvite-two-one` | 19798 | 16 | 1s | pass | as expected | - | Same, two places on the upper team |
| TeamInvitation | `teaminvite-control-no-recheck` | 590 | 4 | 1s | violates:WithinLimits | as expected | - | Control: taking the lower place without counting again overfills the lower team |
| TeamInvitation | `teaminvite-control-half-done` | 601 | 4 | 0s | violates:StepDownKeepsAPlace | as expected | - | Control: declining first and then failing to get the lower place leaves the player with no team |
| TeamInvitation | `teaminvite-witness-step-down` | 222 | 3 | 0s | violates:WitnessStepDown | as expected | - | Witness: a player can end on the lower team |
