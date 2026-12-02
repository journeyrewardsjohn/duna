# Ask Duna proposals (propose, review, execute)

**Kind today:** explicit (`ask_duna_actions.status` with conditional updates), with two derived states (expired, and uncertain-by-age) that are not stored. **Area:** identity. **Modelled in TLA+:** see README

The brief's names map as: proposed = `pending`; approved = `executing`; executed = `succeeded`; plus `failed`, `declined`, `uncertain`. There is no stored `expired`.

## Where it lives

| Thing                 | Where                                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Action                | `ask_duna_actions.status`: `pending`, `executing`, `succeeded`, `failed`, `declined`, `uncertain` (CHECK); `operation`, `input` (carries `idempotencyKey` = the action id), `summary`, `result`, `expires_at`. `packages/db/src/schema.ts` |
| Conversation          | `ask_duna_conversations` (`archived_at`)                                                                                                                                                                                                   |
| Kill switches         | `ask_duna_controls` row `global`: `enabled`, `mutationsEnabled` (both default true when no row)                                                                                                                                            |
| Save / claim / settle | `packages/api/src/ask-duna-store.ts` `saveAskDunaAction`, `claimAskDunaAction`, `settleAskDunaAction`, `presentAskDunaAction`, `listAskDunaActions`, `assertAskDunaEnabled`, `updateAskDunaControls`                                       |
| Propose / review      | `packages/api/src/ask-duna-tools.ts` `proposeAskDunaOperation`, `reviewAskDunaOperation`, `readAskDunaOperation`, `askDunaOperationCatalog`                                                                                                |
| Shapes and limits     | `packages/api/src/ask-duna-contracts.ts`                                                                                                                                                                                                   |
| What may be proposed  | `packages/api/src/ask-duna-capabilities.ts` (operation allow-list)                                                                                                                                                                         |
| Older draft path      | `agent_drafts` (`status` `proposed`, `confirmed`, `expired`; `risk_tier` enum `agent_risk_tier`: `read`, `propose`, `confirm-always`); `packages/api/src/risk.ts` `proposeAgentAction`, `confirmAgentAction`                               |
| Clients               | `apps/hq/components/ask-duna-workspace.tsx`, `apps/hq/components/admin/ask-duna-ops.tsx`, `apps/hq/agent/tools/change_results.ts`, `apps/hq/agent/instructions.md`                                                                         |

`agent_risk_tier` belongs to `agent_drafts`, not to `ask_duna_actions`: an Ask Duna action has no risk tier; every mutation is reviewed.

## States

| State       | Meaning                                                   | Data                                                                                     |
| ----------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `pending`   | Proposed, waiting for the person                          | `status = 'pending'`, `expires_at = created + 15 min`                                    |
| expired     | Nobody decided in time                                    | **derived**: `pending` and `expires_at <= now` (a claim then fails with `CONFLICT`)      |
| `declined`  | Person said no                                            |                                                                                          |
| `executing` | Person approved; the domain call is running               |                                                                                          |
| `succeeded` | Ran; receipt stored                                       | `result = { operation, output }`                                                         |
| `failed`    | The domain refused it (validation, permission, not found) | `result.error`                                                                           |
| `uncertain` | Outcome unknown (timeout or unexpected error)             | stored, **or derived** by `presentAskDunaAction` for an `executing` row older than 120 s |

## Events

| Event                          | Source                                         |
| ------------------------------ | ---------------------------------------------- |
| Model proposes a change        | system (the agent, for the signed-in operator) |
| Approve / decline              | the operator who owns the conversation         |
| Domain call returns            | system                                         |
| 15 minutes pass                | time                                           |
| Pause Ask Duna / pause changes | super admin                                    |

## Transitions

| From        | Event                                                                                                        | Guard                                                                                       | To                                                  | Side effects                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------- |
| (none)      | propose                                                                                                      | conversation not archived; changes not paused; operation is in the catalogue for this actor | `pending`                                           | row with `input.idempotencyKey = id`                            |
| `pending`   | decline                                                                                                      | conversation owner; conditional update on `status = 'pending'` and `expires_at > now`       | `declined`                                          | audit `ask-duna.action.decline`                                 |
| `pending`   | approve                                                                                                      | same; changes not paused                                                                    | `executing`                                         | audit `ask-duna.action.approve` (same transaction as the claim) |
| `pending`   | approve / decline                                                                                            | expired or already reviewed                                                                 | unchanged                                           | `CONFLICT` "expired or was already reviewed"                    |
| `executing` | domain call succeeds                                                                                         | the actor is re-resolved and the input re-validated before the call                         | `succeeded`                                         | receipt                                                         |
| `executing` | known rejection (`BAD_REQUEST`, `FORBIDDEN`, `UNAUTHORIZED`, `NOT_FOUND`, `PRECONDITION_FAILED`, validation) |                                                                                             | `failed`                                            | error text                                                      |
| `executing` | any other error or timeout                                                                                   |                                                                                             | `uncertain`                                         | "Check the affected record before trying again."                |
| `executing` | process dies before settling                                                                                 |                                                                                             | stays `executing`; shown as `uncertain` after 120 s | none                                                            |

