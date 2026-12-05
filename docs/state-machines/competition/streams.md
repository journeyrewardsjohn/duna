# Live streams on a match

**Kind today:** mixed (stored `live / ended / removed`; `lost` and `hidden` are derived or flag-based; a second machine for the allow-list and one for join tokens). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Thing         | Data                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stream        | `live_match_streams` (`schema/live.ts`): `status` (live, ended, removed), `source_kind` (link, duna_capture), `relation` (club, participant, guardian_of_participant, fan), `link_url` / `link_host`, `capture_ref` (a `videos.id`), `capture_live_input_ref`, `invited_by_person_id` / `invited_relation` / `join_token_id`, `hidden_at`, `ended_at`, `removed_at`, `removed_by_person_id`, `capture_touched_at` |
| Reports       | `live_stream_reports`: `reason` (not_this_match, inappropriate, not_working, other), `resolution` (kept, removed), one per person per stream                                                                                                                                                                                                                                                                      |
| Join tokens   | `live_stream_join_tokens`: `token_hash`, `expires_at`, `revoked_at`, `uses`, minter's `relation`                                                                                                                                                                                                                                                                                                                  |
| Event setting | `live_event_state.community_streams` (on, club_only, off; default on)                                                                                                                                                                                                                                                                                                                                             |
| Allow-list    | `stream_allowed_hosts` (`schema/stream-hosts.ts`): `host_pattern`, `play_mode` (embed, open-outside), `embed_template`, `active`, `removed_at`                                                                                                                                                                                                                                                                    |

Code: `packages/api/src/services/live/streams.ts` (`attachStream`, `endStream`, `removeStream`, `reportStream`, `resolveStreamReports`, `setCommunityStreams`, `touchStream`, `mintJoinToken`, `revokeJoinToken`, `loadMatchStreams`, `loadPublicMatchStreams`, `loadEventStreams`, `loadStreamOptions`, `checkStreamLink`), `services/live/stream-rules.ts` (`STREAM_POLICY`, `settleStaleCaptures`, `streamShows`, `streamPlay`, `publicStreams`, `attachRefusal`), `services/stream-hosts/index.ts` (`addStreamHost`, `changeStreamHost`), `packages/core/src/stream-links.ts` (`parseStreamLink`, `isAllowedStreamHost`), `video-service.ts` (`joinMatchAsCamera`, `touchMatchCamera`, `leaveMatchCamera`, `finishLiveVideo` → `endCameraStream`), `video-link-gate.ts`. Routers: `routers/live-streams.ts`, `routers/stream-hosts.ts`. Design: `docs/design/duna-live-streams.md`.

## States

| State            | Meaning                                                                              | Data                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| live             | showing as live                                                                      | `status = live` (a link is never fetched: "live" means "added and not ended")                                        |
| lost             | a Duna camera silent for more than 5 minutes                                         | **derived, never stored**: `status = live`, `duna_capture`, `coalesce(capture_touched_at, created_at) + 5 min ≤ now` |
| ended            | over; shown as a recording / ended link                                              | `status = ended`, `ended_at`                                                                                         |
| removed          | taken off the match; never shown again                                               | `status = removed`, `removed_at`, `removed_by_person_id`                                                             |
| hidden           | enough viewers reported it; awaiting the club                                        | `hidden_at` set (orthogonal to status)                                                                               |
| not shown (rule) | setting `off`, or `club_only` and not the club's, or its service left the allow-list | computed at every read (`streamShows`, `streamPlay`)                                                                 |

## Events

| Event                                   | Source                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| attach a link                           | club staff, a player in the match, their verified guardian, or a Premium member ("fan") |
| attach a Duna camera; join with a token | the Duna capture path only (`trustedCapture`)                                           |
| touch (heartbeat)                       | the recorder, every 60 s                                                                |
| end; remove                             | the person who added it; club staff / moderators                                        |
| report                                  | any signed-in viewer except the adder                                                   |
| keep / remove after reports             | club staff (`sessions:write`)                                                           |
| change the event setting                | club staff                                                                              |
| mint / revoke a join token              | club, participant, guardian (never a fan)                                               |
| add / change / remove an allowed host   | super admin (router `stream-hosts`)                                                     |
| camera goes quiet for 6 h               | noticed by the next read or touch                                                       |

