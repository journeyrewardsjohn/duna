# Video uploads, live recordings, analysis runs and the visibility gate

**Kind today:** mixed (an explicit `videos.status` written by four independent actors; visibility is computed from six facts at read time). **Area:** competition. **Modelled in TLA+:** see README

## Where it lives

| Thing             | Data (`packages/db/src/schema.ts`)                                                                                                                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Video             | `videos.status` (draft, uploading, processing, ready, live, ended, failed, deleted), `source` (live, upload), `category` (practice, event, match, social), `match_id`, `event_id`, `started_at`, `ended_at`, `ready_at`, `failure_reason` |
| Visibility        | `videos.live_visibility` (public, link-only), `recording_visibility` (public, private), `published_to_profile`; `video_share_links`; `video_participants`                                                                                 |
| Upload parts      | `video_upload_parts`, `videos.r2_*` (multipart upload id, part size)                                                                                                                                                                      |
| Live provider     | `live_provider` (cloudflare, mux), `live_provider_input_id`, playback id / policy (public, signed)                                                                                                                                        |
| Music removal     | `music_removal_status` (not-requested, queued, processing, complete, failed, provider-required)                                                                                                                                           |
| Analysis run      | `video_analysis_runs.status` (queued, processing, ready, needs-review, failed, cancelled), `started_at`, `completed_at` (required for the four final values by a DB check)                                                                |
| Camera on a match | `live_match_streams` with `capture_ref = videos.id` (see `streams.md`)                                                                                                                                                                    |

Code: `packages/api/src/video-service.ts` (`createLiveVideo`, `finishLiveVideo`, `handleCloudflareLiveWebhook`, `reconcileCloudflareRecording`, `beginVideoUpload`, `resumeVideoUpload`, `presignVideoUploadPart`, `recordVideoUploadPart`, `completeVideoUpload` / `finalizeVideoUpload`, `abortVideoUpload`, `updateVideoPrivacy`, `createVideoShareLink`, `joinMatchAsCamera`, `leaveMatchCamera`, `loadPublicVideos`, `loadMatchVideosForActor`, `loadVideoPlayback`), `video-providers.ts`, `video-analysis-service.ts` (`requestVideoAnalysis`, `dispatchAnalysisRun`, `ingestVideoAnalysisWorkerResult`), `video-link-gate.ts` (`linkedVideoMayBePublic`, `videoLinkRelations`, `videoLinksBarredFromPublic`, `uploaderMayPublishLinkedVideo`), `account-deletion.ts` (the only writer of `deleted`). Callback route: `apps/web/app/api/video/analysis/route.ts`.

## States

| Video state | Meaning                                                            | Written by                                                                                              |
| ----------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| draft       | a live video or a reserved match camera before the camera connects | `createLiveVideo`, `joinMatchAsCamera`                                                                  |
| uploading   | multipart upload open                                              | `beginVideoUpload`                                                                                      |
| live        | provider says the input is connected                               | `handleCloudflareLiveWebhook` (`live_input.connected`)                                                  |
| processing  | broadcast over, recording not ready                                | `finishLiveVideo`, webhook `live_input.disconnected`                                                    |
| ready       | playable                                                           | `finalizeVideoUpload` (`WHERE status='uploading'`), `reconcileCloudflareRecording`                      |
| failed      | provider error, create failure, or aborted upload                  | `createLiveVideo` (catch), webhook `live_input.errored`, `beginVideoUpload` (catch), `abortVideoUpload` |
| ended       | in the check; read by `reconcileCloudflareRecording`               | **no writer found for `videos`** (`video-youtube-service.ts` line 541 writes a destination row)         |
| deleted     | account deleted                                                    | `account-deletion.ts`                                                                                   |

Analysis run: queued → processing (worker accepted the dispatch) → ready | needs-review | failed; a `processing` run silent for 2 hours goes back to queued on the next request. `cancelled` has no writer found.

## Events

| Event                                             | Source                                       |
| ------------------------------------------------- | -------------------------------------------- |
| go live, stop, join a match as a camera, leave    | owner (adult for public)                     |
| begin / resume / part uploaded / complete / abort | owner                                        |
| input connected / disconnected / errored          | provider webhook                             |
| recording ready                                   | noticed when someone opens playback          |
| change privacy, make a share link                 | owner                                        |
| request analysis                                  | owner (adult owner for a performance review) |
| analysis result                                   | worker callback                              |
| account deletion                                  | owner                                        |

