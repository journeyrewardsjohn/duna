# Shared bookings, join requests and open matches

The contract for how a court's cost is shared, how a player asks to join a match outside its Sand Rating range, and when an open match keeps its court. Owner decision, 5 December 2026. It replaces, for bookings made from this release on, the earlier default that an unfilled split booking refunded the shares already paid (state-machines finding G3, PR #467). A split booking made before this ships keeps that earlier rule and is never charged to its owner.

The plain-language version players read is generated from the same constants: `packages/core/src/shared-bookings-rules.ts`, shown at `/help/shared-bookings` (Markdown at `/help/shared-bookings.md`), in the booking flow ("How shared payment works"), on a match, in `/agents` and to Ask Duna.

## Where it lives

| Part                                             | Path                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rules as pure functions, timers, defaults, words | `packages/core/src/shared-bookings.ts`, `shared-bookings-rules.ts`                                                                                                       |
| Tables                                           | `packages/db/src/schema/shared-bookings.ts` (migration `0142_shared_bookings`)                                                                                           |
| Services                                         | `packages/api/src/services/shared-bookings/` (`terms`, `settlement`, `notices`, `join-requests`, `open-match`, `status`)                                                 |
| API                                              | `packages/api/src/routers/shared-bookings.ts` (`player.sharedBookings`, `operator.sharedBookings`, `operator.whoStillOwes`), contracts in `contracts/shared-bookings.ts` |
| Court checkout changes                           | `packages/api/src/court-checkout.ts`, payment projection `duna_project_order_payment` (migration 0142)                                                                   |
| Job                                              | `/api/cron/shared-bookings` every 5 minutes → `runSharedBookingJobs`                                                                                                     |
| Formal models                                    | `docs/state-machines/tla/SplitSettlement.tla`, `OpenMatchCourt.tla`                                                                                                      |

## A. A private booking with shared payment