## Transitions

| From                 | Event                 | Guard                                                                                                                                                                                                                                                                                                                                                       | To               | Side effects                                                                                     |
| -------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------ |
| none                 | attach                | setting not `off` (and `club_only` only for the club); event open (`PUBLIC_STATUSES`); relation decided by the server; a fan needs Premium; ≤ 8 on the match; ≤ 2 links or ≤ 4 cameras per person per match; not a duplicate; link host allowed; camera video is the caller's; valid token for a second camera; adult for a second camera on a junior match | live             | token `uses + 1`; audit; revision bump                                                           |
| live (camera)        | no touch for 5 min    | —                                                                                                                                                                                                                                                                                                                                                           | lost (read only) | none written; the streams stamp changes so polls refresh                                         |
| lost                 | touch                 | last heard within 6 h                                                                                                                                                                                                                                                                                                                                       | live             | `capture_touched_at = now`                                                                       |
| live / lost (camera) | no touch for 6 h      | —                                                                                                                                                                                                                                                                                                                                                           | ended            | written by the next reader or touch (`writeDeadCaptures`), `ended_at` = the moment it went stale |
| live                 | end                   | adder or moderator                                                                                                                                                                                                                                                                                                                                          | ended            | audit                                                                                            |
| live / ended         | remove                | adder or moderator                                                                                                                                                                                                                                                                                                                                          | removed          | open reports closed `removed`                                                                    |
| live / ended         | third distinct report | `reportsToHide = 3`; not already hidden                                                                                                                                                                                                                                                                                                                     | hidden           | "stream-hidden" notice to the desk; earlier reports send "stream-reported"                       |
| hidden               | club keeps            | —                                                                                                                                                                                                                                                                                                                                                           | not hidden       | reports closed `kept`                                                                            |
| hidden / any         | club removes          | —                                                                                                                                                                                                                                                                                                                                                           | removed          | reports closed `removed`                                                                         |
| ended, removed       | touch                 | —                                                                                                                                                                                                                                                                                                                                                           | unchanged        | the phone is told `ended` / `removed`                                                            |

Join token: minted (15 min) → used any number of times while valid → expired by the clock or revoked. Allowed host: active → inactive (`removed_at`); a stream whose host is no longer allowed stops showing but its row is untouched.

### Step lists (model-check focus)

**`attachStream`** (one transaction): `loadStreamHostRules` (outside) → `lockMatch` (`FOR UPDATE` on the match) → token lookup (hash, match, not revoked, not expired) → `loadStreamContext` + `relationFor` + Premium → `attachRefusal` over the match's current rows (`rowsOfMatch`, which also writes dead cameras) → link verdict or camera ownership / duplicate check → `INSERT live_match_streams` (DB unique `(match_id, capture_ref)`) → `UPDATE live_stream_join_tokens SET uses = uses + 1` → audit → `bumpRevision`. Commit.

**Heartbeat, `touchStream`** (one statement, no transaction): `UPDATE live_match_streams SET capture_touched_at = now WHERE source_kind='duna_capture' AND capture_ref = ? AND added_by_person_id = ? AND status='live' AND last_heard > now − 6 h RETURNING id`. If nothing was touched: read the rows, `settled()` (which may write `ended` for a dead camera in its own transaction), answer `ended` / `removed` / `none`.

**Reading (lost and dead)**: every reader calls `rowsOfMatch` → `settled`: rows dead for 6 h are ended by `writeDeadCaptures` (`UPDATE … WHERE status='live' AND last_heard <= cutoff`), then `settleStaleCaptures` maps silent-for-5-min rows to `lost` in memory.

**`reportStream`** (one transaction): load the stream; refuse removed / off / own; `INSERT live_stream_reports ON CONFLICT DO NOTHING`; count unresolved reports; set `hidden_at` at the third; audit. Notices after commit.

