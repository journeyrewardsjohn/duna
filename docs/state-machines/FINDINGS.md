# State-machine findings

Ranked. Each finding was checked against the code at `72a5bcfd` by reading it; nothing was executed against the product. Fixes landed in PR #467 (5 December 2026); each fixed finding carries a **Status** line with its test. Rows a defect may have left in production are listed, read only, by `packages/api/scripts/money-findings-diagnostic.ts`.

- **F numbers** were found or reproduced by TLC (the config that shows it is named; results in [`tla/RESULTS.md`](tla/RESULTS.md)).
- **G numbers** come from the inventory (no model).
- **Severity:** money or data loss / wrong result / stuck user / confusing.
- **Confirmed in code** means the code path exists exactly as described. **Possible, not confirmed** means the guard is confirmed missing but the trigger needs timing or an outside system's behaviour that was not demonstrated.

## Part 1. Confirmed in code

### 1. F2. A declined card on the hosted payment page ends the order; the next card is charged for nothing

- **Status:** Fixed (PR #467): a decline keeps an order that can still be paid; late ending webhooks act only on pending orders (F12 too); a payment that cannot be applied is refunded automatically. Tests: `native-checkout.integration.test.ts` "F2: a parent pays on the web…", "F2: a declined hosted page…".
- **Severity:** money loss. **TLC:** `hosted-asbuilt-dead-order`, `hosted-asbuilt-liveness`. The code permits the trace as modelled.
- **Code:** `packages/api/src/workflows.ts` `processStripeWorkflow` (the `order.payment_failed` branch: only a native pending order is spared, see the comment there) → `releaseUnpaidOrder`; the hosted payment carries `dunaOrderId` (`payments.ts`, `payment_intent_data.metadata`); SQL `duna_project_order_payment` raises `order_not_payable` (`packages/db/drizzle/0105_absurd_shard.sql`) and nothing in `packages/api/src` catches it.
- **Scenario:** a parent pays for a clinic on the web. The first card is declined. Duna marks the order failed and frees the place while the payment page is still open. The parent enters a second card, which succeeds.
- **What they experience:** the bank shows the charge; Duna shows no booking; the webhook job fails eight times; nobody is told and nothing refunds.
- **Smallest fix:** treat a decline on an open hosted page like a decline in the native sheet (do not end the order; it ends on `checkout.session.expired` or the sweep), and when a payment cannot be applied, refund it automatically and tell the buyer.

### 2. G1. On-time instalments of a payment plan are never marked paid

- **Status:** Fixed (PR #467). Tests: `money-findings.integration.test.ts` "G1: a family on a four-part plan pays instalment two on time…", "G1: an instalment that failed…".
- **Severity:** money / data loss. **Source:** [`money/payment-plans.md`](money/payment-plans.md).
- **Code:** `packages/api/src/payment-schedules.ts` `recordInstallmentPayment`: when an invoice id is passed, the instalment is looked up by that invoice id only, which a scheduled instalment does not have yet; the function then returns the id of the payment already recorded for that invoice. `workflows.ts` `applyCatalogInstallmentInvoice` passes that id on to `recordPaymentFundSchedule`, where it is not an instalment id.
- **Scenario:** a family on a four-part plan pays instalment two on time.
- **What they experience:** the plan still shows the instalment as due; the club's view of who is paid up is wrong; later steps can fail on the wrong id.
- **Smallest fix:** when no instalment has the invoice id, fall back to the next `scheduled` instalment of the schedule (the branch already used when no invoice id is given).

### 3. F3. A court payment that lands after the hold lapsed is taken and never applied or refunded

- **Status:** Fixed (PR #467): the hold is re-taken when the court is still free, otherwise the payment is refunded in full automatically, the order ends and the payer is e-mailed. Tests: `money-findings.integration.test.ts` "F3: …" (three).
- **Severity:** money loss. **TLC:** `hosted-hold-asbuilt-liveness`. The code permits the trace.
- **Code:** `duna_project_order_payment` raises `court_booking_hold_expired`; no handler; the hold ends at 35 minutes while the sweep (`native-checkout.ts` `expireAbandonedCheckouts`, every 10 minutes with 5 minutes' grace) cancels the payment between 35 and 45 minutes, and its own read of a paid order throws the same error into a catch that only reports.
- **Scenario:** a player opens the pay sheet for a court, is interrupted, and pays at minute 36.
- **What they experience:** charged; the order stays "pending" for ever; the court may be booked by someone else.
- **Smallest fix:** catch the two "cannot apply" errors in `projectSucceededOrderPayment`, refund, mark the order cancelled with a reason, and notify. Better: cancel the payment at the moment the hold ends.

### 4. F1. The cleanup job ends a held purchase by itself, so a buyer can pay for a membership and lose the purchase that needed it

- **Status:** Fixed (PR #467). Tests: `native-checkout.integration.test.ts` "F1: a new member confirms the purchase sheet…", "F1: the membership was never paid…".
- **Severity:** money (the owner's own example invariant). **TLC:** `bundle-card-asbuilt-both-or-neither`, `-settled-alive`, `-held-resolves`, `-delivers`. The code permits the trace; the model was tightened so the buyer must confirm the first sheet before paying the second.
- **Code:** `native-checkout.ts` `expireAbandonedCheckouts`: the special branch for held purchases runs only when the held order has no payment reference (`details.awaitingMembershipOrderId && !order.stripePaymentIntentId`). A held card purchase has one, so it falls through to `endUnpaidOrder`, which voids the authorisation and cancels the order without looking at the membership order. `catalog-checkout.ts` `settleMembershipFollowOnOrders` then finds the order no longer pending, skips the capture and still writes `followOnSettledAt`.
- **Scenario:** a new member confirms the purchase sheet, then takes a while on the membership sheet (bank approval). The 30 minute hold passes. The sweep reaches the held purchase first (it is the older order; with more than 50 candidates the membership may not be reached for another 10 minutes), voids it, and the membership payment then completes.
- **What they experience:** a paid membership, a cancelled booking marked "settled", the place given away. The app shows the purchase as cancelled with no explanation.
- **Smallest fix:** in the sweep, send every held purchase (with or without its own payment reference) through the membership order: skip while that order is pending, settle if paid, release if ended. `bundle-card-fixed` passes with exactly this change.

### 5. G2. Refunds: the money moves before any record exists, and the webhook counts every event

- **Status:** Fixed (PR #467): pending record with idempotency key before the processor call; per-refund-id totals (`processor_refunds`). Tests: `money-findings.integration.test.ts` "G2: staff refund 40 of a 100 order…", "G2: a crash after the processor call…", "G2: a refund made before…".
- **Severity:** money / wrong records. **Source:** [`money/refunds.md`](money/refunds.md).
- **Code:** `catalog-service.ts` `refundOrganizationOrder` issues the processor refund first and writes afterwards; `money-service.ts` `synchronizeMoneyRefund` adds the amount on each `refund.*` event (`fund.refundedMinor + amount`), including `refund.failed`; a `pending` refund record is never resolved.
- **Scenario:** staff refund 40 of a 100 order; the processor sends `refund.created` and `refund.updated`.
- **What they experience:** the fund schedule shows 80 refunded; a crash after the processor call leaves a refund with no record at all.
- **Smallest fix:** write the refund record (pending) before the processor call with its idempotency key; make the webhook set the amount from the refund object keyed by refund id, not add to it; ignore `refund.failed` for totals and resolve `pending`.

### 6. G3. A split court booking that never fills keeps the shares already paid

- **Status:** Fixed (PR #467), default for the owner to confirm (no written rule): paid shares are refunded automatically by the checkout sweep, for holds ending from 5 Dec 2026. Test: `money-findings.integration.test.ts` "G3: four friends split a court…".
- **Superseded for new bookings (owner decision, 5 Dec 2026):** a split booking made with the owner guarantee is confirmed by its owner's payment and its unpaid shares are charged to the owner two hours after the scheduled end (`docs/product/shared-bookings.md`, `money/shared-booking-settlement.md`). The refund above still applies to split bookings made before that, which are never charged to their owner.
- **Severity:** money loss. **Source:** [`money/bookings-and-court-holds.md`](money/bookings-and-court-holds.md).
- **Code:** `commerce.ts` `createCourtHold` marks the old booking `expired` when the next hold takes the court; no path refunds the participants who paid their share (none found).
- **Scenario:** four friends split a court; two pay; the 115 minute window passes.
- **What they experience:** the booking disappears; the two who paid are not refunded.
- **Smallest fix:** when a split booking expires, refund every paid share in the same job and tell each payer.

### 7. F9. Premium can be billed twice: a web subscriber whose card failed can buy again in the app

- **Status:** Fixed (PR #467): each side refuses while the other can still bill; a double that still happens cancels the web one and refunds its unused part, and the person is e-mailed. Tests: `premium-double-billing.integration.test.ts`.
- **Severity:** money. **TLC:** `premium-asbuilt-billed-twice-pastdue` (and `premium-asbuilt-billed-twice` through a late renewal notice). The code permits the trace; the model stores a purchase at once so the trace is not the few seconds before the first store.
- **Code:** `apps/player/src/features/premium/purchase-flow.ts` `purchaseBlock` refuses only when `standing.active && standing.source === "web"`; a `past_due` or paused web subscription is not active (`membership.ts` `getDunaPlusEntitlement`).
- **Scenario:** a member's card fails on the web; Premium switches off; they buy Premium in the app; the web retry then succeeds.
- **What they experience:** two charges each period; the screen says "billed through duna.coach" and never mentions the second subscription.
- **Smallest fix:** refuse an app purchase while any web Premium subscription that can still bill exists (not only an active one), and refuse web checkout while any Apple row is active, in grace or in billing retry. `premium-fixed` passes with both.

### 8. F10. A missed renewal notice switches Premium off for someone who is paying Apple

- **Status:** Fixed (PR #467): hourly re-read from Apple (`/api/cron/premium-reconcile`). Test: `premium-iap.integration.test.ts` "Apple's DID_RENEW is lost…".
- **Severity:** wrong result. **TLC:** `premium-asbuilt-lost-renewal`. The code permits the trace.
- **Code:** `services/premium-iap/state.ts` `appleSubscriptionGrants` grants only while `expires_at > now`; nothing re-reads Apple (no job found); only `verifyApplePurchase` (purchase or Restore) does.
- **Scenario:** Apple's `DID_RENEW` is lost, or answered 503 for longer than Apple retries.
- **What they experience:** Premium ends on the renewal date although the App Store charged them, until they find and tap Restore.
- **Smallest fix:** a daily job that re-reads from Apple every subscription whose `expires_at` falls in the last or next few days, through the same guarded `storeAppleState`.

### 9. G4. A webhook job left "running" is never picked up again

- **Status:** Fixed (PR #467): 15-minute lease, reclaim within 48 hours, capped. Tests: `money-findings.integration.test.ts` "G4: …".
- **Severity:** stuck (money adjacent). **Source:** [`money/orders-and-payments.md`](money/orders-and-payments.md) gap 5.
- **Code:** `workflows.ts` `claimWorkflowJob` and `recoverReadyWorkflowJobs` take only `queued` and `retry`; the webhook was already acknowledged to the processor.
- **Scenario:** the function is killed (timeout, deploy) half-way through a subscription event.
- **What they experience:** that event is never applied. Orders are recovered by the sweep's own read; memberships, instalments, refunds and Premium on the web are not.
- **Smallest fix:** reclaim `running` jobs whose claim is older than the function timeout.

### 10. F5. Three minutes without signal costs the scorer the turn and every unsent point, while the sheet says "keep scoring"

- **Status:** Partly (PR #467): the offline copy now says the turn can be taken after three minutes. Keeping put-aside points is still the owner's decision (`docs/product/duna-live.md` prescribes put-aside). Test: `tideline-core/src/scorekeeper.test.ts` "F5: beach, poor signal…".
- **Severity:** data loss. **TLC:** `scoring-asbuilt-put-aside`; still violated in `scoring-fixed-put-aside`, so no guard fixes it.
- **Code:** `services/live/scorekeeper.ts` `isStale` (`LIVE_POLICY.scorekeeperStaleMinutes` = 3) lets any eligible person replace a silent scorekeeper; the displaced sheet can only put its entries aside (`packages/tideline-core/src/scorekeeper.ts` `putEntriesAside`); the offline copy (`sendWords`) promises the points are kept and sent in order.
- **Scenario:** beach, poor signal. The scorer keeps a set offline for four minutes. A teammate opens the match and claims it.
- **What they experience:** the first phone's points never reach the server; the second scorer starts from an old score.
- **Smallest fix (product decision):** either show the displaced scorer's put-aside points to the new scorer or the desk as "points to review", or let only staff replace a stale turn. At minimum make the offline copy say the turn can be taken after three minutes.

### 11. F4. A player-reported score waits for ever

- **Status:** Fixed (PR #467): an undisputed reported score is auto-accepted after 30 minutes (default to confirm); a dispute everyone confirmed verifies. Tests: `live-scoring.integration.test.ts` "F4: …".
- **Severity:** stuck users. **TLC:** `bracket-asbuilt-reported`.
- **Code:** no timer or job confirms a `pending-verification` match; `auto-accepted` is in `match_verification` and nothing writes it; `services/live/finish.ts` `confirmResults` is blocked by pending results. Related, confirmed: `match-service.ts` `confirmMatchResult` applies ratings to a disputed match but leaves it `disputed`, so it can never verify.
- **Scenario:** player-scored event (the default access). A team finishes and leaves; the other team never taps confirm.
- **What they experience:** the bracket does not move; the next match has no teams; the organiser cannot confirm results until someone at the desk enters every such score.
- **Smallest fix:** a timer that confirms an undisputed reported score after a set time (writing `auto-accepted`), or flags it to the desk; and make a confirmed dispute move to `verified`.

### 12. F18. Reopening results leaves the old prize awards payable

- **Status:** Fixed (PR #467): awards of unconfirmed or superseded results are on hold and cannot be marked paid. Test: `live-prizes.integration.test.ts` "F18: …".
- **Severity:** money records (Duna moves no prize money). **TLC:** `event-asbuilt-owed`, `event-asbuilt-paid`.
- **Code:** `services/live/finish.ts` `reopenResults` writes nothing to `live_prize_awards`; `services/live/prizes.ts` `markPrizeAward` refuses only a `void` award.
- **Scenario:** the owner reopens results to fix the final. Meanwhile the desk pays the old champion from the list, which still says "owed".
- **What they experience:** a prize marked paid to a team that is no longer the winner; the new confirmation keeps it as "paid before the correction".
- **Smallest fix:** on reopen put the standing version's unpaid awards on hold (or refuse `markPrizeAward` while `results_confirmed_at` is null).

### 13. F6. A scorekeeper the club removed is put back by their phone's next send

- **Status:** Fixed (PR #467). Test: `live-scoring.integration.test.ts` "F6: staff remove a scorer…".
- **Severity:** wrong result. **TLC:** `scoring-asbuilt-removed`.
- **Code:** `services/live/scorekeeper.ts` `scorekeeperGate`: with no open turn and a live match it calls `claimScoring` for whoever sends.
- **Scenario:** staff remove a scorer who is entering wrong points; that phone's queue flushes a second later.
- **What they experience:** the removed person is the scorekeeper again and their points land, unless staff also locked the match.
- **Smallest fix:** never claim inside the gate; a send with no open turn is refused with the end reason.

### 14. F26. A member can check themselves in to a session after the fact

- **Status:** Fixed (PR #467). Test: `check-in.integration.test.ts` "F26: …".
- **Severity:** wrong result. **TLC:** `checkin-asbuilt-self-window`.
- **Code:** `services/check-in/index.ts` `selfCheckIn` passes the client's `at` (accepted up to 24 hours old by `assertScanTime`) to the window rule, while the position is judged against `now`.
- **Scenario:** a member missed yesterday's session; today, at the club, their app sends yesterday's time.
- **What they experience:** attendance says they were there; a no-show fee or a credit rule can be dodged.
- **Smallest fix:** self check-in uses the server's time; only the desk's kept scans may carry an earlier time.

### 15. F24. Attendance and the check-in ledger are separate commits; a failure between them is never repaired

- **Status:** Fixed by repair (PR #467): "already checked in" writes a missing ledger row. Test: `check-in.integration.test.ts` "F24: …".
- **Severity:** wrong result. **TLC:** `checkin-asbuilt-ledger`.
- **Code:** `services/check-in/index.ts` `recordArrival` → `writeAttendance`, then the `check_ins` insert; the retry reads "checked in" and returns early.
- **What they experience:** the person is attended but missing from "Checked in today" and the arrival board. Related, confirmed: nothing undoes a check-in (no delete of `check_ins` or `staff_arrivals`), and two desks confirming at once are both told "checked in".
- **Smallest fix:** write both in one transaction, or insert the ledger row on the "already checked in" path when it is missing.

### 16. F19. A camera the club removed still plays through a share link

- **Status:** Fixed (PR #467). Test: `video-link-gate.integration.test.ts` "the club removes a stranger's camera…".
- **Severity:** wrong result (junior privacy). **TLC:** `streams-asbuilt-removed`.
- **Code:** `video-service.ts` `loadVideoPlayback` applies `videoLinksBarredFromPublic` only when the viewer is not the owner, not a linked player and holds no share link.
- **Scenario:** the club removes a stranger's camera from a junior match; the link already posted in a group chat keeps working.
- **Smallest fix:** apply the removed-camera bar to share-link holders too (keep the owner's own access).

### 17. F20. A fan's stream stays listed after their Premium lapses

- **Status:** Fixed for the list (PR #467); the event snapshot's count is still open. Test: `live-streams.integration.test.ts` "F20: …".
- **Severity:** wrong result / surfaces disagree. **TLC:** `streams-asbuilt-lapsed-fan`.
- **Code:** `services/live/stream-rules.ts` `publicStreams` does not re-check the adder's Premium; `loadVideoPlayback` does. The card shows; playback refuses (a pasted link simply stays).
- **Smallest fix:** apply the same gate in `publicStreams`.

### 18. F11. Advancement after a result is best effort; a failure leaves the next match without teams

- **Severity:** stuck users. **TLC:** `bracket-asbuilt-seating`.
- **Code:** `services/live/hooks.ts` `onMatchScoreSubmitted` / `onMatchVerified` catch and report; `recordScorerResult` and `advanceDivision` (`services/live/advance.ts`) are separate transactions; nothing retries.
- **Smallest fix:** record "needs resolving" in the result's transaction and let the event-operations cron resolve it.

### 19. F27. Two location-switch changes at once undo each other

- **Status:** Fixed (PR #467). Test: `arrival.integration.test.ts` "a guardian turns a junior's nearby suggestions on…".
- **Severity:** wrong result (privacy). **TLC:** `arrival-asbuilt-switches`.
- **Code:** `services/arrival/index.ts` `setLocationPreference` reads all three switches and writes all three.
- **Scenario:** a guardian turns a junior's nearby suggestions on while the junior turns ETA sharing off; one of the two is silently reverted.
- **Smallest fix:** update only the column being changed.

### 20 to 32. Confirmed, smaller or narrower

| #   | Id  | Finding                                                                                                                                                                                                                                                                                                                                      | Code                                                                                                                                                                                                | Severity                 | Smallest fix                                                                                    |
| --- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------- |
| 20  | G5  | The event waitlist never promotes anyone: a withdrawal offers the place to nobody and does not remove the team from the draw                                                                                                                                                                                                                 | `duna_hold_session_registration`; `player-bookings.ts` `cancelPlayerBooking`; `waitlist_entries.offered` never written                                                                              | stuck user               | offer the place on withdrawal, with a hold, as the catalog waitlist does                        |
| 21  | G6  | Desk staff at any club can revoke anyone's Duna-wide pass                                                                                                                                                                                                                                                                                    | `routers/check-in.ts` `replacePass`; `services/check-in/pass.ts` `replaceMemberPass`                                                                                                                | stuck user               | require a relationship between the person and the caller's club                                 |
| 22  | G7  | **Fixed (PR #467, `check-in.integration.test.ts` "G7: …").** A new waiver version, or half a junior's signatures, does not block check-in                                                                                                                                                                                                    | `services/check-in/candidates.ts` `waiverBlocker`; `waiver-service.ts` `activeWaiverExecutionExists`                                                                                                | wrong result             | match the execution to the current version and the required signer roles                        |
| 23  | G8  | **Fixed (PR #467, "G8: …" in check-in and club-service-contact tests).** A guardian keeps their powers after the junior turns 18                                                                                                                                                                                                             | `messaging-guardian-access.ts` `verifiedGuardianMembership`; `guardedJunior`                                                                                                                        | wrong result (privacy)   | check the junior is still a minor at each use; end links on the birthday                        |
| 24  | G9  | **Partly fixed (PR #467, `feature-flag-evaluator.test.ts` "G9: …"; a cold instance still uses defaults).** Kill switches fail open: if flags cannot be read every flag is on                                                                                                                                                                 | `feature-flag-evaluator.ts` `loadRowsSafely`                                                                                                                                                        | wrong result             | serve the last known values; never treat a read failure as "on" for a switched-off flag         |
| 25  | G10 | STOP revokes the phone endpoint but records no consent withdrawal; a campaign can stay "sending"                                                                                                                                                                                                                                             | `services/concierge/channels.ts` `revokeConciergeEndpoint`; `services/marketing/campaigns.ts` `confirmCampaign`                                                                                     | wrong result (consent)   | write the withdrawal with the revoke; give `sending` a timeout                                  |
| 26  | G11 | A staff invitation cannot be revoked, and claiming one reactivates a deactivated role                                                                                                                                                                                                                                                        | `operator-service.ts` `createStaffInvitation`, `claimStaffInvitation`                                                                                                                               | wrong result (access)    | add revoke; refuse a claim for a deactivated role                                               |
| 27  | G12 | A check-in cannot be undone; marking a no-show later leaves the person "here"                                                                                                                                                                                                                                                                | no delete of `check_ins` / `staff_arrivals`                                                                                                                                                         | wrong result             | an undo that removes the ledger row and resets attendance, audited                              |
| 28  | F22 | A crash between returning held credits and marking the hold released leaves the hold open for ever                                                                                                                                                                                                                                           | `catalog-checkout.ts` `releaseHeldCatalogOrder` (the re-run returns early because the order is no longer `paid`); `bundle-credit-asbuilt-liveness`                                                  | confusing                | write the key in the same batch as the refund result, or let the re-run finish a refunded order |
| 29  | F23 | A dead camera's row is ended only when someone next opens the match; a pasted link is "live" until a person ends it                                                                                                                                                                                                                          | `services/live/streams.ts` `writeDeadCaptures` (called from reads only); `streams-asbuilt-dead`                                                                                                     | confusing / wrong counts | a job that ends dead cameras, and ends link streams when the match is decided                   |
| 30  | G13 | Expired credits stay in the displayed balance, so checkout can fail after saying "enough credits"                                                                                                                                                                                                                                            | no writer of grant `expired`; `duna_redeem_organization_credits`                                                                                                                                    | confusing / stuck        | expire grants in a job and lower the cached balance                                             |
| 31  | G14 | States nothing can reach or leave: `weather-hold` (read in 14 files, written by none), match `not-finished`, `warmup`, `live-scored`, `auto-accepted`, `group-confirmed`; order `disputed` and `draft`; person `suspended`; ticket `transferred`; message `held`; proposal `draft`; video `ended`; occurrence `complete`; pickup `completed` | see each machine file                                                                                                                                                                               | confusing                | write them or delete them; a rain delay and an abandoned match have no representation today     |
| 32  | G15 | Surfaces disagree: two `eventPhase` functions (clock-based says "completed" while scoring is open); the web return page says "Payment received" for any order that is not complete; "here" counts phone arrivals on one board and check-ins on another; disputing an official result shows "disputed" to players and "decided" to the desk   | `packages/core/src/event-lifecycle.ts` vs `services/live/model.ts`; see `money/native-purchase-flow-client.md`, `identity/arrival-and-eta.md`, `competition/result-confirmation-and-corrections.md` | confusing                | one derivation per concept, shared by every surface                                             |

### Partner board and team entries (11 December 2026, fixed in the same change)

Found by the `PartnerBoard` model before the partner board shipped; each is fixed in code and has an integration test in `services/partner-board/partner-board.integration.test.ts`.

| Id  | Finding                                                                                                                                                | Code                                                                                                         | Severity     | Fix                                                                                                                                                                           | TLC                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| F29 | A player could be on two teams in one division: a captain could take the open place on another team from the board, or claim another team's invitation | `claimedElsewhere` counted only claimed places, not the player's own entry; `claimTeamEntry` checked nothing | wrong result | joining or asking to join a team counts the player's own entry (`onTeamInDivision`); `claimTeamEntry` refuses a player on another live team in the division (`onAnotherTeam`) | `partner-mixed-before-oneteam` |
| F30 | A post whose team was cancelled showed "found a partner"                                                                                               | `sweepPartnerPosts` marked a post filled whenever its entry was no longer assembling                         | confusing    | a cancelled or withdrawn entry's post ends as expired; only a ready or confirmed entry fills it                                                                               | `partner-mixed-before-filled`  |
| F31 | Opening a team's page after the registration deadline marked the entry expired with no refund, hiding it from the refunding sweep                      | `buildTeamClaimSummary` wrote `expired` on read; `withdrawIncompleteTeamEntries` only picks up `assembling`  | money        | the page shows "expired" without writing it; the sweep withdraws and refunds                                                                                                  | `partner-mixed-before-refunds` |

### Video upload queue (17 December 2026, fixed in the same change)

Found from a production report (two saved videos stuck behind "Upload paused safely"); every `player.beginVideoUpload` in the day before returned `NOT_FOUND`. Modelled in `VideoUploadQueue`; the server fix has an integration test in `video-match-camera.integration.test.ts` ("filming a quick match").

| Id  | Finding                                                                                                                                                    | Code                                                                                             | Severity               | Fix                                                                                                                                                                                             | TLC                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| F32 | A video filmed on a quick match (started from the phone or the Watch) could never upload: the server answered "That match could not be found."             | `validateAssociation` inner-joined `divisions` and `sessions`, and a quick match has no division | stuck user             | left-join both; a match with no event uploads with no `eventId`                                                                                                                                 | `upload-queue-asbuilt-quick`                                  |
| F33 | A refusal was shown as "Upload paused safely … Duna will retry automatically", and the flush stopped there, so every saved video behind it waited for ever | `flushOfflineUploads` treated every error as a network drop and `break`s                         | stuck user / confusing | a refusal (`BAD_REQUEST`, `NOT_FOUND`, `FORBIDDEN`, `PRECONDITION_FAILED`) is shown as "Upload needs attention" with the reason, the original stays, and the flush moves on (`isUploadRefusal`) | `upload-queue-asbuilt-honest`, `upload-queue-asbuilt-blocked` |

### Apple Watch scorer (17 December 2026, fixed in the same change)

Found by the `WatchScorer` model while the Watch began syncing its score to the iPhone on every point. The Watch sends each revision of a Watch-only score two ways, its application context and an immediate message, and the two channels are not ordered with respect to each other.

| Id  | Finding                                                                                                                                                                                                 | Code                                                                           | Severity   | Smallest fix                                                                                                                | TLC                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| F35 | An older revision of a Watch-only score could land after the newer one and replace it on the iPhone; when the newer one was the finished match, the phone kept a live copy and never offered to save it | `DunaWatchScoringModule.swift` `receive` stored every `duna.scoreDraft` it got | stuck user | the phone keeps the newest revision per draft and remembers it after the draft is reviewed or discarded (`isOlderRevision`) | `watch-scorer-asbuilt-older-draft` |

## Part 2. Possible, not confirmed

The missing guard is confirmed in code. The trigger needs timing, or an outside system delivering late or out of order, that was not demonstrated.

| #   | Id  | Finding                                                                                                                                                                         | Code                                                                                                                                                    | What is not confirmed                                                                                | Severity                                            | Smallest fix                                                                                          | TLC                                                               |
| --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 33  | F12 | **Fixed with F2 (PR #467).** A late "payment failed" or "page expired" webhook ends an order that is already paid, cancelling its registration, tickets and court               | `workflows.ts` `releaseUnpaidOrder` has no status condition unless `onlyIfPending`                                                                      | the processor delivering a decline after the success                                                 | money / wrong result                                | always pass `onlyIfPending` from webhooks                                                             | `hosted-asbuilt-paid-stays`                                       |
| 34  | F8  | A late subscription event re-activates a cancelled membership or web Premium (or ends a live one)                                                                               | `workflows.ts` `synchronizeMembership`, `markMembershipPaymentFailed`: upsert from the payload, no ordering stamp                                       | out-of-order delivery of subscription events                                                         | money / wrong result                                | store the event's created time and ignore older events                                                | `premium-asbuilt-web-order`                                       |
| 35  | F7  | After the club types the set score, the scorer's phone adds its unsent points on top                                                                                            | `services/live/scoring.ts` `overrideScore` does not end the turn; `tideline-core` `rebaseQueue` resends                                                 | whether the club's number already included those points (it does when the club typed the real score) | wrong result                                        | end the turn on override and put the queue aside for review                                           | `scoring-asbuilt-double-count`                                    |
| 36  | F13 | A point batch lands from a device that was replaced between the turn check and the insert                                                                                       | `scorekeeperGate` and the insert in `match-service.ts` `appendMatchEvents` are separate reads and writes                                                | the interleaving (milliseconds)                                                                      | wrong result                                        | re-check the turn in the insert's transaction under the match lock                                    | `scoring-asbuilt-holder`                                          |
| 37  | F14 | A later match starts while a correction is being applied and is played with the old teams, with no "replay or let it stand" choice recorded                                     | `services/live/corrections.ts` `applyCorrection` locks the division; `claimScoring` locks only the match; `writeResolution` skips non-scheduled matches | the interleaving                                                                                     | wrong result                                        | take the division lock in `claimScoring`, or lock the affected matches in the correction              | `bracket-asbuilt-winners`                                         |
| 38  | F15 | A waitlist place is offered that cannot be used: two offer runs, or one run racing a booking, offer beyond capacity; with two holders each blocks the other for up to two hours | `services/participation/waitlist.ts` `offerOpenPlaces` counts without the lock `claimOccurrencePlace` uses                                              | the interleaving                                                                                     | stuck user                                          | compute and write offers under the occurrence row lock                                                | `session-asbuilt-offers`                                          |
| 39  | F16 | A session is cancelled "below minimum" although the last player paid seconds before the decision                                                                                | `catalog-participation.ts` `evaluateCatalogSessionParticipation` reads the head-count with no lock, then claims the outcome                             | the interleaving                                                                                     | wrong result                                        | count inside the statement that claims the outcome                                                    | `session-asbuilt-minimum`                                         |
| 40  | F17 | A scoring claim that started just before "finish" leaves a live match and a scorekeeper inside a finished event; results can then be confirmed with that match still live       | `services/live/finish.ts` `finishEvent` locks the session; `claimScoring` locks the match; `confirmResults` does not check for a match in play          | the interleaving                                                                                     | stuck user / wrong result                           | take the session lock in the claim; refuse confirm while any match is live                            | `event-asbuilt-finished-quiet`, `event-asbuilt-confirmed-decided` |
| 41  | F21 | A late or repeated provider event turns a ready or deleted video back to "live" (or fails a ready one)                                                                          | `video-service.ts` `handleCloudflareLiveWebhook`: three updates with no status condition and no event de-duplication                                    | the provider sending such an event                                                                   | wrong result (privacy if a deleted video is listed) | allow `connected` only from draft or processing, `disconnected` only from live; never touch `deleted` | `streams-asbuilt-deleted`                                         |
| 42  | F25 | A registration cancelled or refunded between the desk's read and write is set back to checked-in                                                                                | `people-service.ts` `recordSessionAttendance` updates `registrations.status` with no guard                                                              | the interleaving (small)                                                                             | wrong result (money adjacent)                       | add `WHERE status = 'confirmed'`                                                                      | `checkin-asbuilt-cancelled`                                       |
| 43  | F28 | An ETA survives "stop sharing": the report read the switch before it went off and wrote after the delete                                                                        | `services/arrival/index.ts` `reportArrivalEta`, `setLocationPreference`                                                                                 | the interleaving                                                                                     | confusing (privacy promise)                         | make the upsert conditional on the switch in the same statement                                       | `arrival-asbuilt-eta`                                             |
| 44  | G16 | An unused credit pack is refunded while a credit from it is being spent                                                                                                         | `catalog-service.ts` `assertUnusedCreditPackIsRefundable` then the processor refund then `reverseUnusedCreditPackGrant`, no lock                        | the interleaving                                                                                     | money                                               | lock the grant row across the check and the reversal                                                  | no                                                                |
| 45  | G17 | Apple `REFUND` of one earlier period marks the whole running subscription refunded                                                                                              | `services/premium-iap/state.ts` `deriveAppleState`                                                                                                      | Apple's payload for a refund of an older period                                                      | wrong result                                        | derive from the latest transaction's own revocation, not the notice type                              | no                                                                |
| 46  | G18 | Go-live reads readiness outside its transaction; a draw regenerated in between goes live unfinalised                                                                            | `event-operations-service.ts` `publishTournamentLive`, `finalizeDivisionSeeding`                                                                        | the interleaving                                                                                     | wrong result                                        | lock the session and re-check readiness inside                                                        | no                                                                |
| 47  | G19 | A booking inserted but never claimed (crash before `claimOccurrencePlace`) on a credit order shows one place fewer for ever                                                     | `catalog-checkout.ts` `startCatalogCheckout` (`placeClaimPending`); no expiry on a credit order                                                         | a crash at that point                                                                                | stuck place                                         | sweep `placeClaimPending` rows older than a few minutes                                               | no                                                                |

## Tagged match film (17 December 2026, `VideoFilmTags.tla`)

A parent or scout may upload film of a match that is not on Duna by tagging Duna players and guests. The owner's rule: it may be public when the uploader is a tagged player, a verified guardian of one, has Premium, or once an adult tagged player says yes.

- **F34 (fixed on this branch).** Film that named only guests had no tagged rows, so the gate treated it as an ordinary unlinked video and anyone could make it public, with nobody on Duna to say yes. `video-link-gate.ts` `tagRelations` now treats tagged film with no Duna players as unrelated (Premium only). TLC: `film-tags-before-guests` reproduces it; `film-tags-fixed` passes.
- Checked and holding: a video is shown only while the uploader has standing (it is decided when read, so a later "hide" or a lapsed Premium takes it out of public view); juniors and the uploader are never messaged; every other adult tagged is asked; a junior's own yes is not consent; a junior uploader stays private. `film-tags-witness-consent` shows a scout without Premium can still reach "public" after an adult's yes.
- Not modelled: editing tags after the upload (not built), and a guardian answering for a tagged junior (not built).

## Traces TLC reported that were modelling artefacts

Recorded so the next reader does not rediscover them. Details are in `tla/README.md` under "Where a model was tightened".

- Bundle: paying the membership without ever confirming the first sheet. The client does not allow it; the model now requires the confirmation.
- Premium: double billing through the seconds between a purchase and its first store. Real but narrow; the model stores at once and reports the failed-card path.
- Bundle: a staff refund of the membership between "paid" and "settled" leaves the hold open. Real consequence of there being no link between the two orders (inventory, `money/held-purchases.md` gap 6); excluded from the liveness check so the fix under test can be judged.

## Not looked at

See "Honest coverage" in [`README.md`](README.md). In particular the `services/pay/**` family (obligations, reserves, disputes, recoveries), card-present collection and staff payouts were not inventoried, and no finding above speaks for them.
