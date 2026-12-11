# Duna state machines

An inventory of every lifecycle in Duna (explicit and implicit), the formal models of the risky ones, and the ranked list of what is wrong. Written 1 December 2026 against `origin/main` at `72a5bcfd`. Documentation only: no product code changed.

- **Inventory:** one file per machine, in `money/`, `competition/` and `identity/` (41 files).
- **Formal models:** `tla/` holds thirteen TLA+ modules, 87 TLC checks, a script that reruns them and `tla/RESULTS.md` with the result of every check.
- **Findings:** [`FINDINGS.md`](FINDINGS.md), ranked, each one checked against the code.

## How to read a machine file

Every file has the same sections: where it lives, states, events, transitions (from, event, guard, to, side effects), who may cause each transition, invariants, terminal states, timeouts and background jobs, what the user sees on each surface, interactions with other machines, the explicit machine it should be (when it is implicit today, with the exact code paths that set or read each scattered field), and gaps.

"Kind" means: **explicit** = one status column or reducer is the state; **implicit** = the state is inferred from several fields, timestamps or another system's state; **mixed** = a status column exists but the real lifecycle also depends on other fields.

## The inventory

41 machines: 8 explicit, 7 implicit, 26 mixed.

### Money and membership (`money/`)

| Machine                                                                           | Kind     | Modelled in TLA+                                                            |
| --------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------- |
| [Orders and payments](money/orders-and-payments.md)                               | mixed    | `CheckoutHosted`, `CheckoutBundle`                                          |
| [Held purchases (bought with a required membership)](money/held-purchases.md)     | implicit | `CheckoutBundle`                                                            |
| [Credits, credit holds and wallets](money/credit-holds-and-wallets.md)            | mixed    | `CheckoutBundle` (credits held in a bundle only)                            |
| [Payment plans](money/payment-plans.md)                                           | explicit | no                                                                          |
| [Refunds](money/refunds.md)                                                       | mixed    | partly (`CheckoutHosted`: automatic refund of money that cannot be applied) |
| [Club memberships and subscriptions](money/club-memberships-and-subscriptions.md) | implicit | partly (`Premium`: the same unordered subscription events)                  |
| [Duna Premium entitlement](money/duna-premium-entitlement.md)                     | mixed    | `Premium`                                                                   |
| [Organisation billing](money/organization-billing.md)                             | implicit | no                                                                          |
| [Duna Pay set-up and payouts](money/duna-pay-onboarding.md)                       | mixed    | no                                                                          |
| [Shared booking settlement](money/shared-booking-settlement.md)                   | explicit | `SplitSettlement`                                                           |
| [Bookings and court holds](money/bookings-and-court-holds.md)                     | mixed    | `CheckoutHosted` (hold lapse only)                                          |
| [Native purchase flow (client)](money/native-purchase-flow-client.md)             | mixed    | no                                                                          |

Money visibility (`packages/api/src/money-visibility.ts`) is a server-side redaction gate, not a lifecycle, so it has no file.

### Competition and live (`competition/`)

| Machine                                                                                                | Kind     | Modelled in TLA+                       |
| ------------------------------------------------------------------------------------------------------ | -------- | -------------------------------------- |
| [Event lifecycle](competition/event-lifecycle.md)                                                      | implicit | `Event`                                |
| [League season lifecycle](competition/league-seasons.md)                                               | explicit | none                                   |
| [Sessions and offerings](competition/sessions-and-offerings.md)                                        | mixed    | `Session`                              |
| [Waitlist and promotion](competition/waitlist-and-promotion.md)                                        | mixed    | `Session` (catalog waitlist only)      |
| [Registrations, teams and invitations](competition/registrations-teams-invitations.md)                 | mixed    | `Event` (entries only)                 |
| [Pickups](competition/pickups.md)                                                                      | mixed    | `OpenMatchCourt` (court hold only)     |
| [Matches](competition/matches.md)                                                                      | mixed    | `Scoring`, `Bracket`                   |
| [Scorekeeper turn](competition/scorekeeper-turn.md)                                                    | explicit | `Scoring`                              |
| [Result confirmation and corrections](competition/result-confirmation-and-corrections.md)              | implicit | `Bracket`                              |
| [Courts and the queue](competition/courts-and-queue.md)                                                | implicit | no                                     |
| [Streams](competition/streams.md)                                                                      | mixed    | `Streams`                              |
| [Video uploads and visibility](competition/video-uploads-and-visibility.md)                            | mixed    | `Streams` (gate and provider webhooks) |
| [Score sheet, offline queue, Watch, capture (client)](competition/score-sheet-offline-queue-client.md) | mixed    | `Scoring` (queue only)                 |
| [Prediction markets](competition/prediction-markets.md)                                                | mixed    | no                                     |