`settleAskDunaAction` only updates a row that is still `executing`.

## Who may cause each transition

| Role                          | May                                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Operator (conversation owner) | approve or decline their own conversation's proposals; their current scopes are re-read at execution (`resolveAskDunaActor`) |
| The model                     | propose only                                                                                                                 |
| Super admin                   | pause; read the operations overview (`getAskDunaAdminOverview`)                                                              |
| Webhook, cron                 | none                                                                                                                         |

## Invariants

1. An action runs at most once. Code: `pending → executing` is a single conditional update inside a transaction.
2. Nothing runs without a person's approve. Code: only `reviewAskDunaOperation` calls the operation, after the claim.
3. Authorisation is the person's, at execution time. Code (`resolveAskDunaActor`, `operationEntry`).
4. An uncertain action is never replayed automatically. Code and comment in `reviewAskDunaOperation`.
5. The domain call carries the action id as its idempotency key. Code (`saveAskDunaAction`).

## Terminal states

`succeeded`, `failed`, `declined`, `uncertain`. A stale `pending` and a stuck `executing` are terminal in practice but not in data.

## Timeouts and background jobs

| What                           | Value       | Where                  |
| ------------------------------ | ----------- | ---------------------- |
| Proposal life                  | 15 min      | `saveAskDunaAction`    |
| `executing` shown as uncertain | after 120 s | `presentAskDunaAction` |
| Sweep of expired / stuck rows  | none        |                        |

## What the user sees

| State       | Player web | Player native | HQ                                                                                                       | Pro  |
| ----------- | ---------- | ------------- | -------------------------------------------------------------------------------------------------------- | ---- |
| `pending`   | none       | none          | proposal card with the summary, the expiry time, Approve / Decline                                       | none |
| expired     | none       | none          | the card still shows; Approve answers "expired or was already reviewed"                                  | none |
| `executing` | none       | none          | running state on the card                                                                                | none |
| `succeeded` | none       | none          | receipt                                                                                                  | none |
| `failed`    | none       | none          | the domain's message                                                                                     | none |
| `uncertain` | none       | none          | "Check the affected record before trying again"; listed in Super Admin ops with `failed` and `executing` | none |
| `declined`  | none       | none          | card marked declined                                                                                     | none |

## Interactions with other machines

| Other machine                          | Direction                                  | Where                                           | One transaction?                            |
| -------------------------------------- | ------------------------------------------ | ----------------------------------------------- | ------------------------------------------- |
| Every domain mutation in the catalogue | calls                                      | `callOperation` in `ask-duna-tools.ts`          | no (claim, call and settle are three steps) |
| Messaging sends                        | proposes a draft, which has its own review | `saveMessageDraft`, Concierge drafting          | no                                          |
| Feature flags                          | separate                                   | Ask Duna has its own `ask_duna_controls` switch | n/a                                         |
| Audit log                              | writes                                     | `claimAskDunaAction`                            | yes, with the claim                         |

## If implicit: the explicit machine it should be

Store `expired` (set at claim time or by a sweep) and store `uncertain` for a stuck `executing` row, so lists, counts and the admin overview agree with what the card shows. Fields today: `status` (set in `saveAskDunaAction`, `claimAskDunaAction`, `settleAskDunaAction`), `expires_at` (set in `saveAskDunaAction`, read in `claimAskDunaAction`), the 120 s rule (only in `presentAskDunaAction`).

## Gaps and risks noticed

1. **A dead process leaves `executing` for ever in data.** The card shows `uncertain` after 120 s, but the row is `executing`; any query that filters by status (the admin overview lists `executing` separately) disagrees with the card. Severity: surfaces disagree. Confirmed in code.
2. **Re-proposing after `uncertain` gets a new idempotency key.** The key is the action id, so a second proposal of the same change is a different key; if the first actually ran, the domain's idempotency does not stop the second. The only guard is the instruction to check first. Severity: money or data (double refund, double send) depending on the operation. Confirmed in code.
3. **Expired proposals are never marked.** A `pending` row past `expires_at` stays `pending`; the HQ card shows the time but still offers the buttons (the click fails with `CONFLICT`). Severity: confusing. Confirmed in code (button state not traced).
4. **The proposal's input is frozen at proposal time.** Approval up to 15 minutes later runs the same input against changed data; only the domain's own validation protects it. Severity: wrong result. Confirmed in code (by design).
5. **`failed` hides rejections that had side effects.** A `FORBIDDEN` or `NOT_FOUND` thrown late in a multi-step, non-transactional domain function is classed as a clean rejection. Severity: wrong result. Possible, not confirmed.
6. **Two proposal systems.** `agent_drafts` (15 min, risk tiers, `expired` stored) and `ask_duna_actions` (15 min, no tier, expiry derived) coexist. Severity: confusing. Confirmed in code.
