# Website provisioning and domain connection (brief)

**Kind today:** mixed (statuses are free-text columns with no CHECK; a lease fences concurrent publishes; domain state is not stored, it is asked of the hosting provider each time). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing              | Where                                                                                                                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Site               | `website_sites.provisioning_status` (text, default `draft`; values written: `provisioning`, `deploying`, `published`, `needs-attention`), `publishing_revision_id`, `published_revision_id`, `publish_lease_id`, `publish_lease_expires_at`, `domain`. `packages/db/src/website-schema.ts` |
| Revision           | `website_revisions.status` (text, default `draft`; values seen: `draft`, `queued`, `preparing`, `generating`, `generated`, `deploying`, `published`, `failed`; `superseded` is an answer, not confirmed as stored), `lease_expires_at`, `deployment_id`, `error`                           |
| Workspace revision | `packages/db/src/schema/website-workspace.ts` (statuses include `published`, `undone`; CHECK ties them to `published_at`)                                                                                                                                                                  |
| Domain table       | `organization_domains.status`: `pending`, `verifying`, `active`, `failed`, `disabled`; kind `duna-subdomain`, `custom`, `purchased` (`packages/db/src/schema.ts`). Used by `operator-service.ts`, **not** by `connectWebsiteDomain`                                                        |
| Publish            | `packages/api/src/website-provisioning.ts` `publishWebsiteRevision`, `readPublishStatus`, `fencedPublishUpdate`, `websiteHostingReadiness`, `validatePublishPages`                                                                                                                         |
| Domain             | `website-provisioning.ts` `connectWebsiteDomain`, `normalizeWebsiteDomain`                                                                                                                                                                                                                 |
| Hosting check      | `packages/api/src/website-hosting-connection.ts` `assertWebsiteHostingConnection`                                                                                                                                                                                                          |
| Generation         | `packages/api/src/website-service.ts` `processPendingWebsiteRevisions`; cron `apps/hq/app/api/cron/websites/route.ts` (in `apps/hq/vercel.json`)                                                                                                                                           |

## States

Site: `draft` → `provisioning` (lease taken) → `deploying` (hosting accepted the deployment) → `published`, or `needs-attention`.

Domain (derived per call): not connected; added, not verified (DNS records returned); verified but misconfigured; ready (`verified && !misconfigured`).

## Events

| Event                    | Source                                                      |
| ------------------------ | ----------------------------------------------------------- |
| Publish                  | staff (a person confirms)                                   |
| Hosting finishes / fails | system: `readPublishStatus` polls the provider when HQ asks |
| Lease expires (10 min)   | time                                                        |
| Connect a domain         | staff                                                       |
| Pending generation       | cron                                                        |

## Transitions

| From                | Event                           | Guard                                                                                                       | To                                     | Side effects                                  |
| ------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------- |
| any but `deploying` | publish                         | row lock (`for update`); no unexpired lease; revision status in `draft`, `published`, `deploying`, `failed` | `provisioning`                         | lease 10 min, `publishing_revision_id`        |
| `provisioning`      | deployment requested            |                                                                                                             | `deploying`                            | revision `deploying`, `deployment_id`         |
| `provisioning`      | error before the request        |                                                                                                             | `needs-attention`                      | lease cleared                                 |
| `provisioning`      | error after the request         |                                                                                                             | stays fenced until reconciliation      | "uncertain deployment result"                 |
| `deploying`         | provider ready                  | lease still ours (`fencedPublishUpdate`)                                                                    | `published`                            | `published_revision_id`; revision `published` |
| `deploying`         | provider error                  |                                                                                                             | `needs-attention`                      | revision `failed`, "Retry publishing."        |
| `deploying`         | a newer publish holds the lease |                                                                                                             | answer `superseded`                    | none                                          |
| no domain           | connect                         | site is published; hosting reachable                                                                        | added / verified / ready (answer only) | `website_sites.domain` saved                  |

## Who may cause each transition

Staff who manage the website (scope not traced). The provider is polled, not a webhook. Cron handles generation only.

## Invariants

1. One publish at a time per site. Code: row lock plus lease.
2. A stale publish cannot overwrite a newer one. Code: every finishing write is fenced on the lease id.
3. A domain is connected only to a published site. Code (`connectWebsiteDomain` throws otherwise).
4. Status values are valid. **Not enforced**: both columns are free text.

## Terminal states

None; `published` and `needs-attention` both accept a new publish.

## Timeouts and background jobs

| What            | Value                                          | Where                                |
| --------------- | ---------------------------------------------- | ------------------------------------ |
| Publish lease   | 10 min                                         | `publishWebsiteRevision` (`600_000`) |
| Generation cron | `/api/cron/websites`                           | `apps/hq/vercel.json`                |
| Domain re-check | none; only when a person presses connect again |                                      |

## What the user sees

| State                  | Player web                    | Player native | HQ (Website)                                                    | Pro  |
| ---------------------- | ----------------------------- | ------------- | --------------------------------------------------------------- | ---- |
| `deploying`            | the previous published site   | none          | publishing progress (`readPublishStatus` via `website-data.ts`) | none |
| `published`            | the new site                  | none          | live address                                                    | none |
| `needs-attention`      | the previous site             | none          | "Hosting could not finish this revision. Retry publishing."     | none |
| domain not ready       | none                          | none          | DNS records to add, "DNS managed externally"                    | none |
| domain ready           | the site on the club's domain | none          | "Your domain is connected."                                     | none |
| hosting not configured | none                          | none          | readiness state from `websiteHostingReadiness`                  | none |

## Interactions with other machines

Website billing (`website-billing.ts`, credits) and templates (`schema/website-templates.ts`: `draft`, `available`, `retired`) sit beside this and were not traced. Club brand feeds the site's look.

## If implicit: the explicit machine it should be

Add CHECK constraints for the two status columns, and store the domain's state (`not-connected → pending-dns → verified → ready`, `failed`) with a last-checked time instead of deriving it on demand; the existing `organization_domains.status` vocabulary already fits.

## Gaps and risks noticed

1. **`deploying` is only left when someone looks.** `readPublishStatus` is called from HQ's website data loader; no cron polls the provider. If the person closes the tab, the site stays `deploying`, and `publishWebsiteRevision` refuses a new publish while the status is `deploying` regardless of the lease. Severity: stuck user. Confirmed in code (the guard is `provisioningStatus === "deploying"`); whether a later read always resolves it was not traced.
2. **An error after the deployment was requested leaves the site fenced** with no status change until "provider reconciliation"; that reconciliation is the same on-demand read. Severity: stuck user. Confirmed in code (comment and branch in `publishWebsiteRevision`).
3. **Free-text statuses.** A typo would be stored. Severity: latent wrong result. Confirmed in schema.
4. **The domain never becomes "ready" by itself.** After the club adds DNS records, nothing re-checks; `website_sites.domain` is saved on first connect even when unverified, so the site record names a domain that does not serve. Severity: confusing. Confirmed in code.
5. **Two domain stores.** `organization_domains` (with a real status) and `website_sites.domain` (a bare name) are written by different code. Severity: surfaces disagree. Confirmed in code.