### Identity, messaging, media and devices (`identity/`)

| Machine                                                                                           | Kind     | Modelled in TLA+                    |
| ------------------------------------------------------------------------------------------------- | -------- | ----------------------------------- |
| [Check-in](identity/check-in.md)                                                                  | mixed    | `CheckIn`                           |
| [Attendance](identity/attendance.md)                                                              | mixed    | `CheckIn` (session attendance only) |
| [Arrival and ETA](identity/arrival-and-eta.md)                                                    | mixed    | `Arrival`                           |
| [Tickets](identity/tickets.md)                                                                    | explicit | no                                  |
| [Person and account](identity/person-and-account.md)                                              | mixed    | no                                  |
| [Organisation membership and staff invitations](identity/org-membership-and-staff-invitations.md) | mixed    | no                                  |
| [Guardian links and junior consent](identity/guardian-links-and-junior-consent.md)                | mixed    | no                                  |
| [Waivers and agreements](identity/waivers-and-agreements.md)                                      | implicit | no                                  |
| [Messaging threads and delivery](identity/messaging-threads-and-delivery.md)                      | explicit | no                                  |
| [Messaging consent and confirmed sends](identity/messaging-consent-and-confirmed-sends.md)        | mixed    | no                                  |
| [Ask Duna proposals](identity/ask-duna-proposals.md)                                              | explicit | no                                  |
| [Organisation onboarding and set-up](identity/organization-onboarding-and-setup.md)               | mixed    | no                                  |
| [Feature flags](identity/feature-flags.md)                                                        | explicit | no                                  |
| [Member card background jobs](identity/member-card-background-jobs.md)                            | explicit | no                                  |
| [Website provisioning](identity/website-provisioning.md)                                          | mixed    | no                                  |
| [Training content](identity/training-content.md)                                                  | explicit | no                                  |
| [Health connection](identity/health-connection.md)                                                | mixed    | no                                  |

## Where machines touch

Each machine file lists its own interactions with the function where they meet and whether that is one transaction. The ones that matter most:

| Machines                                                                     | Where they meet                                                                                                                            | One transaction?                                                                                                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Order ↔ held purchase ↔ membership ↔ credits                                 | `catalog-checkout.ts` `settleMembershipFollowOnOrders`, `releaseHeldCatalogOrder`; `native-checkout.ts` `expireAbandonedCheckouts`         | No. Modelled in `CheckoutBundle`.                                                                                                                        |
| Order ↔ registration / court booking / ticket                                | SQL `duna_project_order_payment`; `workflows.ts` `releaseUnpaidOrder`                                                                      | Paying: yes. Ending: one batch, but with no status guard from webhooks. Modelled in `CheckoutHosted`.                                                    |
| Order ↔ payment plan                                                         | `payment-schedules.ts` `recordInstallmentPayment`; `workflows.ts` `applyCatalogInstallmentInvoice`                                         | No.                                                                                                                                                      |
| Order ↔ refund ↔ credits / registration                                      | `catalog-service.ts` `refundOrganizationOrder`; `money-service.ts` `synchronizeMoneyRefund`                                                | No: the processor refund is issued first.                                                                                                                |
| Premium ↔ Apple ↔ web subscription                                           | `membership.ts` `getDunaPlusEntitlement`; `services/premium-iap/index.ts` `storeAppleState`; `workflows.ts` `synchronizeMembership`        | Apple: yes. Web: no ordering guard. Modelled in `Premium`.                                                                                               |
| Match ↔ scorekeeper turn ↔ offline queue                                     | `services/live/scorekeeper.ts` `claimScoring`, `scorekeeperGate`; `match-service.ts` `appendMatchEvents`                                   | Claim: yes. Sending points: no. Modelled in `Scoring`.                                                                                                   |
| Match result ↔ correction ↔ bracket advancement ↔ rating ↔ prediction market | `services/live/corrections.ts` `applyCorrection`; `services/live/advance.ts` `writeResolution`; `services/live/hooks.ts`                   | Correction: yes, under the division lock, which a scoring claim does not take. Rating and markets: after the commit, best effort. Modelled in `Bracket`. |
| Event ↔ match ↔ scorekeeper ↔ prize awards                                   | `services/live/finish.ts` `finishEvent`, `confirmResults`, `reopenResults`; `services/live/prizes.ts`                                      | Each is one transaction under the session lock; the claim uses the match lock. Modelled in `Event`.                                                      |
| Registration ↔ payment ↔ waitlist                                            | `services/participation/engine.ts` `claimOccurrencePlace`; `services/participation/waitlist.ts` `offerOpenPlaces`                          | The claim: yes. The offer run: no. Modelled in `Session`.                                                                                                |
| Session ↔ minimum-players decision ↔ refunds                                 | `catalog-participation.ts` `evaluateCatalogSessionParticipation`                                                                           | No. Modelled in `Session`.                                                                                                                               |
| Stream ↔ video ↔ visibility gate ↔ Premium                                   | `services/live/stream-rules.ts` `publicStreams`; `video-link-gate.ts` `videoLinksBarredFromPublic`; `video-service.ts` `loadVideoPlayback` | Read-time rules, applied differently per reader. Modelled in `Streams`.                                                                                  |
| Check-in ↔ attendance ↔ registration ↔ order ↔ waiver                        | `services/check-in/index.ts` `confirmCheckIn`, `recordArrival`; `people-service.ts` `recordSessionAttendance`                              | No: three commits. Modelled in `CheckIn`.                                                                                                                |
| Arrival ↔ check-in ↔ location switches                                       | `services/arrival/index.ts` `setLocationPreference`, `reportArrivalEta`; `selfCheckIn`                                                     | No. Modelled in `Arrival`.                                                                                                                               |

## What was model-checked

See [`tla/README.md`](tla/README.md) for each model's variables, actors, properties and bounds, and [`tla/RESULTS.md`](tla/RESULTS.md) for the 77 results. In short: each module models the code **as built** and has switches for the smallest fixes. The as-built configurations that fail are the findings; the "fixed" configurations switch the fixes on and pass. Rerun with `make -C docs/state-machines/tla check`.

## Honest coverage

- **Inventoried but not modelled:** payment plans, refunds as a whole, club memberships beyond event ordering, organisation billing, Duna Pay set-up and payouts, the client purchase flow, pickups, courts and the queue, prediction markets, tickets, person and account, staff invitations, guardian links, waivers, messaging (both files), Ask Duna proposals, set-up, feature flags, card background jobs, website provisioning, training content, health connection.
- **Not inventoried** (named by the inventory, not traced): `packages/api/src/services/pay/**` (obligations, tranches, reserves, dispute cases, recoveries), `operator-payments.ts` card-present collection, team pay and staff payouts, website credit reserve / settle / release, platform agreements, the `queue_status` operations queue, households (the router is not built), free agents (not built), Watch pairing (no phone-side state exists), `apps/player/video-studio.tsx` and the capture modules beyond their enums.
- **"What the user sees"** cells marked "not traced" or "not inspected" were not verified screen by screen; most HQ and Pro cells are in that state.
- **The models are small.** Two devices, two or three people, one bundle, one bracket of three matches, one camera. Bounds and their meaning are listed per model in `tla/README.md`. A passing "fixed" configuration shows the fix removes the modelled trace, not that the real change is correct.
- **Nothing was executed against the product.** Every "confirmed in code" means confirmed by reading the code at `72a5bcfd`; no test, database or provider was touched.