## Transitions

| From               | Event              | Guard                                                                                                                          | To                                          | Side effects                                                                              |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| none               | begin upload       | storage configured; size within limit; quota; association valid; `uploaderMayPublishLinkedVideo` decides the stored visibility | uploading                                   | multipart upload opened                                                                   |
| uploading          | complete           | every part recorded and matching the authoritative list                                                                        | ready                                       | `ready_at`; conditional on `status='uploading'`; an already-ready upload answers the same |
| uploading          | abort              | owner                                                                                                                          | failed                                      | storage upload aborted; if the object was in fact complete the abort is refused           |
| none               | go live            | provider configured; quota                                                                                                     | draft                                       | live input created; share link when link-only                                             |
| draft / any        | input connected    | **none**                                                                                                                       | live                                        | `started_at` if empty; `failure_reason` cleared                                           |
| live / any         | input disconnected | **none**                                                                                                                       | processing                                  | `ended_at` if empty; duration                                                             |
| any                | input errored      | **none**                                                                                                                       | failed                                      | `failure_reason`                                                                          |
| draft / live       | owner stops        | owner; live source with an input                                                                                               | processing (keeps `ready` if already ready) | input disabled; overage reported; match camera ended                                      |
| processing / ended | playback opened    | a ready recording exists at the provider                                                                                       | ready                                       | playback id, duration, `ready_at`                                                         |
| any                | account deleted    | —                                                                                                                              | deleted                                     |                                                                                           |

## The visibility gate

`linkedVideoMayBePublic({relation, uploaderIsAdult, uploaderHasPremium})`:

| Relation of the uploader to the linked match / event              | May be public?                           |
| ----------------------------------------------------------------- | ---------------------------------------- |
| unlinked (no match or event)                                      | yes (the video's own visibility decides) |
| removed (its camera was taken off the match)                      | never                                    |
| club staff, participant, verified guardian, invited second camera | yes, if the uploader is an adult         |
| unrelated ("fan")                                                 | only an adult with Premium now           |

Applied twice: when writing (`createLiveVideo`, `beginVideoUpload`, `updateVideoPrivacy` force `link-only` / `private` when `uploaderMayPublishLinkedVideo` is false or the actor is not an adult) and when reading (`videoLinksBarredFromPublic` in `loadPublicVideos`, `loadMatchVideosForActor`, `loadVideoStudio.liveNow`, `loadVideoPlayback`, `match-social-service.ts`), so rows stored as public before the rule are covered.

## Who may cause each transition

| Role                                 | May                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------- |
| Owner of the video                   | everything on their own video                                               |
| Junior (not adult)                   | record and upload; never public (`ageBand === "adult"` required to publish) |
| Linked player (`video_participants`) | watch; set their own profile display (`updateVideoParticipantProfile`)      |
| Share-link holder                    | watch a private / link-only video                                           |
| Club staff                           | remove the camera from the match (see `streams.md`), which bars the video   |
| Provider webhook                     | live, processing, failed                                                    |
| Worker callback                      | analysis run result                                                         |
| Super admin                          | quotas, allowances, overview                                                |

## Invariants

1. Status, source, category, visibility values: DB checks. `event` needs `event_id`, `match` needs `match_id`: DB check.
2. `finalizeVideoUpload` only moves `uploading → ready`: conditional update.
3. A non-adult's linked or unlinked video is never stored public: code at each of the three writers.
4. A barred linked video is absent from every public list: code, the five readers named above.
5. Final analysis statuses carry `completed_at`: DB check.
6. One camera stream per (match, video): DB unique (in `live_match_streams`).

## Terminal states

deleted. `ready` and `failed` are terminal by intent, but the webhook handler can still overwrite them (gap 1).

## Timeouts and background jobs

| Timer                            | Value                                                                           | Where                                                 |
| -------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Stale analysis run               | 2 hours in `processing` → re-queued on the next request                         | `requestVideoAnalysis`                                |
| Recording ready                  | no timer: checked when playback is opened                                       | `reconcileCloudflareRecording` in `loadVideoPlayback` |
| Abandoned upload                 | none found                                                                      | —                                                     |
| Draft live video never connected | none found                                                                      | —                                                     |
| `/api/cron/player-media` (`*/2`) | player media workflows (`processPendingPlayerMediaWorkflows`), not video status | `apps/web/vercel.json`                                |

## What the user sees

| State      | Player web                                                   | Player native (`video-studio.tsx`, read only, 11.5k lines, not traced in full) | HQ             | Pro (`coach-video.tsx`) |
| ---------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------ | -------------- | ----------------------- |
| uploading  | none                                                         | progress, resume after restart (`video-offline.ts` queue)                      | none           | not traced              |
| processing | not in public lists                                          | "processing"                                                                   | admin overview | not traced              |
| ready      | playable on match / event / profile if public and not barred | library                                                                        | admin overview | playable                |
| live       | live card if `live_visibility = public` and not barred       | broadcasting                                                                   | none           | not traced              |
| failed     | none                                                         | failure with reason                                                            | admin overview | not traced              |
| barred     | absent                                                       | still in the owner's library                                                   | none           | none                    |

## Interactions with other machines

- Streams: `joinMatchAsCamera` reserves a `draft` video and attaches a camera stream; if the attach fails the draft is deleted or marked (not traced line by line); `finishLiveVideo` ends the stream; `leaveMatchCamera` removes the reservation while still `draft`.
- Recording: one row carries the broadcast (`live`) and then its recording (`processing → ready`); `live_visibility` governs the first, `recording_visibility` the second.
- Analysis: `requestVideoAnalysis` reuses an active run or creates one (its exact preconditions on the video were not traced); results are written by the worker callback, idempotent on a final status.
- Premium: read at every public read for unrelated uploaders (`getDunaPlusEntitlement`).
- Quota and overage: `reportOrganizationVideoOverage` after a live ends.

## If implicit: the explicit machine it should be

Give the provider webhook a guarded transition table (`connected` only from draft / processing-after-drop; `disconnected` only from live; `errored` only from draft / live) and store a single `visibility_effective` (or one SQL view) so no reader re-implements the gate. Scattered facts today: uploader age (`actor.ageBand`, re-read nowhere at read time), relation (`videoLinkRelations` over `team_members`, `registrations`, `guardianships`, club staff, `live_match_streams`), Premium (`getDunaPlusEntitlement`), stored visibility columns, share links, linked players.

## Gaps and risks noticed

1. **Provider webhooks overwrite any status.** `live_input.connected` sets `live`, `disconnected` sets `processing`, `errored` sets `failed`, each with no `WHERE status` guard and no event de-duplication. A late or repeated `connected` after the recording is `ready` (or after `deleted`) turns it back to `live`; a late `errored` fails a ready video. Wrong state / privacy (a deleted video listed as live). Possible, not confirmed (depends on provider ordering).
2. **A brief network drop ends the broadcast in the data.** `disconnected` sets `processing` and `ended_at`; on reconnect `connected` sets `live` again but `ended_at` stays, so duration and overage are computed to the first drop. Wrong usage numbers. Confirmed in code.
3. **`processing → ready` only happens when someone opens playback.** Lists and the studio show "processing" until then; nobody is told the recording is ready. Confusing / stuck. Confirmed in code.
4. **No expiry for `uploading` or never-connected `draft` rows.** An upload abandoned by a crashed app stays `uploading` and keeps its storage parts; a reserved match-camera draft keeps its live stream row "live" (then `lost`, then `ended` after 6 h). Data / cost. Confirmed by search (no cleanup found).
5. **`ended` and `cancelled` (runs) are never written.** Dead values. Confirmed by search.
6. **Share-link holders and linked players are exempt from the gate** (`loadVideoPlayback`), including for a camera the club removed. Policy gap for junior matches. Confirmed in code.
7. **Age is checked when writing, not when reading.** A video stored public by an adult stays public; the gate's `uploaderIsAdult` is not re-evaluated in `videoLinksBarredFromPublic` (it only looks at `removed` and `unrelated` without Premium). Fine unless an account's age band is corrected later. Possible.
8. **A participant who withdraws or is removed from a team** changes the uploader's relation to `unrelated`; their public video disappears from the match without notice (and reappears with Premium). Confusing. Confirmed in code (relation is recomputed at read).
9. **The analysis dispatch marks `processing` only if the worker answers**; a failed dispatch leaves `queued` with nothing retrying until the owner asks again. Stuck user. Confirmed in code.
10. **`finishLiveVideo` runs four writes in `Promise.all`** (status, audit, overage, YouTube destinations) with no transaction; a failure in one leaves the others applied. Low. Confirmed in code.
