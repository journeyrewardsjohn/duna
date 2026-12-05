# Waivers and agreements

**Kind today:** implicit (a person's waiver state is never stored; each reader derives it from executions, versions and dates, and the readers use different rules). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing                | Where                                                                                                                                                                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document             | `waiver_documents.status` (`draft`, `active`, `archived`; CHECK), `current_version_id`, `archived_at`. `packages/db/src/schema.ts`                                                                                                                        |
| Version              | `waiver_versions` (`version` integer, unique per document; `content_hash`; `signature_validity_days`; `requires_parent_for_minors`; a player-acknowledgement age)                                                                                         |
| Where it is required | `waiver_assignments` (`scope` in `all-members`, `booking`, `catalog-item`; `required`)                                                                                                                                                                    |
| Signature            | `waiver_executions` (`waiver_document_id`, `waiver_version_id`, `subject_person_id`, `signer_role` in `adult-player`, `parent-or-guardian`, `player-acknowledgement`; `occurred_at`, `expires_at`). Indexes only; **no unique constraint**                |
| Platform agreements  | `packages/db/src/schema/legal.ts` `legal_document_versions`; `consents` with `accepted_as` and `surface` (`packages/db/src/schema.ts`); used by `organization-onboarding.ts`, `account-deletion.ts`, `contracts/legal.ts` (`routers/legal.ts` not traced) |
| Create / revise      | `packages/api/src/waiver-service.ts` `createWaiver` (new document, or a new version of an existing one; always sets `status = 'active'`)                                                                                                                  |
| Sign                 | `waiver-service.ts` `executeWaiver`                                                                                                                                                                                                                       |
| Requirements         | `waiver-service.ts` `loadWaiverRequirements` (mounted in `router.ts`), `activeWaiverExecutionExists`                                                                                                                                                      |
| Receipt              | `packages/api/src/waiver-receipt.ts` `createWaiverReceiptPdf`                                                                                                                                                                                             |
| Readers              | `services/check-in/candidates.ts` (`waiverBlocker`); `services/people/documents.ts` (status per person); `loadWaiverWorkspace` (HQ)                                                                                                                       |
| Signing page         | `/waivers/complete?organizationId=…&waiverDocumentId=…&subjectPersonId=…` (web)                                                                                                                                                                           |

## States

For one (person, waiver document), as `services/people/documents.ts` derives it:

| State        | Meaning                                                  | Data                                                                        |
| ------------ | -------------------------------------------------------- | --------------------------------------------------------------------------- |
| not required | No required assignment applies                           | no matching `waiver_assignments` row                                        |
| `missing`    | Required, never signed                                   | no execution                                                                |
| `signed`     | Latest signature is of the current version and unexpired | execution with `waiver_version_id = current_version_id`, `expires_at > now` |
| `superseded` | Signed an older version                                  | latest execution's version is not the current one                           |
| `expired`    | Signature has run out                                    | `expires_at <= now`                                                         |

For a junior, "signed" additionally needs roles: `executeWaiver` computes the required set (parent-or-guardian, plus the teen's own acknowledgement where the version asks for it).

Document: `active` (the only value written), `draft` and `archived` (in the CHECK; `archived` is read in `documents.ts`; no writer found).

## Events

| Event                       | Source                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| Create a waiver             | staff                                                                                            |
| Publish a new version       | staff                                                                                            |
| Assign / require            | staff (part of `createWaiver`)                                                                   |
| Sign                        | adult player; guardian; teen acknowledging                                                       |
| Signature validity runs out | time                                                                                             |
| Request a signature         | staff (`requestSignature` saves a message draft; see `messaging-consent-and-confirmed-sends.md`) |

## Transitions

| From                                 | Event                 | Guard                                                                                                                 | To                                                   | Side effects                                                                                                  |
| ------------------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| not required                         | assign                |                                                                                                                       | `missing`                                            | assignments inserted in the same transaction as the version                                                   |
| `missing` / `superseded` / `expired` | sign (adult)          | document `active` with a current version; every required section acknowledged                                         | `signed`                                             | execution row, `expires_at = now + signature_validity_days`; audit; receipt email attempted (failure ignored) |
| `missing` (junior)                   | guardian signs        | guardianship `review_status = 'verified'`                                                                             | `signed` (or waiting for the teen's acknowledgement) | as above, `signer_role = 'parent-or-guardian'`                                                                |
| `missing` (teen)                     | teen acknowledges     | version allows it at their age; if `requires_parent_for_minors`, an unexpired parent signature of this version exists | `signed`                                             | `signer_role = 'player-acknowledgement'`                                                                      |
| `signed`                             | new version published |                                                                                                                       | `superseded`                                         | audit says "active signers must assent to this version"                                                       |
| `signed`                             | time                  | `expires_at <= now`                                                                                                   | `expired`                                            | none                                                                                                          |

## Who may cause each transition

| Role              | May                                                                 |
| ----------------- | ------------------------------------------------------------------- |
| Manager, owner    | create, revise, assign (scope not traced)                           |
| Adult player      | sign for themselves                                                 |
| Verified guardian | sign for a junior                                                   |
| Teen              | acknowledge, where the version allows                               |
| Front desk        | show the signing QR at check-in; override the blocker with a reason |
| Webhook, cron     | none                                                                |

## Invariants

1. A version is immutable; a change makes a new version number. Code (`createWaiver`) and the unique `(document, version)` index.
2. A signature names the exact version signed. Schema (`waiver_version_id` not null).
3. A minor's waiver needs a verified guardian unless the version lets the player acknowledge alone. Code (`executeWaiver`).
4. One signing action produces one execution. **Not enforced** (gap 4).
5. "Signed" means the current version. **Only in `documents.ts` and inside `executeWaiver`**; `activeWaiverExecutionExists` accepts any unexpired version (gap 1); check-in follows the current version and signer roles since the G7 fix.

## Terminal states

None per person (a signature always expires or can be superseded). Executions are append-only evidence.

## Timeouts and background jobs

| What               | Value                                                  | Where           |
| ------------------ | ------------------------------------------------------ | --------------- |
| Signature validity | `waiver_versions.signature_validity_days`, per version | `executeWaiver` |
| Expiry reminder    | none found                                             |                 |

No cron; expiry is read-time.

## What the user sees

| State      | Player web         | Player native                              | HQ                                                                        | Pro              |
| ---------- | ------------------ | ------------------------------------------ | ------------------------------------------------------------------------- | ---------------- |
| missing    | signing page       | arrival sheet step "Sign" (in-app browser) | People › Documents "missing"; check-in card "Waiver not signed" with a QR | blocker in words |
| signed     | receipt by email   | step done                                  | "signed", by whom, when, expiry                                           | none             |
| superseded | not traced         | **not a blocker at check-in**              | "superseded" in Documents; **no blocker at check-in**                     | none             |
| expired    | signing page again | step "Sign"                                | "expired"; blocker at check-in                                            | blocker          |

## Interactions with other machines

| Other machine      | Direction | Where                                                                   | One transaction? |
| ------------------ | --------- | ----------------------------------------------------------------------- | ---------------- |
| Check-in           | read      | `loadCheckInCandidates` `waiverBlocker`                                 | no               |
| Guardian links     | read      | `executeWaiver`, `loadWaiverRequirements`                               | no               |
| Booking / checkout | read      | `loadWaiverRequirements` (how checkout enforces it was not traced)      | n/a              |
| Messaging          | draft     | `requestSignature` → `saveMessageDraft`                                 | no               |
| Email              | send      | receipt after signing (`idempotencyKey: waiver-receipt-<execution id>`) | no               |

## If implicit: the explicit machine it should be

One function `waiverStateFor(person, document, now)` returning `not-required | missing | partially-signed (junior) | signed | superseded | expired`, used by every reader. Today the pieces are: `waiver_documents.status` and `current_version_id` (set in `createWaiver`); `waiver_executions.expires_at`, `waiver_version_id`, `signer_role` (set in `executeWaiver`); read with three different rules in `services/people/documents.ts`, `services/check-in/candidates.ts` and `waiver-service.ts` `activeWaiverExecutionExists`.

## Gaps and risks noticed

1. **Fixed at check-in (G7).** `loadCheckInCandidates` counts only executions of the current version, by every signer `requiredWaiverSigners` (now shared, `waiver-service.ts`) names for the person. `activeWaiverExecutionExists` (no caller found) still accepts any version. Test: `check-in.integration.test.ts` "G7: …". Was: **A new version does not block anyone at the door.** `loadCheckInCandidates` and `activeWaiverExecutionExists` treat any unexpired execution of the document as signed, whatever the version. The audit text for a revision says signers "must assent to this version"; People shows "superseded"; check-in lets them in. Severity: wrong result (legal exposure). Confirmed in code.
2. **Fixed at check-in (G7), as gap 1.** Was: **A junior with only half the signatures passes check-in.** The same query ignores `signer_role`: a teen's own acknowledgement without the parent's signature (or the reverse) counts as signed at the desk. Severity: wrong result. Confirmed in code (check-in side); whether `executeWaiver` can record the teen's part first depends on `requires_parent_for_minors`.
3. **`draft` and `archived` are never written.** `createWaiver` always sets `active`; there is no way to retire a waiver, so an obsolete required waiver blocks check-in until its assignment is removed (assignment removal was not traced). Severity: stuck user. Confirmed (no writer found).
4. **Signing is not idempotent.** `executeWaiver` inserts without a key or unique constraint; a double tap records two executions and sends one receipt per execution id. Severity: confusing (duplicate evidence). Confirmed in code.
5. **The signing link carries the subject's person id in the URL** (`subjectPersonId` in the check-in blocker's `url`). Authority is checked on the server, but the id is exposed in a QR on a desk screen. Severity: privacy, low. Confirmed in code.
6. **No reminder before expiry and no notice on a new version.** People find out at the door. Severity: confusing. Confirmed (no job found).
7. **A guardian's signature stays valid after the link is rejected or the junior turns 18.** Executions are never invalidated by guardianship changes. Severity: wrong result. Possible, not confirmed.
8. **Platform agreements (`legal_document_versions`, `consents`) were not traced** beyond locating them. Not found: where a new terms version forces re-acceptance.
