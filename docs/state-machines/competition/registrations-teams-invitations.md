# Event registrations, teams and invitations

**Kind today:** mixed (three explicit status columns that must agree, plus a JSON roster). **Area:** competition. **Modelled in TLA+:** see README

Note: `docs/product/team.md` is about the club's **staff** team (availability, coverage, pay), not tournament teams. Tournament teams are described in `docs/TOURNAMENTS.md` and `docs/product/duna-live.md`.

## Where it lives

| Thing              | Data                                                                                                                                                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registration       | `registrations.status` (`registration_status`: invited, pending, confirmed, waitlisted, cancelled, refunded, checked-in), `order_id`, `hold_expires_at`, `eligibility_decision`, `checked_in_at`, `overridden_by_person_id`                                                                   |
| Team entry         | `team_entries.status` (assembling, ready, confirmed, cancelled, expired), `selection_status` (pending, confirmed, waitlisted, withdrawn), `selection_locked`, `seed`, `payment_mode` (self, team), `claim_token`, `claim_expires_at`, `roster_locked_at`, `team_id`, `team_name`, `positions` |
| Roster slot        | `team_entries.roster[]` JSON: `status` (selected, invited, claimed), `paidAt`, `orderId`, `deliveryStatus` (queued, sent, failed)                                                                                                                                                             |
| Team               | `teams`, `team_members` (created when a team is confirmed)                                                                                                                                                                                                                                    |
| Guest invitation   | `organization_invitations.status` (pending, claimed, expired, cancelled), `event_session_id`, `expires_at`                                                                                                                                                                                    |
| Text invitations   | `invite_sms_messages` rows: `status` (previewed, blocked, sending, sent, delivered, failed, not-configured), `blockReason` (`packages/db/src/schema/invites.ts`)                                                                                                                              |
| Share links        | participation invites `/i/<code>` (`services/participation/invites.ts`)                                                                                                                                                                                                                       |
| Members-only entry | `live_entry_access`, `live_entry_exceptions` (`schema/live.ts`)                                                                                                                                                                                                                               |

Writers: SQL `duna_hold_session_registration`; `checkout.ts` `startEventCheckout`, `reconcileTeamEntryPayment`, `claimTeamEntry`, `updateTeamEntryRoster`, `buildTeamClaimSummary` (expires on read); `event-operations-service.ts` `reconcileDivisionSelection`, `setTeamSelection`, `refundEventRegistration`, `addEventPlayerEntry`, `addManualDivisionEntry`, `cancelEventWithRefunds`; `services/team-board/move.ts` `moveTeamPlayer`, `services/team-board/import.ts` `importTeamList` (rules: `docs/product/team-board.md`); `player-bookings.ts` `cancelPlayerBooking`; `attendance-service.ts` / `people-service.ts` (check-in); `services/invites/sms-invites.ts` `sendInviteSms`, `services/invites/webhook.ts` `receiveInviteSmsWebhook`. Eligibility: `packages/core/src/division-eligibility.ts` `evaluateDivisionCriteria`, `packages/api/src/division-eligibility.ts`, `services/live/entry-access.ts`.

## States

| Registration | Meaning                                                             |
| ------------ | ------------------------------------------------------------------- |
| pending      | checkout hold (order + `hold_expires_at`)                           |
| confirmed    | has a place                                                         |
| waitlisted   | event full, or team ranked outside the field                        |
| checked-in   | arrived                                                             |
| cancelled    | withdrawn, hold expired, or event cancelled                         |
| refunded     | cancelled and the money went back                                   |
| invited      | in the enum; **no writer found for registrations** (pickups use it) |

| Team entry (`status`) | Meaning                                                          |
| --------------------- | ---------------------------------------------------------------- |
| assembling            | captain entered; partner slots not all claimed and paid          |
| ready                 | every slot claimed and paid                                      |
| confirmed             | added by staff (`addEventPlayerEntry`, `addManualDivisionEntry`) |
| expired               | claim link ran out while assembling                              |
| cancelled             | withdrawn or event cancelled                                     |

`selection_status` is a second axis: pending (not fully paid or not ranked), confirmed (in the field, has a seed and a `teams` row), waitlisted, withdrawn.

## Events

| Event                                                                            | Source                                 |
| -------------------------------------------------------------------------------- | -------------------------------------- |
| start entry, pay, cancel                                                         | player, guardian                       |
| partner claims the team link                                                     | invited player                         |
| edit roster                                                                      | captain                                |
| payment succeeded / failed                                                       | payment webhook                        |
| hold expires                                                                     | next entry attempt; cleanup cron       |
| reconcile selection, confirm / waitlist by hand, expand field, refund, add entry | staff                                  |
| move a player to another team, swap two, add teams from a list                   | staff                                  |
| rating qualification at the close                                                | cron `event-operations` (every minute) |
| check in                                                                         | staff, kiosk                           |
| send text invitation; delivery receipt                                           | adult player; provider webhook         |

