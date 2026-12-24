# Tickets and admission scanning

**Kind today:** explicit (`ticket_status` enum, a pure decision function, and a database function that scans under a row lock). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing                | Where                                                                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Status               | `tickets.status`, enum `ticket_status`: `held`, `issued`, `transferred`, `scanned`, `void`, `refunded`. `packages/db/src/schema.ts`                                                                    |
| Holder's name        | `tickets.holder_name`, `holder_person_id`: who the buyer said each ticket is for (`ticket_types.attendee_names`; `docs/product/attendees.md`). A label: the owner, and every transition, are unchanged |
| Scan facts           | `tickets.scanned_at`, `scanned_by_person_id`, `scanned_device_id`; `ticket_scan_events` (unique `ticket_scan_event_device_dedupe`)                                                                     |
| Scan decision (pure) | `packages/core/src/ticketing.ts` `scanTicket`                                                                                                                                                          |
| Scan (connected)     | `packages/api/src/commerce.ts` `scanTicketConnected` → SQL function `duna_scan_ticket` (`packages/db/drizzle/0007_chubby_stick.sql`; `SELECT … FOR UPDATE`)                                            |
| Hold                 | `packages/api/src/commerce.ts` (ticket hold, `status: "held"`), `money-service.ts`                                                                                                                     |
| Issue                | `packages/api/src/checkout.ts` (paid order → `issued`; approval-required types stay `held` until approved)                                                                                             |
| Void                 | `packages/api/src/checkout.ts` (failed finalisation), `packages/api/src/workflows.ts` (unpaid order ended), `services/live/prizes.ts`                                                                  |
| Refund               | `packages/api/src/catalog-service.ts`, `event-operations-service.ts`                                                                                                                                   |
| Credential           | `packages/core/src/admission.ts` `encodeAdmissionCredential` / `parseAdmissionCredential` (`duna:admission:v1:<kind>:<token>`; kinds `player-registration`, `fan-ticket`)                              |
| Passes shown         | `packages/api/src/admission-service.ts` `loadPlayerAdmissionPasses`, `loadTournamentAdmissionPassById`, `verifyWalletPassDownloadToken`                                                                |
| Registration scan    | `packages/api/src/people-service.ts` `scanPlayerRegistration` (a registration, not a ticket)                                                                                                           |
| Scanner input        | `packages/core/src/scan-capture.ts` `createScanCapture` (keyboard-wedge capture, 50 ms between characters)                                                                                             |
| Wallet file          | `packages/core/src/wallet-pass.ts` `buildTournamentWalletPassDefinition`, `buildMemberWalletPassDefinition`                                                                                            |

## States

| State         | Meaning                                                                 | Data                                   |
| ------------- | ----------------------------------------------------------------------- | -------------------------------------- |
| `held`        | Reserved during checkout, or paid and awaiting the organiser's approval | `status = 'held'`                      |
| `issued`      | Valid for entry                                                         | `status = 'issued'`                    |
| `transferred` | Valid, owned by someone else                                            | **no writer found**                    |
| `scanned`     | Used                                                                    | `status = 'scanned'`, scan columns set |
| `void`        | Cancelled before use                                                    | `status = 'void'`                      |
| `refunded`    | Money returned                                                          | `status = 'refunded'`                  |

## Events

| Event                           | Source                          |
| ------------------------------- | ------------------------------- |
| Start checkout                  | user                            |
| Payment succeeded               | webhook / checkout finalisation |
| Organiser approves a request    | staff                           |
| Scan (online or queued offline) | staff (Pro scanner)             |
| Unpaid order ended              | cron (workflow)                 |
| Refund                          | staff                           |

## Transitions

| From                     | Event                                    | Guard                                                      | To                                       | Side effects                                 |
| ------------------------ | ---------------------------------------- | ---------------------------------------------------------- | ---------------------------------------- | -------------------------------------------- |
| (none)                   | start checkout                           | capacity counts `held`, `issued`, `transferred`, `scanned` | `held`                                   | order created                                |
| `held`                   | paid                                     | type does not need approval                                | `issued`                                 |                                              |
| `held`                   | approve                                  | order `paid`, type `approvalRequired`                      | `issued`                                 |                                              |
| `held`                   | order ended unpaid / finalisation failed |                                                            | `void`                                   | registrations and pickup spots cancelled too |
| `issued` / `transferred` | scan                                     | ticket belongs to the scanner's club                       | `scanned`                                | scan event row; scan columns                 |
| `scanned`                | scan                                     |                                                            | `scanned` (duplicate, `already-scanned`) | scan event row                               |
| `held`                   | scan                                     |                                                            | `held` (`not-issued`)                    | scan event row                               |
| `void` / `refunded`      | scan                                     |                                                            | unchanged (refused)                      | scan event row                               |
| `issued` / `scanned`     | refund                                   | not traced per path                                        | `refunded`                               | money machines                               |

