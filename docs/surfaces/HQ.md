# Duna HQ

`apps/hq` is the calm, dense browser workspace for owners, managers, coaches,
front-desk staff, scorekeepers, and accountants. It deploys as Vercel project
`suttonx/duna-hq`, project root `apps/hq`, with the connected domain
`https://hq.duna.coach`.

Duna Admin is implemented in the same application but has a separate role and
navigation boundary; see [`ADMIN.md`](ADMIN.md).

## Approved workspace design

HQ uses the approved [focused workspace](../design/duna-hq-focus-20261004.md):
a white canvas, black and grey text, an AI-first Home, and compact contextual
AI inputs on task pages. Primary navigation keeps the frequent modules visible;
More tools retains every secondary module. Business metrics and extra insights
remain available through disclosures on Home.

## Operator navigation

`apps/hq/components/navigation.ts` is the navigation source of truth and
`packages/core/src/hq-routes.ts` (`@duna/core/hq-routes`) holds every HQ
address. The groups follow `docs/design/tideline-4.1.1/ia-hq.md`; the
old-to-new table is `docs/plan/s2-route-map.md`.

| Group           | Items                                     | Primary ownership                                |
| --------------- | ----------------------------------------- | ------------------------------------------------ |
| Run the day     | Today, Schedule, Inbox                    | Daily state, schedule, arrivals, Concierge inbox |
| People and play | People, Team, Training, Events, Offerings | Organization operations and delivery             |
| Money and setup | Money, Club setup                         | Commerce, payouts, places, identity, first run   |
| Grow            | Website, Marketing, Reports               | Website, campaigns, audiences, promo codes       |

Settings and the personal account open from the account menu; Ask Duna opens
from the shell. Specialized routes supplement the list pages:

- `/setup/start` (first run) and `/money/setup` for organization activation;
- `/setup/places/*` for venue, court, availability, and layout workflows;
- `/setup/identity` for the club theme;
- `/events/*` and `/events?type=league` for competition operations;
- `/offerings/*` for catalog and inventory;
- `/people/*`, `/team/*`, and invitation routes for people;
- `/inbox/*` for the organization inbox;
- `/marketing/audiences/*` and `/marketing/promo-codes` for growth;
- `/money/*` for balance, transactions, payouts, refund policies and disputes;
- `/account` and `/settings` for the personal account and organization settings.

## Runtime and data path

Court availability accepts natural-language requests through the shared Ask
Duna conversation with the selected court and venue timezone. Recurring changes
use `operator.previewCourtScheduleChange` followed by an approved
`operator.changeCourtSchedule`: only requested day/time/date windows change,
other hours are preserved, and existing bookings and dated overrides remain.
The server rejects stale proposals, serializes saves with manual edits, and
records an audit entry. Blocking hours does not create sessions. Manual edits
must be saved before starting a court AI request.

HQ server components call `getServerCaller()` in `apps/hq/lib/api.ts`, which
resolves the WorkOS organization session and invokes the shared `AppRouter` in
process. Operator procedures require both an organization context and the
declared scope before any query or mutation runs.

The organization ID rendered by a page is not authority. Keep organization
resolution, membership activity, role mapping, and scope checks in
`packages/api`. The client may select or display an organization, but the
server must prove the actor is an active member.

HQ protocol routes exist for media upload, messaging cursor/SSE delivery,
LiveKit note tokens, Places/Mapbox proxies, venue-layout analysis, scheduled
event operations, and scheduled professional-data ingestion.

## Vercel and migrations

`apps/hq/vercel.json` runs the database migrator before the application build:

```text
pnpm --filter @duna/db migrate && pnpm build
```

That makes every HQ deployment a schema-sensitive release. A migration must be
forward-only, reviewed, tested against an isolated Neon branch, and compatible
with the concurrently deployed Web/native clients. Do not use a deployment to
discover whether unreviewed SQL is safe.

The same file declares event-operations and Sand-data crons. The current
schedule and manual checks are documented in
[`../OPERATIONS.md`](../OPERATIONS.md); the configuration file remains the
executable source of truth.

## Where to change code

| Need                         | Location                                                 |
| ---------------------------- | -------------------------------------------------------- |
| Route and server composition | `apps/hq/app/**`                                         |
| Operator shell/navigation    | `apps/hq/components/operator-shell.tsx`, `navigation.ts` |
| Reusable operator workflow   | `apps/hq/components/**`                                  |
| HQ-only parsing/view helper  | `apps/hq/lib/**`                                         |
| Organization contract/policy | `packages/api`                                           |
| Schema/transaction           | `packages/db`                                            |
| Schedule solver              | `packages/scheduling`                                    |
| Shared UI/token              | `packages/ui`                                            |
| On-the-go equivalent         | `apps/pro`                                               |

HQ and Pro should share typed operations, not copy business logic. HQ can offer
the deeper planning/editing experience; Pro should expose the focused field
action for the same server-owned object.

## High-risk workflows

