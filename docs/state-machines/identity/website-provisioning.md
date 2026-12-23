# Club websites (brief)

**Kind today:** explicit (statuses with CHECK constraints, leases on the work, one publish at a time by a unique index). **Area:** identity. **Modelled in TLA+:** yes, `WebsiteChange`

## Where it lives

| Thing               | Where                                                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Site and its source | `website_sites`; `website_sources` (repository, folder, branch, hosting project, `live_commit`) in `packages/db/src/schema/website-sources.ts` |
| Change              | `website_changes.status`; the work on it in `website_change_work` (phase, lease, attempts, base and head commit)                               |
| Publish             | `website_publish_jobs.status`; versions in `website_publish_events` (append-only)                                                              |
| Actions             | `packages/api/src/services/website-workspace/workspace.ts`                                                                                     |
| Worker              | `worker.ts` `runWebsiteWork`; started by HQ after an action and by `/api/cron/websites`                                                        |

## Change

| From                  | Event                           | Guard                                                              | To                              |
| --------------------- | ------------------------------- | ------------------------------------------------------------------ | ------------------------------- |
| none                  | asked, or files sent over MCP   | manager or owner; for Duna's work, the plan is active with credits | `in-progress`                   |
| `in-progress`         | the editor asks something       |                                                                    | `asking` (nothing charged)      |
| `in-progress`         | the preview is ready            | built on what is live now                                          | `ready-for-review` (25 credits) |
| `in-progress`         | the preview is ready            | something else went live meanwhile                                 | `out-of-date` (25 credits)      |
| `in-progress`         | refused, or three attempts used |                                                                    | `failed` (nothing charged)      |
| `ready-for-review`    | another version goes live       |                                                                    | `out-of-date`                   |
| any open one          | asked for more, or updated      | not being published                                                | `in-progress`                   |
| any open one          | discarded                       | not being published                                                | `discarded`                     |
| `ready-for-review`    | its publish lands               |                                                                    | `published`                     |
| `published`, `undone` | an undo or a restore lands      | whether the version now live contains it                           | `undone` or `published`         |

## Publish, undo, restore

`queued` (the branch moves to the target, if it still holds what is live) → `deploying` (hosting builds it) → `published`, or `failed` (the branch goes back). One at a time per site.

## Who may cause each transition

Owners and managers ask, discard and update. Only an owner publishes, undoes and restores, each behind a confirmation. Duna staff connect a site.

## Invariants

Checked by `WebsiteChange`; see its header for the names.

1. Visitors only get changes an owner confirmed.
2. A ready preview is exactly what publishing it gives.
3. A discarded change never goes live, even from a worker that was half way.
4. Credits: nothing stays reserved after a round, and only a round that gave a preview is charged, once.
5. With nothing on its way, the branch, Duna's record and what visitors get agree, but for staff work not connected yet.
6. Work and publishes always end.

## Gaps and risks noticed

1. **Staff who push during a publish** can have their work replaced (F37). The runbook has the rule; no code can enforce it.
2. **The domain isn't re-checked by itself.** After the club adds its DNS records, someone presses connect again.
