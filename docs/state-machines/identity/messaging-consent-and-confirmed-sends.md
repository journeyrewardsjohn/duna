# Messaging consent, channel linking and sends that wait for a person

**Kind today:** mixed (Concierge proposals, endpoints and campaigns are explicit; "may we message this person on this channel" is derived from an append-only consent log, an endpoint status, preferences, quiet hours and blocks). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing                      | Column and values                                                                                                                                                                  | Written by                                                                                                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consent log                | `consents` (append-only): `scope` enum `consent_scope` (`transactional`, `marketing-email`, `marketing-sms`, `marketing-push`), `granted`, `occurred_at`, `accepted_as`, `surface` | `packages/api/src/forms-service.ts`; `packages/api/src/identity.ts` (grant at sign-up); `account-deletion.ts` (de-identifies). Other writers not found                                                                                         |
| Concierge endpoint         | `person_channel_endpoints.status`: `pending-verification`, `connected`, `revoked`; revoke reason `person`, `opt-out`, `replaced`. `packages/db/src/schema/concierge.ts`            | `packages/api/src/services/concierge/channels.ts` `connectConciergeChannel`, `verifyConciergeChannel`, `revokeConciergeEndpoint`                                                                                                               |
| Channel preference         | `person_channel_preferences` (`preferred_channel`, `operational_channel`), club mute                                                                                               | `channels.ts` `setConciergePreference`, `setConciergeClubMute`                                                                                                                                                                                 |
| Older phone link           | `messaging_channel_challenges` (`code_hash` unique, `expires_at`, `consumed_at`), `messaging_channel_bindings` (`revoked_at`)                                                      | `packages/api/src/messaging-channel-link.ts` `beginMessagingChannelLink`, `consumeMessagingChannelLink`, `revokeMessagingChannelLinks`, `processVerifiedChannelInbound`                                                                        |
| Send proposal              | `concierge_send_proposals.status`: `draft`, `ready`, `confirmed`, `sending`, `sent`, `partially-failed`, `cancelled`, `expired`; `expires_at`                                      | `packages/api/src/services/concierge/proposals.ts` `draftConciergeSend`, `editConciergeDraft`, `setConciergeRecipientChannel`, `cancelConciergeSend`, `confirmConciergeSend`, `loadConciergeProposal`; `delivery.ts` `settleConciergeProposal` |
| Why someone is unreachable | `no-channel`, `channel-not-enabled`, `provider-not-configured`, `no-consent`, `quiet-hours`, `blocked`                                                                             | `services/concierge/recipients.ts`                                                                                                                                                                                                             |
| Campaign                   | `marketing_campaigns.status`: `draft`, `sending`, `sent`, `cancelled` (as written); review segment with `reviewHash` and `expiresAt`                                               | `packages/api/src/services/marketing/campaigns.ts` `reviewCampaign`, `confirmCampaign`, `cancelCampaign`                                                                                                                                       |
| Staff message draft        | `agent_drafts.status`: `proposed`, `confirmed`, `expired` (stored; the CHECK list for the table was not read), `risk_tier`, `expires_at`                                           | `packages/api/src/operator-service.ts` `saveMessageDraft` (scope `messages:propose`); `packages/api/src/risk.ts` `proposeAgentAction`, `confirmAgentAction`                                                                                    |
| Inbound and opt-out        | STOP keywords regex in `services/concierge/inbound.ts`; quarantine rows (`received`, `dismissed`)                                                                                  | `routeConciergePhoneInbound`, `routeConciergeEmailInbound`, `receiveConciergeWhatsappWebhook`, `receiveConciergeEmailWebhook`; `packages/api/src/concierge-webhooks.ts` `receiveConciergeSendblueStatus`                                       |

## States

Endpoint: `pending-verification` → `connected` → `revoked`.

Send proposal:

| State              | Meaning                                                  | Data                                                               |
| ------------------ | -------------------------------------------------------- | ------------------------------------------------------------------ |
| `draft`            | Being written                                            | **no writer found**: drafts are created `ready`                    |
| `ready`            | Review shown; waiting for the person                     | `expires_at = now + 15 min`                                        |
| `expired`          | Review went stale                                        | set lazily by `loadConciergeProposal` when read after `expires_at` |
| `cancelled`        | Person backed out                                        |                                                                    |
| `confirmed`        | Person pressed Send; the Duna message is being published | conditional update from `ready`                                    |
| `sending`          | Outside deliveries queued                                |                                                                    |
| `sent`             | All deliveries done                                      |                                                                    |
| `partially-failed` | At least one outside delivery failed or was skipped      |                                                                    |

