# Client score sheets, offline queues, Watch hand-off and capture (client side)

**Kind today:** mixed (the event score sheet has explicit phases and a pure queue; the casual sheet, the Watch link and capture hold their state in hooks, native stores and local files). **Area:** competition. **Modelled in TLA+:** see README

Scope note: `apps/player` capture and `video-studio.tsx` (11.5k lines) were read only by search, not line by line. Everything said about them below is from type and enum declarations.

## Where it lives

| Machine                       | Code                                                                                                                                                                                                                                                                                                                                                                                                | Local state                                                                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Event score sheet (native) | `packages/tideline-core/src/scorekeeper.ts` (queue: `queueFromLog`, `enqueueEntry`, `nextScoreBatch`, `acknowledgeBatch`, `rebaseQueue`, `putEntriesAside`, `classifyScoringFailure`), `packages/ui/src/native/event-day/use-scorekeeper.ts`, used by `apps/player/src/features/event-day/EventScoreScreen.tsx` + `scoring.ts` and `apps/pro/src/features/live/ScoreSheetScreen.tsx` + `scoring.ts` | AsyncStorage `scorekeeperQueueKey(matchId)`, `scorekeeperAsideKey(matchId)`; a device id                                                     |
| B. Event score sheet (web)    | `apps/web/components/live/score-sheet.tsx`, `scoring-actions.ts`, `scoring-data.ts`                                                                                                                                                                                                                                                                                                                 | component state (`local.queue`), browser device id                                                                                           |
| C. Casual live match (Player) | `apps/player/src/features/score/point-queue.ts` (`enqueue`, `rebase`, `nextBatch`), `use-live-match.ts`, `scoring-machine.ts`, `sync-rules.ts` (`classifyFailure`), `live-store.ts`                                                                                                                                                                                                                 | stored match + queue (`live-store.ts`)                                                                                                       |
| D. Watch hand-off             | `apps/player/src/features/score/watch-bridge.ts`, `watch-mapping.ts`, `apps/player/watch-scoring.ts`, `modules/duna-watch-scoring`, `targets/DunaWatch/WatchScoringStore.swift`                                                                                                                                                                                                                     | Watch: `pendingPayloads`, `pendingDeliveryIDs`, `sessionStatus`, `captureHealthState`; phone: pending Watch events and a pending score draft |
| E. Capture (recording)        | `apps/player/modules/duna-capture/ios/Engine/CaptureEngine.swift` (`CapturePhase`), `modules/duna-video-capture`, `video-studio.tsx`                                                                                                                                                                                                                                                                | native engine                                                                                                                                |
| F. Offline video queue        | `apps/player/video-offline.ts` (`retainVideoForOfflineUpload`, `enqueueOfflineVideoDraft`, `updateOfflineVideoDraft`, `removeOfflineVideoDraft`, `canUseVideoTransport`)                                                                                                                                                                                                                            | AsyncStorage `duna.video.offline-queue.v1`, files under `duna-video-offline`                                                                 |

Server side of A to C: `scorekeeper-turn.md`, `matches.md`.

## States

**A. Event score sheet (`ScorekeeperPhase`)**

| Phase     | Meaning                                                               |
| --------- | --------------------------------------------------------------------- |
| loading   | first read of `player.live.scoring.state`                             |
| failed    | `failure.kind` ∈ offline, signed-out, error                           |
| watching  | not the scorekeeper: the score, who holds it, "Keep score" if allowed |
| keeping   | this person on this device holds the turn                             |
| displaced | the turn ended with entries still on this phone                       |
| finished  | the score is complete / forfeit                                       |

Send state (`SendState`, only while keeping): sent, sending(n), offline(n) "Waiting to send: n", failed(n, reference).
Queue (`ScorekeeperQueue`): `log` (what the server has), `pending` (numbered `sequence` / `monotonicCounter`), `inflight {key, ids}`.

**C. Casual match (`SyncStatus`)**: local (preview or signed out), needs-players, syncing, synced, offline(queued), other-device, error(reference).

**D. Watch**: phone side has only "available or not" (`isWatchScoringAvailable`: iOS and module supported). Watch side: `sessionStatus` (starts "setup"), `captureHealthState` (starts "preview"), delivery by `sendMessage` when reachable, else `transferUserInfo`, else kept in `pendingPayloads` until the session activates. No stored "paired / not paired" state was found.

**E. Capture (`CapturePhase`)**: idle, preview, starting, recording, interrupted, recovering, finishing, failed (two further cases on lines 10 to 15 were not read).

**F. Offline video draft**: retained file → queued draft → (`completedVideoId` set: uploaded, linkage still to retry) → removed.

## Events

