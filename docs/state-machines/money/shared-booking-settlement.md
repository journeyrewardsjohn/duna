# Shared booking settlement

**Kind today:** explicit (`shared_booking_settlements.status`). **Area:** money. **Modelled in TLA+:** `SplitSettlement` (5 checks).

## Where it lives

- `shared_booking_terms` (one per booking under the owner guarantee: `share_deadline_at`, `late_pay_until`, `consent_text`, `cap_minor`, `grace_hours`, `nudged_at`).
- `shared_booking_settlements` (unique per booking: `status`, `covered`, `amount_minor`, `charged_minor`, `cap_minor`, `order_id`, `grace_ends_at`, waiver fields). CHECK: amount and charge never above the cap.
- `shared_booking_notices` (reminders and notices; unique `dedupe_key`).
- Writers: `services/shared-bookings/settlement.ts` (`openSettlement`, `attemptCharge`, `reconcileSettlement`, `startSettlementPayment`, `waiveSharedBookingBalance`, `recordDeskSharePayment`, `removeSharedBookingPlayer`, `nudgeUnpaidPlayers`); `court-checkout.ts` (terms at checkout); SQL `duna_project_order_payment`; `workflows.ts` `projectSucceededOrderPayment` → `afterSharedBookingPayment`.
- Readers: `services/shared-bookings/status.ts`; `terms.ts` `assertNoBalanceOwed`.

## States

| State           | Meaning                                                                    |
| --------------- | -------------------------------------------------------------------------- |
| (none)          | before the deadline, or a booking without terms                            |
| charging        | unpaid shares fixed; the owner's automatic charge is being attempted       |
| charged         | the owner paid them (automatically or with Pay now)                        |
| nothing-due     | every share had been paid                                                  |
| action-required | every saved card failed or needs the owner; until `grace_ends_at`          |
| owed            | grace passed: a balance owed that blocks the owner's bookings at that club |
| cleared         | the covered players paid it all late; the owner owes nothing               |
| waived          | staff waived it, with a reason                                             |

## Transitions

| From                   | Event                    | Guard                                                | To                                  | Side effects                                                          |
| ---------------------- | ------------------------ | ---------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------- |
| (none)                 | deadline (job)           | booking `confirmed`, terms exist, no settlement      | charging / nothing-due              | covered shares fixed under the booking row lock; order written; audit |
| charging               | card charged             | amount ≤ cap; keyed by booking, card, amount         | charged                             | order projected; booking funded; owner and covered players told       |
| charging               | all cards fail           |                                                      | action-required                     | grace starts; owner told with Pay now                                 |
| action-required / owed | owner pays now           | earlier attempt voided first                         | charged                             | as above                                                              |
| action-required        | grace passes             | order unpaid                                         | owed                                | owner told; bookings at that club blocked                             |
| action-required / owed | covered player pays      | order unpaid                                         | same, lower amount; cleared at zero | order cancelled when cleared                                          |
| action-required / owed | staff waive              | `payments:write`, reason, no payment in flight       | waived                              | order cancelled; audit with actor; owner told                         |
| charged                | covered player pays late | within `late_pay_until`; owner's net charge > unpaid | charged                             | that share refunded to the owner, keyed by the share; owner told      |

## Invariants

1. Nothing is asked or taken above the cap (code and DB CHECK). TLC `WithinCap`.
2. At most one automatic charge per booking (idempotency key). TLC `AtMostOneCharge`.
3. Nothing is charged before the deadline. TLC `NoChargeBeforeDeadline`.
4. Refunds only for covered shares paid late, once each; the owner's net charge ends equal to the unpaid shares. TLC `RefundsExact`, `RefundsSettle`.
5. A booking without terms is never settled. TLC `LegacyNeverCharged`; test "never charges the owner of a split booking made before this rule".
6. A charge the processor took is always recorded. TLC `ChargeRecorded`; tests "a crash after the processor charged…", "the processor's event arriving before the job…".

## Timeouts and jobs

`/api/cron/shared-bookings` every 5 minutes: settlement, open-match courts, join-request expiry, owner summaries, notice delivery. Deadline = end + 2 h; grace = club setting (48 h); late window = 7 days.

## Gaps and risks noticed

1. The off-session charge needs a real processor to prove authentication-required behaviour end to end; tests fake the processor.
2. Sales tax is added on top of the cap (stated in the consent). Owner to confirm.
3. `charging` is retried every run while the processor errors (not declines); no back-off beyond the 5 minute cadence.