## Events

| Event                               | Source                              |
| ----------------------------------- | ----------------------------------- |
| Connect a channel, enter the code   | person                              |
| STOP / UNSUBSCRIBE / QUIT … arrives | webhook (phone, WhatsApp, email)    |
| Disconnect                          | person                              |
| Draft a send (person or Duna)       | staff, or Ask Duna on their behalf  |
| Edit, change a recipient's channel  | staff                               |
| Confirm                             | staff (the one who sees the review) |
| Cancel                              | staff                               |
| 15 minutes pass                     | time                                |
| Delivery finishes                   | cron / webhook                      |

## Transitions

| From                   | Event                 | Guard                                                                          | To                                     | Side effects                                                                      |
| ---------------------- | --------------------- | ------------------------------------------------------------------------------ | -------------------------------------- | --------------------------------------------------------------------------------- |
| (none)                 | connect               | adult, active account (a junior is told a parent must connect)                 | `pending-verification`                 | any earlier endpoint for the channel → `revoked` (`replaced`); code sent          |
| `pending-verification` | verify                | code matches, not expired                                                      | `connected`                            |                                                                                   |
| `connected`            | STOP keyword          | destination matches a non-revoked endpoint                                     | `revoked` (`opt-out`)                  | preference falls back to `duna`; operational channel cleared; audit as `system`   |
| `connected`            | disconnect            |                                                                                | `revoked` (`person`)                   |                                                                                   |
| (none)                 | draft send            | sender may message these people                                                | `ready`                                | recipients resolved with channel and unreachable reason                           |
| `ready`                | edit / change channel | still `ready` (or `draft`)                                                     | `ready`                                | `expires_at` pushed to now + 15 min                                               |
| `ready`                | confirm               | not expired; conditional update on `status = 'ready'`                          | `confirmed`                            | Duna message published                                                            |
| `confirmed`            | publish fails         |                                                                                | `ready`                                | rolled back by a conditional update                                               |
| `confirmed`            | deliveries created    | one transaction                                                                | `sending` (outside channels) or `sent` | one `concierge.deliver` job per outside delivery, keyed `concierge-delivery:<id>` |
| `sending`              | last delivery settles |                                                                                | `sent` / `partially-failed`            | `settleConciergeProposal`                                                         |
| `ready`                | cancel                |                                                                                | `cancelled`                            |                                                                                   |
| `ready`                | read after 15 min     |                                                                                | `expired`                              |                                                                                   |
| campaign `draft`       | confirm               | `reviewHash` matches what was reviewed; review not expired; conditional update | `sending` → `sent`                     | one Concierge send per segment                                                    |
| campaign `draft`       | cancel                |                                                                                | `cancelled`                            |                                                                                   |

## Who may cause each transition

| Role                         | May                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Person (adult)               | connect, verify, disconnect, set preferences, mute a club                                                         |
| Staff with a messaging scope | draft, edit, confirm, cancel (exact scopes per procedure not traced; `saveMessageDraft` needs `messages:propose`) |
| Ask Duna                     | draft only; a person confirms                                                                                     |
| Webhook                      | opt-out, delivery status, inbound replies                                                                         |
| Cron                         | deliveries                                                                                                        |

## Invariants

1. Nothing is sent to an outside channel without a person's confirm on a review. Code: only `confirmConciergeSend` creates deliveries, and only from `ready`.
2. A proposal is confirmed at most once. Code: conditional update `ready → confirmed`.
3. An opt-out wins at send time. Code: `processConciergeDelivery` re-checks the endpoint before sending.
4. A junior does not connect their own phone. Code (`messaging-channel-link.ts`, `channels.ts`).
5. A campaign sends exactly what was reviewed. Code (`campaignReviewHash`).
6. The consent log is append-only; the latest row per scope decides. Code (`campaigns.ts` orders by `occurred_at desc`); no DB rule.

## Terminal states

Proposal `sent`, `partially-failed`, `cancelled`, `expired`. Endpoint `revoked`. Campaign `sent`, `cancelled`.

## Timeouts and background jobs