1. **The owner** pays their own share at checkout. In the same confirmation they agree, in words stored exactly as shown (`shared_booking_terms.consent_text`), to be charged any share still unpaid at the deadline, with one stated all-in figure ("at most $X in total, including any sales tax": `cap_minor` = every share that is not their own plus the sales tax estimated on them at booking from the owner's saved tax location). The method they pay with is saved for that one purpose (`setup_future_usage = off_session` on the same payment; no hold is placed). Without the agreement, or with a cap that differs from the server's, the booking cannot be shared and nothing is charged; they may pay in full.
2. **The court is confirmed at once** by the owner's payment (`court_bookings.status = confirmed` while other shares are open).
3. **Invited players** pay their own share from the invitation, the booking, a notification or a link, in the native sheet or on the hosted page, until **two hours after the scheduled end** (`share_deadline_at`), shown everywhere in the venue's time zone. A share recorded at the desk (`operator.sharedBookings.recordDeskShare`, `payments:collect`) counts the same.
4. **Reminders** to each unpaid player with a Duna account, in the app and by push (`shareReminderSchedule`): when invited; 9:00 AM venue time on the day (6:00 PM the evening before when the booking starts before 11:00 AM); one hour before the start; at the end; 30 minutes before the deadline. Each says the owner will be charged the share. Dropped: a reminder whose time had passed at invitation, one within 30 minutes of the previous, and any between 9 PM and 8 AM venue time, except the final one, which is always sent and also goes by e-mail. A player who paid or was removed gets no more. Players invited without an account: the booking flow's existing text invitation now states the deadline and that the owner is charged after it; when the owner supplied an e-mail address, the invitation and the final reminder also go there with the pay link (existing mail provider). No further text messages are sent.
5. **The owner's summary**: one, when the booking ends, with the unpaid count and amount and the deadline. From it (or the booking) the owner may nudge the unpaid players once.
6. **Settlement** (`settleDueSharedBookings`), at the deadline:
   - `openSettlement` fixes the unpaid shares under the booking's row lock (one row per booking) and writes the order. Nothing due → `nothing-due`.
   - `attemptCharge` charges the owner's saved method off-session, as one charge described as unpaid shares of the shared booking; on failure it tries the owner's other saved cards (up to four).
   - Success → `charged`: the owner gets the breakdown and who did not pay; those players are told the owner covered them.
   - Every card failed or needs the owner → `action-required`: the owner is told with a one-tap "Pay now" (`player.sharedBookings.payBalance`) and has the club's grace period (default 48 hours).
   - Grace passed → `owed`: a balance owed to the club. It blocks the owner's new bookings at that club only (`assertNoBalanceOwed` in court checkout), is shown on Play, payable in one tap, visible to staff with `payments:read`, and can be waived with a reason by `payments:write` (audited).
7. **A late payer** may pay for 7 days after the deadline (`late_pay_until`). If the owner was already charged, that share (with its part of any tax) is refunded to the owner automatically through the recorded-refund path (`automatic-refunds.ts`), once, keyed by the share. If the owner had not yet paid, what is asked of them drops; when it reaches zero the settlement is `cleared`. A share that arrives after the window is refunded to the payer as an unapplied payment.
8. **Cancelling**: the club's cancellation policy applies to the whole booking; paid shares follow the same refund rule as the owner's. A booking that is not `confirmed` at the deadline is never settled.
9. **Removing a player** before the deadline (owner only, unpaid players only): the other shares do not change; the removed share stays with the owner and is charged at the deadline like any unpaid share.
10. **The cap is absolute and all in**: enforced in code (`withinOwnerCap`) and by a database CHECK (`shared_booking_settlement_within_cap`). If sales tax would take the charge past the agreed figure (for example no tax location was known at booking), nothing is charged automatically: the settlement goes to `action-required` and the owner pays with "Pay now", where they see and confirm the amount. Unpaid shares above the cap (a defect) are reported and held to the cap.
11. **At the desk**: whoever records a share (`payments:collect`) is shown that one share's amount at that moment (`deskShareQuote`), and nothing else of the booking's money.

### Settlement states

`charging → charged`; `charging → action-required → charged | owed | cleared | waived`; `owed → charged | cleared | waived`; `nothing-due`. See `docs/state-machines/money/shared-booking-settlement.md`.

### Crashes, retries and webhooks

| Failure                                                    | Recovery                                                                                                                                                                                  |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crash before the settlement row                            | Nothing exists; the next run opens it.                                                                                                                                                    |
| Crash after the row, before the processor                  | `charging` is retried by the next run.                                                                                                                                                    |
| Crash after the processor charged, before Duna recorded it | The retry reuses the idempotency key (booking + card + amount) and gets the same charge; independently the payment webhook projects the order as paid and `reconcileSettlement` finishes. |
| Duplicated or reordered webhooks                           | The order projection returns early when paid; reconcile derives state from facts; refunds are keyed per share.                                                                            |
| Overlapping job runs                                       | Unique settlement per booking; conditional status updates; keyed charge and refunds.                                                                                                      |
| A late share paid twice (two tabs)                         | An earlier unpaid attempt is voided at the processor before a new one starts; if it was in fact paid the new attempt is refused.                                                          |

## B. Requests to join outside a Sand Rating range

- A person whose Sand Rating is outside a match's range sees "Request to join" (one optional note, 140 characters) instead of a refusal. The join refusal carries `canRequestToJoin`.
- The request goes to the owner and every confirmed player: in the app, by push, and in the match's own conversation in Messages (a group of the owner and confirmed players, created on the first request; Duna posts the request and its outcome there), with Approve / Decline and the tally ("1 of 2 approvals"). Notices open that conversation. When the owner is alone in the match, or a junior is in it, no conversation is made and the request shows on the match screen and in Updates.
- **Approve**: the owner alone, or any two confirmed players other than the requester. **Decline**: the owner, or two confirmed players. The first decision reached wins (`joinRequestOutcome`; one conditional update). A person's first vote stands. The requester, and a guardian who asked for a junior, cannot vote.
- One request per person per match, for ever; a declined person cannot ask again. A request nobody decided expires at the match start or when the match fills.
- Approved: the requester is told with a celebratory moment and goes on to confirm and pay like any player; the rating check (and a private match's door) lets them through. Declined: told kindly, with other games near their level.
- Juniors: `assertSubjectAuthority` (own account or verified guardian); shown by first name and last initial, without a photo.

## C. Open matches and their court

**Creating one.** In the court booking flow, beside paying in full and sharing, "Start an open match" (`quoteOpenMatch`, `createOpenMatch`) lists a public match at that club court and time. A place costs the court's rate divided by the players the format needs, rounded up to the cent. Every player, the host included, pays a place when they join through the match checkout (native sheet or web); nobody is in the match until they have paid. A paid place moves the court at once (no wait for the job).

The rule is `decideOpenMatchCourt`, by the players the format needs (N: doubles 4, threes 6, fours 8, sixes 12) and the players confirmed (k):

| Players                            | Court                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| k < N / 2 (always with one player) | not held                                                                       |
| k = half                           | held until `halfHoldHours` (12) before the start                               |
| k = N − 1                          | held until `lastSeatHoldHours` (4) before the start                            |
| in between                         | a straight line between the two, to the minute (fours: 5 → 9 h 20, 6 → 6 h 40) |
| k = N                              | locked and confirmed; never released again                                     |

- When a hold lapses the match stays listed. It takes a court again when the count would hold one at that time (often only a full match) and a court of the venue is free. The database's no-overlap constraint decides, so two matches never hold one court.
- The match is cancelled automatically, every paid place refunded in full through `refundOrganizationOrder`, when every court for the time is taken by others, or it is not full `autoCancelHours` (1) before the start.
- Everyone in the match is told at each change: held (until when), released, at risk (from 3 hours before the cancel time, with the players needed), cancelled and refunded, locked.
- A private booking the owner opens to the public (`openToPublic`) has `origin = private`: the court is never freed and the match is never cancelled by this rule; the owner stays responsible for unfilled spots under section A.
- State lives in `open_match_courts`; while held or locked there is a `court_bookings` row (held with `hold_expires_at` = the release time, or confirmed). `evaluateOpenMatch` runs every 5 minutes and is idempotent.

## Club settings (HQ → Settings → Business details → Shared bookings and open matches)

| Setting                                | Default     | Range      |
| -------------------------------------- | ----------- | ---------- |
| Shared payment offered                 | on          | on / off   |
| Grace period after a failed charge     | 48 h        | 1 to 168 h |
| Court held with half the players until | 12 h before | 2 to 72 h  |
| Court held one player short until      | 4 h before  | 1 to 48 h  |
| Cancel if not full                     | 1 h before  | 1 to 24 h  |

Fixed by Duna: the deadline (2 hours after the scheduled end), the late window (7 days), the reminder times and quiet hours. Changing settings needs `payments:write`. A booking keeps the grace period it was made with.

## Who sees what

Players on a booking see every share and amount of that booking. Club staff: amounts, the owner's consent and balances with `payments:read` / `payments:write`; the front desk (`payments:collect`) sees who has paid without amounts; coaches and scorers see who is playing only. Decided on the server (`sharedBookingVisibility`), tested per role in `routers/shared-bookings.test.ts`. Ask Duna answers "who still owes for tonight?" from `operator.whoStillOwes` under the same rule.

## Not built yet

- An open match's title, gender preference and note at creation on native (the server accepts them).
- A player who joins a match after its conversation was created is added to it the next time Duna posts there, not at the moment they join.
- Text-message reminders after the invitation.
- A front-desk persona in the demo switcher (the desk rules are tested at the API).