## Who may cause each transition

| Role                      | May                                        |
| ------------------------- | ------------------------------------------ |
| Buyer                     | hold, pay                                  |
| Staff with the scan scope | scan (scope not traced to the router line) |
| Staff who manage events   | approve, refund                            |
| Webhook / checkout        | issue                                      |
| Cron                      | void an unpaid order's tickets             |

## Invariants

1. A ticket token is unique. DB unique.
2. A ticket is admitted at most once: the scan locks the row and only `issued` / `transferred` become `scanned`. DB function.
3. The same device sending the same scan twice gets the first answer. DB unique index on the scan event.
4. A scan from another club is refused (`ticket_wrong_organization`). DB function.
5. Capacity counts held and live tickets. Code (`checkout.ts`).

## Terminal states

`scanned`, `void`, `refunded` (a refund after a scan was not traced).

## Timeouts and background jobs

Hold expiry is the order's (checkout cleanup: `apps/web/app/api/cron/checkout-cleanup`, and `workflows.ts` ending unpaid orders). The exact hold duration belongs to the money area; not traced here.

## What the user sees

| State               | Player web                                              | Player native                             | HQ                | Pro                                         |
| ------------------- | ------------------------------------------------------- | ----------------------------------------- | ----------------- | ------------------------------------------- |
| `held`              | checkout in progress / "awaiting approval" (not traced) | same                                      | approval queue    | scan answer "not issued · no entry granted" |
| `issued`            | pass with QR                                            | pass with QR; wallet file when configured | attendee list     | accepted                                    |
| `transferred`       | none (never written)                                    | none                                      | none              | accepted if it existed                      |
| `scanned`           | pass listed, `usable: false`                            | same                                      | attendee marked   | "already scanned"                           |
| `void` / `refunded` | not listed                                              | not listed                                | shown as refunded | refused                                     |

## Interactions with other machines

| Other machine     | Direction          | Where                                                                                             | One transaction? |
| ----------------- | ------------------ | ------------------------------------------------------------------------------------------------- | ---------------- |
| Orders / payments | driven by          | `checkout.ts`, `workflows.ts`                                                                     | area: money      |
| Registrations     | sibling credential | `scanPlayerRegistration`, `admission-service.ts`                                                  | no               |
| Member check-in   | separate           | `docs/product/check-in.md`: "Registration codes and spectator tickets are unchanged"              | n/a              |
| Wallet passes     | reads              | `admission-service.ts` (`walletStatus: "configuration-required"` until a pass certificate exists) | n/a              |

## If implicit: the explicit machine it should be

Already explicit. The one implicit part is "awaiting approval", which is `held` + order `paid` + `ticket_types.approval_required`; it deserves its own status.

## Gaps and risks noticed

1. **`transferred` is never written.** The enum, capacity counts, the scan function and the pass reader all handle it; no code sets it. Transfer is not built. Severity: dead state. Confirmed (no writer found in `packages/api/src`).
2. **`held` means two things**: a short checkout hold and a paid request waiting for approval. A paid buyer whose request is never approved has a `held` ticket with no timeout found. Severity: stuck user (money taken, no ticket). Possible, not confirmed (no expiry for the paid-and-held case was found).
3. **Pure function and database function can drift.** `scanTicket` (core) and `duna_scan_ticket` (SQL) both encode the rule; only the SQL one runs when connected. Severity: wrong result if one is edited alone. Confirmed in code.
4. **A scanned ticket's pass is still listed but unusable**, with no "used at" time shown (not traced in the clients). Severity: confusing. Possible, not confirmed.
5. **Two unrelated QR credentials at the gate.** `duna:admission:v1:` (registration or ticket) and the member pass `DP1…` go to different procedures; the Pro screen must tell them apart (`apps/pro/src/features/checkin/scan-model.ts`, not traced in full). Severity: confusing. Possible, not confirmed.