## Transitions

| From                             | Event                  | Guard                                                                                                                                            | To                                                                                 | Side effects                                                                                     |
| -------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| none                             | start entry            | status `published` / `registration-open`; not ended; `eligibility_decision.status = eligible` (division criteria, members-only rule); place free | reg pending + team assembling                                                      | order pending, hold 35 min, claim link 14 days                                                   |
| none                             | start entry (full)     | occupied ≥ capacity                                                                                                                              | reg waitlisted                                                                     | order cancelled                                                                                  |
| pending                          | payment succeeded      | webhook                                                                                                                                          | per `reconcileDivisionSelection`                                                   | roster slot `paidAt`; `refreshTeamEntryStatus`                                                   |
| pending                          | hold expires           | `hold_expires_at ≤ now`, noticed on the next entry attempt                                                                                       | cancelled                                                                          | order cancelled                                                                                  |
| assembling                       | partner claims         | link not cancelled / expired; partner passes the same eligibility check (`entryRole: teammate`)                                                  | assembling or ready                                                                | roster slot `claimed`; `reconcileDivisionSelection`                                              |
| assembling                       | link read after expiry | `claim_expires_at ≤ now`                                                                                                                         | expired                                                                            | written by a read (`buildTeamClaimSummary`)                                                      |
| ready (fully paid)               | reconcile              | ranked within `maximumTeams`, `promotable`                                                                                                       | selection confirmed, reg confirmed                                                 | `teams` + `team_members` created, seed                                                           |
| ready (fully paid)               | reconcile              | ranked outside                                                                                                                                   | selection waitlisted, reg waitlisted                                               |                                                                                                  |
| any selection                    | staff sets selection   | `setTeamSelection`                                                                                                                               | confirmed / waitlisted, locked                                                     | `selection_locked = true`                                                                        |
| pending / confirmed / waitlisted | player cancels         | session not started; in `self` pay mode no teammate has paid                                                                                     | reg cancelled, team cancelled                                                      | refund per the event's policy (rest of `cancelPlayerBooking`, not traced past the status writes) |
| confirmed                        | staff refunds          | `refundEventRegistration`                                                                                                                        | reg refunded (team back to assembling / selection pending when partially refunded) |                                                                                                  |
| any active                       | event cancelled        | `cancelEventWithRefunds`                                                                                                                         | cancelled, then refunded; team cancelled + withdrawn + locked                      |                                                                                                  |
| confirmed                        | check in               | staff                                                                                                                                            | checked-in                                                                         | `checked_in_at`                                                                                  |

## Who may cause each transition

| Role                    | May                                                                                           |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| Player (adult)          | enter, pay, claim a team link, cancel own entry, send text invitations                        |
| Guardian                | enter and cancel for a managed child                                                          |
| Captain (paying person) | edit the roster while registration is open                                                    |
| Front desk / manager    | add entries, confirm / waitlist by hand, check in, allow a non-member (`allowNonMemberEntry`) |
| Director / owner        | refunds, cancel with refunds                                                                  |
| Webhook                 | payment results; text delivery receipts                                                       |
| Cron                    | rating qualification, team back-fill                                                          |

## Invariants

1. One registration per person per session: DB `registration_session_person_unique`.
2. One registration per order: DB `registration_order_unique`.
3. Pending ⇒ order and hold present: DB check `registration_pending_hold_required`.
4. One team entry per registration; one entry per team: DB unique indexes.
5. `team_entries.status` and `selection_status` values: DB checks.
6. Registration status follows the team's selection (`confirmed` / `waitlisted` / `pending`): code only, in `reconcileDivisionSelection`.
7. Confirmed teams ≤ `maximumTeams`: code only (`planDivisionSelection`), not locked.
8. Eligibility is decided at entry and stored; it is re-checked for a claiming teammate, not when a rating or membership later changes.

- The roster is one JSON value, so every writer replaces it only if it is still the one it read (`teamUnchanged` in `checkout.ts`), or under the row lock (`moveTeamPlayer`). Model: `TeamMoves.tla`, findings F36 and F37.

## Terminal states

Registration: cancelled, refunded. Team entry: cancelled, expired. Invitation: claimed, expired, cancelled.

## Timeouts and background jobs

| Timer                   | Value                                                              | Where                                                    |
| ----------------------- | ------------------------------------------------------------------ | -------------------------------------------------------- |
| Entry checkout hold     | 35 min                                                             | `checkout.ts` (`holdExpiresAt`)                          |
| Team claim link         | 14 days (player entry); max(30 days, start + 24 h) for staff-added | `checkout.ts` ~1215; `event-operations-service.ts` ~4692 |
| Qualification reconcile | every minute, 200 divisions                                        | `apps/hq/app/api/cron/event-operations`                  |
| Text invitation         | provider receipts via webhook; no expiry of its own                | `services/invites/webhook.ts`                            |

