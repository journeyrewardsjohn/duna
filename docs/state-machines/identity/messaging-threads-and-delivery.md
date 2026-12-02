# Messaging: threads, messages and delivery

**Kind today:** explicit, in five separate status columns (message, moderation, push delivery, phone outbox, Concierge delivery) that are not joined into one "did they get it" state. **Area:** identity. **Modelled in TLA+:** see README

`queue_status` (`open`, `triaged`, `investigating`, `held`, `resolved`, `dismissed`) is not a messaging column: it is used by `disputes` and `reports` in `packages/db/src/schema.ts`.

## Where it lives

| Thing               | Column and values                                                                                                                               | Written by                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Conversation        | `messaging_conversations.status`: `open`, `closed`, `archived` (CHECK); `minor_present`                                                         | `packages/api/src/messaging-service.ts` (writers of `closed` / `archived` not traced)                                                         |
| Message             | `conversation_messages.status`, enum `conversation_message_status`: `screening`, `published`, `held`, `removed`                                 | `messaging-service.ts` (send paths set `screening` or `published`); `reviewMessagingModerationCase` (`published` / `removed`)                 |
| Moderation          | `conversation_messages.moderation_state`, enum `message_moderation_state`: `not-required`, `screening`, `safe`, `review`, `blocked`             | same; `packages/api/src/duna-ai-support.ts` `processMessageSafetyWorkflow` (workflow `messaging.safesport-screen`)                            |
| Moderation case     | `message_moderation_cases.status`: `open`, `reviewing`, `cleared`, `restricted`, `escalated` (CHECK)                                            | `processMessageSafetyWorkflow` (opens); `reviewMessagingModerationCase` (decides)                                                             |
| Attachment          | `safety_status`: `pending`, `safe`, `review`, `blocked`; upload `status`: `initiated`, `uploaded`, `attached`, `aborted`                        | `messaging-service.ts`                                                                                                                        |
| Push delivery       | `messaging_push_deliveries.status`: `queued`, `submitted`, `delivered`, `retry`, `failed` (CHECK)                                               | `packages/api/src/messaging-notifications.ts` `dispatchMessagingPushNotifications`, `processMessagingPushReceipts`                            |
| Phone reply outbox  | `messaging_channel_outbox.status`: `queued`, `dispatching`, `sent`, `delivered`, `failed`, `unknown` (as written by the code)                   | `packages/api/src/sendblue-outbox.ts` `enqueuePhoneReply`, `dispatchPhoneReply`, `drainPhoneReplies`, `applyPhoneDeliveryStatus`              |
| Concierge delivery  | `concierge_deliveries.status`: `queued`, `sent`, `delivered`, `read`, `failed`, `not-enabled`, `provider-not-configured`, `skipped`; `attempts` | `packages/api/src/services/concierge/delivery.ts` `processConciergeDelivery`, `applyConciergeDeliveryStatus`                                  |
| Read position       | per participant watermark                                                                                                                       | `packages/api/src/messaging-delivery.ts` `advanceDeliveryWatermark`; readers `loadDeliveryInbox`, `loadDeliveryMessages`, `loadDeliveryState` |
| Live updates        | not stored                                                                                                                                      | `packages/api/src/messaging-wakeups.ts` `publishConversationWakeUp`, `scheduleConversationWakeUp`, `openMessagingUpdatesStream`               |
| Email / SMS senders | no state of their own                                                                                                                           | `packages/api/src/resend.ts` `sendTransactionalEmail`; `packages/api/src/sent.ts` `sendTemplateSms`                                           |
| Job runner          | `workflow_jobs` (`queued`, `running`, `retry`, `succeeded`, `failed`), `attempts`, `maximum_attempts`                                           | `packages/api/src/workflows.ts`; cron `apps/hq/app/api/cron/workflows` every minute                                                           |

## States

Message:

| State       | Meaning                                                                              | Data                                                                |
| ----------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `screening` | Sent into a conversation with a minor (or by a non-adult); not yet visible to others | `status = 'screening'`, `moderation_state = 'screening'`            |
| `published` | Visible                                                                              | `status = 'published'`, `moderation_state` `not-required` or `safe` |
| `held`      | Held back                                                                            | **no writer found** in `messaging-service.ts`                       |
| `removed`   | Taken down by a reviewer                                                             | `status = 'removed'`, `moderation_state = 'blocked'`, `removed_at`  |