| Event                                            | Source                                |
| ------------------------------------------------ | ------------------------------------- |
| tap a point, undo, end set, end match            | scorekeeper                           |
| claim on open (`claimOnOpen` for staff), release | scorekeeper                           |
| batch answered / refused / no answer             | network                               |
| heartbeat answer (still mine / ended)            | server, every 30 s                    |
| put entries aside                                | scorekeeper                           |
| Watch swipe (point, undo, favourite)             | Watch                                 |
| app restart                                      | system (queue read back from storage) |
| network changes; cellular preference             | system; user                          |

## Transitions

**A. Event sheet**

| From      | Event                                    | Guard                                     | To                                 | Side effects                                                                    |
| --------- | ---------------------------------------- | ----------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------- |
| loading   | state read                               | `you.scorekeeper && thisDevice`           | keeping                            | stored queue re-based on the server log (`rebaseQueue`)                         |
| loading   | state read                               | not mine, stored queue has unsent entries | displaced                          | entries kept untouched                                                          |
| loading   | state read                               | not mine, nothing unsent                  | watching                           |                                                                                 |
| watching  | claim                                    | server allows                             | keeping                            | heartbeat timer starts                                                          |
| keeping   | tap                                      | —                                         | keeping                            | `enqueueEntry`; queue saved; flush                                              |
| keeping   | batch accepted                           | —                                         | keeping / finished                 | `acknowledgeBatch`; later entries renumbered                                    |
| keeping   | no answer                                | `classifyScoringFailure = network`        | keeping, send offline              | retry with back-off, same idempotency key                                       |
| keeping   | refused, still my turn                   | fewer than 2 conflicts in a row           | keeping                            | read state, `rebaseQueue` (drop what the server has, renumber the rest), resend |
| keeping   | refused, still my turn, third time       | —                                         | keeping, send failed               | reference shown                                                                 |
| keeping   | refused, not my turn / heartbeat "ended" | —                                         | displaced (unsent > 0) or watching | ended words with the reason                                                     |
| displaced | put aside                                | —                                         | watching                           | entries moved to `scorekeeperAsideKey` (kept on the phone, never sent)          |
| keeping   | release                                  | —                                         | watching                           |                                                                                 |

**B. Web sheet**: same server calls; the queue is in component memory. The sheet says "You are offline. Keeping score starts with a connection" (line ~773); a reload loses unsent entries (no storage use was found in `score-sheet.tsx`).

**C. Casual match**: local → syncing (`startMatch` with a start key, then `appendMatchEvents` batches) → synced; network or conflict → offline(queued) with a retry timer; conflict → read the server state and `rebase`; `FORBIDDEN` mentioning a device → other-device (terminal for this phone); `PRECONDITION_FAILED` → "closed"; anything else → error.

**D. Watch**: phone syncs a session context to the Watch (`syncVisionSessionToWatch`); Watch events for that session are mapped (`watchEventToScoreEvent`), applied to the phone's log with the Watch's event ids (a repeat is ignored by `enqueue`), stored, then acknowledged (`acknowledgeWatchVisionEvents`). A score kept on the Watch alone arrives as a score draft and opens "Add a result".

## Who may cause each transition

Only the person holding the device. The server decides whose turn it is (`scorekeeper-turn.md`); staff actions reach the client as a refused batch or a heartbeat answer.

## Invariants

1. An entry is queued once: by event id, against both `log` and `pending` (A) / `sent` and `pending` (C). Code.
2. A batch in the air keeps its idempotency key until answered, and is only re-sent with that key if it is still an unbroken run from the front of `pending` (`nextScoreBatch`). Code.
3. Pending entries are always numbered contiguously from the server's `nextSequence`. Code (`renumber`).
4. Entries of a turn that ended are never sent: `displaced` has no flush. Code.
5. Watch events are acknowledged only after `apply` resolved. Code (`watch-bridge.ts`).
6. The Watch interaction itself (swipe up / down for a point, left to undo, right to favourite) is fixed by `AGENTS.md`.

## Terminal states

A: finished. C: other-device (for this phone). F: removed.

## Timeouts and background jobs

| Timer               | Value                                   | Where                                   |
| ------------------- | --------------------------------------- | --------------------------------------- |
| Heartbeat           | `heartbeatSeconds` from the server (30) | `use-scorekeeper.ts`, `score-sheet.tsx` |
| Send retry          | `BACKOFF_MS` steps                      | `use-scorekeeper.ts`                    |
| First flush         | 250 ms after a tap                      | `use-live-match.ts`                     |
| Batch size          | 100 entries                             | `SCOREKEEPER_BATCH`, `MAX_BATCH`        |
| Server stale window | 3 min (not enforced by the client)      | `staleAfterMinutes` in the state answer |

## What the user sees