## What the user sees

| State                  | Player web                                          | Player native  | HQ                                   | Pro        |
| ---------------------- | --------------------------------------------------- | -------------- | ------------------------------------ | ---------- |
| pending                | checkout (`components/checkout/checkout-panel.tsx`) | event checkout | "pending" in the division list       | not traced |
| assembling             | team claim page (`app/team/claim/[token]`)          | not traced     | roster with unpaid / unclaimed slots | not traced |
| confirmed / waitlisted | status on the event and in bookings                 | bookings       | division field and waitlist          | not traced |
| expired                | "This team invitation is no longer active."         | not traced     | not traced                           | none       |
| ineligible             | refusal sentence from `evaluateDivisionCriteria`    | same reasons   | override (`overridden_by_person_id`) | none       |

## Interactions with other machines

- Event lifecycle: entry only while published; `unpublishEvent` refuses when any active registration exists.
- Waitlist: see `waitlist-and-promotion.md` (B).
- Payments: webhook → `reconcileTeamEntryPayment` → `refreshTeamEntryStatus` → `reconcileDivisionSelection` (separate statements).
- Bracket: seeds come from `team_entries.seed`; nothing here touches matches.
- Prize pools: `prizes.ts` `divisionFeeBasis` reads paid entries.

## If implicit: the explicit machine it should be

One team-entry machine: `assembling → ready → selected(confirmed | waitlisted) → withdrawn | cancelled | expired`, with the registration status derived from it instead of written separately. Fields that must agree today and who writes them: `registrations.status` (`duna_hold_session_registration`, `reconcileDivisionSelection`, `cancelPlayerBooking`, `refundEventRegistration`, `cancelEventWithRefunds`, check-in services); `team_entries.status` (`checkout.ts` `claimTeamEntry` / `refreshTeamEntryStatus` / `buildTeamClaimSummary`, `cancelPlayerBooking`, `cancelEventWithRefunds`); `team_entries.selection_status` + `seed` + `team_id` (`reconcileDivisionSelection`, `setTeamSelection`); roster slot `status` / `paidAt` (`claimTeamEntry`, `reconcileTeamEntryPayment`, `updateTeamEntryRoster`).

## Gaps and risks noticed

1. **The roster is read-modify-written with no lock.** `claimTeamEntry` and `reconcileTeamEntryPayment` each load `roster`, change one slot and write the whole array. Scenario: a partner's payment webhook and another partner's claim land together; one overwrites the other, a paid slot loses `paidAt` and the team stays "assembling" though everyone paid. Money / stuck user. Possible, not confirmed.
2. **A withdrawal does not promote the next team.** `cancelPlayerBooking` sets the registration and team entry to cancelled and does not call `reconcileDivisionSelection`; the cron only reconciles rating-seeded divisions at the close and first-come divisions with an unassigned team. A waitlisted team stays waitlisted until staff reconcile. Stuck user. Confirmed in code.
3. **Withdrawal after the draw leaves the team in the bracket.** `cancelPlayerBooking` only requires the session not to have started; it does not touch `teams`, `team_members` or matches. The draw shows a team that withdrew. Wrong result. Confirmed in code.
4. **`expired` is written by a read.** `buildTeamClaimSummary` flips `assembling → expired` when someone opens the link; until then an expired entry still reads `assembling` to staff and to `planDivisionSelection`. Surfaces disagree. Confirmed in code.
5. **`registration_status.invited` has no registration writer**; `organization_invitations` guests are told at go-live but never become registrations automatically. Dead value for this table. Confirmed by search.
6. **No free-agent flow exists** (no table, no status, no screen found). The brief's "free agents" is not built.
7. **Eligibility is not re-checked.** A membership that lapses or a rating that moves after entry leaves `eligibility_decision` as stored; only members-only teams are re-held at reconcile (`entryAccess.held`). Wrong result. Possible, by design unclear.
8. **`team_entries.status = confirmed` is used only for staff-added entries**, while player-entered teams stop at `ready`; readers must treat both as complete. Confusing. Confirmed in code.
9. **Text invitations to a team link are not a kind**: `invite_sms_messages.invite_kind` covers match, court-booking, session, pickup, club; partner invitations use the roster's own `deliveryStatus`. Two delivery machines. Confirmed in code.
10. **`claimTeamEntry` falls back to "the first unclaimed slot"** when the claimer matches no invite target, so anyone with the link takes a named partner's slot. Wrong person on a team. Confirmed in code.