Phone outbox: `queued` → `dispatching` → `sent` → `delivered`; `failed`; `unknown` (the provider's answer was lost or unrecognised).

## Events

| Event                             | Source                                                               |
| --------------------------------- | -------------------------------------------------------------------- |
| Send a message                    | player, coach, staff, guardian                                       |
| Safety screen completes           | cron (workflow)                                                      |
| Reviewer decision                 | super admin (`reviewMessagingModerationCase`)                        |
| Push dispatched / receipt checked | cron (workflows `messaging.push-message`, `messaging.push-receipts`) |
| Phone reply dispatched            | user action (immediately, `messaging-router.ts`), then cron drain    |
| Provider status callback          | webhook (`/api/sendblue/status`)                                     |
| Concierge delivery attempt        | cron (workflow `concierge.deliver`), kicked at once after confirm    |
| Read                              | user (watermark)                                                     |

## Transitions

| From                      | Event                            | Guard                                                                                                            | To                                                                                                          | Side effects                                              |
| ------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| (none)                    | send                             | no minor in the conversation, adult sender                                                                       | `published`                                                                                                 | push job queued; wake-up published                        |
| (none)                    | send                             | `minor_present` (or youth safety state), or non-adult sender                                                     | `screening`                                                                                                 | workflow `messaging.safesport-screen` queued              |
| `screening`               | screen: safe                     |                                                                                                                  | `published`, `safe`                                                                                         | not traced line by line in `processMessageSafetyWorkflow` |
| `screening`               | screen: needs review             |                                                                                                                  | stays `screening`, case `open`                                                                              | attachments stay private                                  |
| `screening`               | reviewer: cleared                | super admin                                                                                                      | `published`, `safe`                                                                                         | `published_at`; attachments `safe`                        |
| `screening`               | reviewer: restricted / escalated | super admin                                                                                                      | `removed`, `blocked`                                                                                        | `removed_at`; attachments `blocked`                       |
| push `queued`             | dispatch                         |                                                                                                                  | `submitted` / `retry` / `failed`                                                                            |                                                           |
| push `submitted`          | receipt                          |                                                                                                                  | `delivered` / `failed`                                                                                      |                                                           |
| outbox `queued`           | dispatch                         | conditional update on `status = 'queued'`; recipient still active and eligible; the message is still `published` | `dispatching` → `sent` / `delivered` / `failed` / `unknown`                                                 | provider call with a status callback URL                  |
| outbox `dispatching`      | drain finds it left over         |                                                                                                                  | `unknown`                                                                                                   | never re-sent ("sending cannot retry")                    |
| outbox `sent` / `unknown` | drain reconciles, or callback    |                                                                                                                  | `delivered` / `failed`                                                                                      | a `delivered` row is never downgraded                     |
| concierge `queued`        | attempt                          | endpoint still connected, consent still holds                                                                    | `sent` / `failed` / `not-enabled` / `provider-not-configured` / `skipped`; throws to retry the same channel | `attempts + 1`; proposal settled                          |
| job `running`             | handler throws                   | `attempts < maximum_attempts`                                                                                    | `retry`, available after `min(15 min, 5 s × 2^(attempt-1))`                                                 |                                                           |
| job `running`             | handler throws                   | attempts used up                                                                                                 | `failed`                                                                                                    |                                                           |

## Who may cause each transition

| Role        | May                                                                                    |
| ----------- | -------------------------------------------------------------------------------------- |
| Participant | send, read                                                                             |
| Guardian    | read a junior's conversation while the link is verified (`verifiedGuardianMembership`) |
| Super admin | decide moderation cases                                                                |
| Webhook     | phone and Concierge delivery status                                                    |
| Cron        | screening, push, receipts, drain, Concierge delivery                                   |

## Invariants

1. A message in a conversation with a minor is not visible to others until screened or cleared. Code (send paths set `screening`).
2. A phone reply is handed to the provider at most once. Code: `queued → dispatching` is a conditional update, and a leftover `dispatching` becomes `unknown`, never `queued`.
3. A `delivered` outbox row is never downgraded by a later callback. Code (`applyPhoneDeliveryStatus`).
4. Guardian access ends when verification ends. Code (SQL fragment).
5. A job is retried at most `maximum_attempts` times with capped back-off. Code (`workflows.ts`).

## Terminal states

Message `removed`; push `delivered` / `failed`; outbox `delivered` / `failed`; Concierge delivery `delivered` / `read` / `failed` / `not-enabled` / `provider-not-configured` / `skipped`; job `succeeded` / `failed`.

## Timeouts and background jobs

| What               | Value                                 | Where                                    |
| ------------------ | ------------------------------------- | ---------------------------------------- |
| Workflow cron      | every minute                          | `apps/hq/vercel.json`                    |
| Job back-off       | 5 s doubling, capped at 15 min        | `workflows.ts` `retryDelayMilliseconds`  |
| Phone drain batch  | 10 queued and 10 to reconcile per run | `sendblue-outbox.ts` `drainPhoneReplies` |
| Screening deadline | none found                            |                                          |

## What the user sees

| State                       | Player web                                                       | Player native                            | HQ                    | Pro        |
| --------------------------- | ---------------------------------------------------------------- | ---------------------------------------- | --------------------- | ---------- |
| `published`                 | message in the thread                                            | same, push                               | same                  | same, push |
| `screening`                 | sender sees their own message; how it is labelled was not traced | same                                     | same                  | same       |
| `removed`                   | not traced                                                       | not traced                               | Super Admin case list | none       |
| outbox `unknown` / `failed` | not traced                                                       | not traced                               | not traced            | not traced |
| push `failed`               | none                                                             | none (the message is still in the inbox) | none                  | none       |

## Interactions with other machines

| Other machine        | Direction | Where                                                | One transaction? |
| -------------------- | --------- | ---------------------------------------------------- | ---------------- |
| Guardian links       | read      | `verifiedGuardianMembership`; safety workflow        | n/a              |
| Consent and channels | read      | `processConciergeDelivery` re-checks at send time    | no               |
| Concierge proposals  | settles   | `settleConciergeProposal`                            | no               |
| Workflows            | runs on   | `workflows.ts`                                       | per job          |
| Person status        | read      | `dispatchPhoneReply` requires the recipient `active` | no               |

## If implicit: the explicit machine it should be

Per (message, recipient, channel): `queued → handed-over → delivered | failed | unknown`, one vocabulary across push, phone and Concierge, so a thread can say "delivered to 11 of 12". Today that needs `messaging_push_deliveries.status` (set in `messaging-notifications.ts`), `messaging_channel_outbox.status` (set in `sendblue-outbox.ts`) and `concierge_deliveries.status` (set in `services/concierge/delivery.ts`).

## Gaps and risks noticed

1. **A message can sit in `screening` with no deadline.** If the screen opens a case, only a super admin decision moves it; there is no timeout, no escalation timer and no sender-facing "still being checked" state found. Severity: stuck user (a coach's message to juniors never arrives). Possible, not confirmed (the workflow's safe path and the sender's view were not traced).
2. **`held` has no writer.** The enum value is handled by readers; nothing sets it. Severity: dead state. Confirmed (none found in `messaging-service.ts`).
3. **`unknown` phone replies may never resolve.** A leftover `dispatching` becomes `unknown` and is only reconciled if a provider handle was stored; with no handle (the crash was before the answer) it stays `unknown` for ever and the person does not know whether to resend. Severity: stuck / confusing. Possible, not confirmed.
4. **Three delivery vocabularies.** `submitted` (push) vs `sent` (phone, Concierge); `retry` exists only for push; `unknown` only for phone. No surface combines them. Severity: confusing. Confirmed in schema.
5. **The phone status callback URL is hard-coded to the production host** (`https://duna.coach/api/sendblue/status?id=…` in `dispatchPhoneReply`). Preview and staging never receive callbacks and rely on the drain. Severity: wrong result outside production. Confirmed in code.
6. **A failed job is terminal and silent.** After `maximum_attempts` a push, screen or Concierge delivery job is `failed`; for screening that leaves the message in `screening` (gap 1). No alert was found. Severity: stuck user. Possible, not confirmed.
7. **Conversation `closed` / `archived` writers were not found** in the time available. Not found.