| What                 | Value                                                      | Where                            |
| -------------------- | ---------------------------------------------------------- | -------------------------------- |
| Proposal review life | 15 min                                                     | `proposals.ts` `PROPOSAL_TTL_MS` |
| Staff draft life     | 15 min                                                     | `risk.ts` `proposeAgentAction`   |
| Channel link code    | 10 min                                                     | `messaging-channel-link.ts`      |
| Delivery             | workflow cron every minute; kicked at once after confirm   | `proposals.ts`, `workflows.ts`   |
| Expiry sweep         | none: `expired` is written when someone reads the proposal |                                  |

## What the user sees

| State              | Player web                    | Player native | HQ                                                      | Pro                      |
| ------------------ | ----------------------------- | ------------- | ------------------------------------------------------- | ------------------------ |
| endpoint pending   | "enter the code" (not traced) | same          | none                                                    | none                     |
| connected          | channel listed                | same          | recipient row shows the channel                         | same                     |
| revoked (opt-out)  | channel gone                  | same          | review shows "no consent" for that person               | same                     |
| `ready`            | none                          | none          | Send review with recipients and reasons                 | Send review (not traced) |
| `expired`          | none                          | none          | review says it expired when reopened                    | not traced               |
| `sending`          | none                          | none          | per-recipient delivery list (`loadConciergeDeliveries`) | not traced               |
| `partially-failed` | none                          | none          | failures listed per recipient                           | not traced               |

## Interactions with other machines

| Other machine  | Direction  | Where                                                                   | One transaction?                          |
| -------------- | ---------- | ----------------------------------------------------------------------- | ----------------------------------------- |
| Delivery       | creates    | `confirmConciergeSend` → `workflow_jobs`                                | yes (deliveries, jobs, status)            |
| Threads        | publishes  | `confirmConciergeSend` publishes the Duna message before the deliveries | no (compensated by a rollback to `ready`) |
| Ask Duna       | drafted by | `ask-duna-tools.ts` (drafting operations)                               | no                                        |
| Guardian links | read       | recipients: a junior is reached through a verified guardian             | no                                        |
| Waivers        | drafts     | `requestSignature` → `saveMessageDraft`                                 | no                                        |
| Marketing      | calls      | `confirmCampaign` → Concierge sends                                     | no                                        |

## If implicit: the explicit machine it should be

Per (person, channel, purpose): `not-asked → opted-in → opted-out`, plus `reachable now?` as a pure function. Today the answer is assembled in `services/concierge/recipients.ts` from `person_channel_endpoints.status` (set in `channels.ts`), `person_channel_preferences` (set in `channels.ts`), the latest `consents` row per scope (set in `forms-service.ts`, `identity.ts`), quiet hours, club mute and blocks.

## Gaps and risks noticed

1. **STOP is not written to the consent log.** `revokeConciergeEndpoint` revokes the destination and resets preferences; no `consents` row with `granted = false` is inserted for `marketing-sms`. Reconnecting the same number later restores marketing reach on the old grant. Severity: compliance (wrong result). Confirmed in code that no consent row is written; the reconnect consequence is possible, not confirmed.
2. **Where marketing consent is granted or withdrawn by a person was not found** beyond `forms-service.ts` and sign-up in `identity.ts`. If there is no withdrawal path, `marketing-*` consent can only ever be granted. Severity: compliance. Not found.
3. **A campaign can stick in `sending`.** `confirmCampaign` sets `sending`, then sends segment by segment; only `ConciergeError` is caught. Any other error leaves `sending` with part sent, and a retry with the same review hash returns early as already sending. Severity: stuck / wrong result (partial audience). Confirmed in code (failure path not reproduced).
4. **`draft` is never written** for proposals (created `ready`), though five code paths accept it. Severity: dead state. Confirmed.
5. **Expiry is lazy.** A `ready` proposal that nobody reopens stays `ready` in the table for ever; lists that filter on status show stale reviews. `confirmConciergeSend` does check the time. Severity: confusing. Confirmed in code.
6. **Publish and delivery creation are two steps.** `confirmed` is set, the Duna message is published, then deliveries are created in a transaction. If that last transaction fails, the message is published in Duna, the proposal stays `confirmed`, and no outside delivery exists; `settleConciergeProposal` only acts when delivery rows exist. Severity: wrong result (staff believe everyone was reached). Possible, not confirmed.
7. **Two phone-linking systems.** `messaging_channel_bindings` (older) and `person_channel_endpoints` (Concierge) both bind a phone to a person; revoking one does not revoke the other (not traced as linked). Severity: surfaces disagree. Possible, not confirmed.
8. **`partially-failed` has no retry.** A failed recipient can only be reached by drafting a new send. Severity: confusing. Confirmed (no retry procedure found).