| State                            | Player web                             | Player native                                                                                                                                                                                                                  | HQ                          | Pro         |
| -------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- | ----------- |
| keeping, sent                    | "Sent"                                 | chip "Sent"                                                                                                                                                                                                                    | (desk uses its own actions) | chip "Sent" |
| keeping, offline                 | waiting count; cannot start offline    | "Waiting to send: n" + "No signal. Points are kept on this phone and sent in order when it returns. After 3 minutes without signal someone else can take over the score, and points not sent by then stay on this phone only." | n/a                         | same        |
| keeping, failed                  | message + reference                    | "Not sent: n" + reference                                                                                                                                                                                                      | n/a                         | same        |
| displaced                        | ended words ("…can only be put aside") | same, with "put aside"                                                                                                                                                                                                         | n/a                         | same        |
| other-device (C)                 | n/a                                    | "another phone is the scorer of record"                                                                                                                                                                                        | n/a                         | n/a         |
| Watch unavailable                | n/a                                    | none (the bridge is simply inactive)                                                                                                                                                                                           | n/a                         | not traced  |
| capture interrupted / recovering | n/a                                    | not traced                                                                                                                                                                                                                     | n/a                         | n/a         |

## Interactions with other machines

- Scorekeeper turn: A and B are its client halves; the 3-minute stale rule is evaluated only on the server.
- Matches: C creates the casual match (`player.startMatch`) and its `rally_events`.
- Streams / videos: E produces the recording that F uploads; a match camera touches its stream every 60 s (server side in `streams.md`).
- Add a result: a Watch-only score becomes a draft (`getPendingWatchScoreDraft`).

## If implicit: the explicit machine it should be

One shared, pure client machine for all three score sheets: `{phase, send, queue}` with the transitions of table A, used by web too (today web re-implements it in a component without storage) and by the casual sheet (today a second queue implementation, `point-queue.ts`, with a different shape: `sent[]` instead of `log[]`). For the Watch: an explicit link state `{unsupported, not-reachable-queued, reachable}` surfaced to the phone UI; today it exists only inside `WatchScoringStore.swift` and the native module (`session.isReachable`, `activationState`).

## Gaps and risks noticed

1. **Partly fixed (F5): the offline copy now states the 3-minute rule** (native `sendWords`, web `waitingWords`, using the server's `staleAfterMinutes`); points are still put aside after a stale replacement, as `docs/product/duna-live.md` prescribes, pending the owner's decision. Was: **"Keep scoring" offline versus the 3-minute stale rule.** The client promises that offline points will be sent in order; the server lets anyone replace a scorekeeper silent for 3 minutes, after which this phone's whole queue can only be put aside. The client shows no countdown or warning. Data loss. Confirmed in code (`sendWords`, `isStale`).
2. **Re-basing after a club override resends points on top of the club's score** (`rebaseQueue` keeps every unsent entry). Wrong result. Possible: see `scorekeeper-turn.md` gap 3.
3. **Two queue implementations.** `tideline-core/scorekeeper.ts` and `apps/player/.../point-queue.ts` solve the same problem with different shapes and different conflict handling (C treats every `CONFLICT` as retryable for ever; A stops after two). A fix in one does not reach the other. Maintenance / wrong result. Confirmed in code.
4. **The web sheet keeps its queue in memory.** A reload or a closed tab with unsent entries loses them, with no "put aside" copy. Data loss. Possible, not confirmed (no storage call found in `score-sheet.tsx`; not every helper was opened).
5. **Entries put aside are never shown again.** `putEntriesAside` stores them under `scorekeeperAsideKey`; the key has one writer (`use-scorekeeper.ts` ~751) and no reader anywhere in `packages` or `apps`, so "kept" is true only on disk. Misleading. Confirmed by search.
6. **After a displaced turn, the same phone can be silently re-claimed by the server** if it sends again while nobody holds the match (`scorekeeperGate`); the client avoids this by not flushing in `displaced`, but the casual and older procedures (`appendMatchEvents` directly) have no such phase. Wrong result. Possible.
7. **`other-device` is a dead end** in the casual sheet: the phone cannot take the match back, and its queued points stay queued. Stuck user. Confirmed in code (no transition out).
8. **No pairing state for the Watch on the phone.** `watchAvailable()` is true on any iPhone with the module; whether a Watch is paired, has the app, or is reachable is not surfaced, so "sent to Watch" cannot be told from "queued for a Watch that is not there". Confusing. Confirmed in code.
9. **Watch events for a session the phone no longer has open are filtered out and never acknowledged** (`take` filters by `sessionId`), so they stay pending on the Watch side. Stuck data. Possible, not confirmed.
10. **Capture phases are not mirrored to the server**: a recording that is `interrupted` or `recovering` still reads as a live camera until 5 minutes of silence. Misleading. Confirmed for the server side; the client side was not traced.