### Every public read path, and the gate each applies

| Read path                                                                                                               | Gate applied                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loadPublicMatchStreams` (`public.live.matchStreams`)                                                                   | event status in `PUBLIC_STATUSES`; `publicStreams` → `streamShows` (setting, removed, hidden), a Fan stream only while its adder holds Premium now (F20), and `streamPlay` (allow-list, re-evaluated now) |
| `loadMatchStreams` / `describeMatch` (signed-in match page)                                                             | same `publicStreams`                                                                                                                                                                                      |
| `services/live/load.ts` (event pages, cards)                                                                            | rows with `status <> 'removed'`, then the same projection (not re-read line by line)                                                                                                                      |
| `loadEventStreams` (staff)                                                                                              | staff only: includes hidden streams and report counts                                                                                                                                                     |
| Recording of a Duna camera: `video-service.ts` `loadPublicVideos`, `loadMatchVideosForActor`, `loadVideoStudio.liveNow` | `withoutBarredLinkedVideos` → `videoLinksBarredFromPublic` (removed camera; unrelated uploader without Premium)                                                                                           |
| `loadVideoPlayback`                                                                                                     | `videoLinksBarredFromPublic` for a viewer who is not the owner, a linked player or a share-link holder; a share-link holder is refused a removed camera (F19)                                             |
| `match-social-service.ts` (comments on a live video, ~line 647)                                                         | `videoLinksBarredFromPublic`                                                                                                                                                                              |

## Who may cause each transition

| Role                                                 | May                                                                                                                              |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Club staff of the event's club (incl. coach, scorer) | attach as `club`; end / remove any (`isStreamModerator`); resolve reports; set the event setting (`sessions:write` via `manage`) |
| Player in the match; verified guardian               | attach, mint a join token, end / remove their own                                                                                |
| Premium member (adult)                               | attach a link as `fan`                                                                                                           |
| Any signed-in person                                 | report (once per stream)                                                                                                         |
| Signed-out visitor                                   | read only                                                                                                                        |
| Super admin                                          | the allow-list                                                                                                                   |
| Cron / webhook                                       | none; the provider's disconnect webhook changes the `videos` row, not the stream                                                 |

## Invariants

1. Status, relation, source kind valid; a link has `link_url` + `link_host` and no `capture_ref`, a camera the reverse: DB checks.
2. One stream per (match, camera video): DB partial unique `live_match_stream_capture_unique`.
3. An invited camera has an inviter with a non-fan relation: DB check.
4. One report per person per stream: DB unique. A resolution has `resolved_at`: DB check.
5. A removed or hidden stream is never in a public answer: code (`streamShows`), on every listed path.
6. A stream plays only if its host is allowed **now**: code (`streamPlay`), nothing stored.
7. At most 8 non-removed streams per match: code under the match row lock.
8. Token hashes unique: DB.

## Terminal states

removed. `ended` is terminal for play (a touch does not revive it) but can still become removed.

## Timeouts and background jobs

| Timer           | Value                                 | Where                                                                         |
| --------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| Recorder touch  | every 60 s                            | comment on `STREAM_POLICY.captureStaleMinutes`; client in the capture screens |
| Lost signal     | 5 min                                 | `STREAM_POLICY.captureStaleMinutes`                                           |
| Ended for good  | 6 h                                   | `STREAM_POLICY.captureDeadHours`                                              |
| Reports to hide | 3                                     | `STREAM_POLICY.reportsToHide`                                                 |
| Join token      | 15 min, ≤ 3 open per person per match | `joinTokenMinutes`, `maximumJoinTokensPerPersonPerMatch`                      |

No cron: dead cameras are ended lazily by the next read or touch.

## What the user sees

| State   | Player web (`components/live/match-streams.tsx`) | Player native                                | HQ (`components/events/desk-streams.tsx`) | Pro (`features/live/event/StreamsSheet.tsx`) |
| ------- | ------------------------------------------------ | -------------------------------------------- | ----------------------------------------- | -------------------------------------------- |
| live    | embed or "open outside", byline, service name    | not traced                                   | row with relation, reports                | same                                         |
| lost    | "lost signal"                                    | not traced                                   | not traced                                | not traced                                   |
| ended   | ended, recording if a Duna camera                | not traced                                   | ended time                                | same                                         |
| hidden  | none                                             | none                                         | "hidden", keep / remove                   | same                                         |
| removed | none                                             | recorder is told `removed` on its next touch | none (`status <> 'removed'` filter)       | none                                         |

## Interactions with other machines

- Videos: a Duna camera stream points at a `videos` row; `finishLiveVideo` ends the stream; removal bars the video from public reads (`video-link-gate.ts` relation `removed`). Different transactions.
- Event lifecycle: attaching needs an open event; finishing the event does not end streams.
- Matches: a stream is locked to its match row on attach; a match set aside for a replay keeps its streams on the voided match.
- Premium: checked when a fan attaches, at video playback, and (since F20) each time the stream list is read (`describeMatch` → `getDunaPlusEntitlement` for each Fan adder). The event snapshot's per-match stream count (`load.ts`) and the staff view's `showing` flag do not re-check it.

## If implicit: the explicit machine it should be

Store what is derived: `lost` (or `last_heard_at` exposed to every reader through one SQL view), and `hidden` as a status rather than a nullable timestamp next to status. Proposed states: live → lost ↔ live → ended; any → hidden → (kept → previous | removed); any → removed. Derived fields today: lost (`settleStaleCaptures`, `streamsStampSql`), dead (`isDeadCapture`, `writeDeadCaptures`, `touchStream`), hidden (`reportStream`, `resolveStreamReports`; read in `streamShows`, `operatorStream`), playable (`streamPlay` from `stream_allowed_hosts`).

## Gaps and risks noticed

1. **A pasted link is "live" until a person ends it.** Nothing ends link streams when the match is decided or the event finishes; days later the match page still lists a live stream. Misleading. Confirmed in code.
2. Fixed for the stream list (F20). Was: a fan's stream stayed listed after their Premium lapsed. Now `publicStreams` drops a Fan stream whose adder holds no Premium at read time. Still open: the event snapshot's "something to watch" count still counts it, and the match's streams version does not move when Premium lapses, so a client polling with a version sees the change at the next other change.
3. **`ended_at` is written lazily and back-dated.** A dead camera is ended by whichever read comes next; if no one opens the match, the row stays `live` in the database indefinitely, and staff exports or counts by stored status are wrong. Data. Confirmed in code.
4. **The provider's disconnect does not touch the stream.** `handleCloudflareLiveWebhook` moves the video to `processing` but the match stream reads `live` for up to 5 minutes, then `lost` for 6 hours. Misleading. Confirmed in code.
5. Fixed for share links (F19). Was: a video the club removed from a match still played through an existing share link. Now `loadVideoPlayback` refuses a share-link holder when the camera's relation is `removed`; the owner keeps their own access. Linked players (people in the match tagged in the video) still play it: by choice, they are filmed in it.
6. **Reporters cannot report again after "keep".** One report per person per stream for ever; three fresh accounts are needed to hide it again. By design; noted.
7. **Join tokens are multi-use for 15 minutes** (`uses` is only counted). Anyone who gets the code in that window adds a camera with the minter's standing, up to the per-match cap. Possible abuse on junior matches (an adult account is required, nothing else). Confirmed in code.
8. **Changing the setting to `off` hides every stream, including the club's, without ending them**; switching back shows them again as "live". Confusing. Confirmed in code.
9. **The allow-list is re-read on every public read**; removing a host silently drops every stream on it with no notice to the adder or the club. Confusing. Confirmed in code.
10. **Reads write.** `rowsOfMatch` → `settled` opens a transaction from a public read; the failure is swallowed (`live.streams.quiet_end_failed`), but a public page load can take the primary for a write. Low. Confirmed in code.