- **Money:** amounts, fees, destination accounts, refunds, and ledger postings
  are server-owned and provider-confirmed.
- **Scoring:** authoritative-device state and append-only events survive
  reconnect/replay.
- **Publishing:** drafts and previews do not mutate public state until an
  explicit publish procedure succeeds.
- **People/minors:** guardian, consent, role, and scope checks are re-evaluated
  server-side.
- **Waivers & releases:** Settings owns the club-scoped library and immutable
  revisions. Imported files are review drafts; only reviewed text is published.
  See [`../WAIVERS_AND_RELEASES.md`](../WAIVERS_AND_RELEASES.md).
- **AI:** Duna AI produces proposals; publishing, messaging, pricing, and money
  require a fresh human confirmation.
- **Venue layout:** draft, preview, publish, and court creation are distinct
  states; preview must remain non-mutating.

## Team invitations and organization roles

The Team invitation flow makes a private claim link the primary handoff. It is
created without an email address or phone number, returned to the authorized
inviter immediately, and appears in Pending team access for the seven-day
claim window. Email and SMS are optional delivery channels for that same
claim link; a delivery failure never prevents the inviter from copying it.

Each organization has one active **Owner**: the Director who created the Duna
HQ organization. An Owner may invite additional Directors from Team. Those
Directors receive the Director staff role and its organization scopes, but do
not receive an `owner` membership. The Owner cannot be deactivated or moved to
another role. To change that person, the active Owner explicitly transfers
ownership to another active Director; the former Owner stays an active
Director. A database constraint enforces at most one active Owner.

Directors and Managers may invite Coaches, Managers, Front Desk, and
Accountants. Only the Owner may invite or promote a Director. The service
rechecks this rule, the organization boundary, and the role target
server-side; hiding a role in HQ is never the authorization boundary.

| Role       | HQ access                                                                                                                                            |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner      | The original Director with the protected `owner` membership. May invite/promote Directors and transfer ownership.                                    |
| Director   | Elevated operational and financial access, ordinary settings, and team administration. Multiple Directors may exist; they are not additional Owners. |
| Manager    | Operational settings and team invitations, but no Director creation or financial configuration.                                                      |
| Coach      | Read-only organization schedule, events, and catalog context; may take a payment at point of service.                                                |
| Front Desk | Registrations, schedules, event creation, leagues, tournaments, check-ins, and point-of-service payment collection.                                  |
| Accountant | Read-only access to money reports and financial records.                                                                                             |

Point-of-service collection uses the separate `payments:collect` capability.
It deliberately does not grant `payments:write`, which protects Stripe,
commerce, refunds, pricing, and other financial configuration routes.

### Super Admin organization access

The organization detail screen in Super Admin can grant an existing Duna user
access by email, or create a private-link/email invitation for someone who has
not joined Duna yet. It can assign **Director**, but that creates a Director
staff profile and its scoped manager membership—not another `owner`
membership. The original Owner remains protected until they transfer ownership
inside their HQ organization.

For a person and organization already linked to WorkOS, the grant creates or
keeps the matching WorkOS organization membership in the same operation. Duna
keeps the selected staff role, scopes, and Owner record as the authorization
source of truth; WorkOS roles never create an additional Duna Owner. Unless an
explicit provider role has been configured, WorkOS applies that environment's
default membership role. If either side has not been linked yet, Duna records
the role and returns `not-linked` rather than falsely claiming a WorkOS sync.
Production must set primary `DATABASE_URL`, `NEON_READ_ONLY_REPLICA`,
`WORKOS_API_KEY`, and `WORKOS_CLIENT_ID` for connected operation. The linked
grant and its permission checks stay on the primary; only latency-tolerant HQ
reporting and dashboard reads may use the replica.

## Local development

```bash
pnpm dev:hq
```

HQ runs on `http://localhost:3001`. Configure ignored
`apps/hq/.env.local` only with the variable groups required by the workflow.
Connected HQ must set `DUNA_DATA_SOURCE=database` and `DATABASE_URL`;
production also sets `NEON_READ_ONLY_REPLICA`. Visible demo metrics in a
connected environment are a release failure.

## Validation and release

```bash
pnpm --filter @duna/hq lint
pnpm --filter @duna/hq typecheck
pnpm --filter @duna/hq test
pnpm --filter @duna/hq build
pnpm test:e2e
```

Validate the changed role and a role that should be denied. For production,
verify migration success, exact deployment commit, WorkOS organization scope,
authenticated browser behavior, light/dark/glare/responsive states, and any
provider action. A root-page `200` does not prove the authenticated module or
its data is healthy.

## Shared bookings and open matches: club settings, split state on the schedule, balances owed with waive, and "who still owes for tonight?" for Ask Duna

Settings (shared payment on or off, the grace period, the open-match hold and cancel times) are under Settings, Business details. Amounts appear only for roles that may see money (`docs/product/shared-bookings.md`, "Who sees what").
