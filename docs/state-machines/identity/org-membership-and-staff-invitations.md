# Organisation membership and staff invitations

**Kind today:** mixed (invitation status is explicit but expiry is derived on read; a staff member's access is an `active` boolean per role row, mirrored to the identity provider). **Area:** identity. **Modelled in TLA+:** [`StaffInvitation.tla`](../tla/StaffInvitation.tla)

`packages/db/src/schema/invites.ts` is the SMS invite log (`invite_sms_messages`, statuses `previewed`, `blocked`, `sending`, `sent`, `delivered`, `failed`, `not-configured`), not staff invitations. `packages/api/src/club-staff.ts` only reads (`activeClubStaff`, `isClubStaff`).

## Where it lives

| Thing                      | Where                                                                                                                                                                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staff role rows            | `organization_memberships` (`role` enum `org_role`: `owner`, `manager`, `coach`, `front-desk`, `scorekeeper`, `accountant`; `active` boolean); unique `(organization, person, role)`; partial unique: one active `owner` per organisation                                                    |
| Day-to-day role            | `organization_staff_profiles.staff_role` (includes `director`, which maps to membership role `manager`), `active`                                                                                                                                                                            |
| Staff invitation           | `organization_staff_invitations`: `status` (`pending`, `claimed`, `expired`, `cancelled`; CHECK), `role` (`coach`, `director`, `manager`, `front-desk`, `accountant`), `delivery_status` (`not-configured`, `queued`, `sent`, `failed`), `invite_token` (unique), `expires_at`, `claimed_at` |
| Member / player invitation | `organization_invitations` (same four statuses and delivery statuses)                                                                                                                                                                                                                        |
| Club member                | `organization_participants.status` (`active`, `inactive`, `pending`), `relationship` (`player`, `member`, `guardian`)                                                                                                                                                                        |
| Create staff invitation    | `packages/api/src/operator-service.ts` `createStaffInvitation`                                                                                                                                                                                                                               |
| Read / claim               | `operator-service.ts` (invitation read by token, around the `claimStaffInvitation` function), `claimStaffInvitation`                                                                                                                                                                         |
| Change role / deactivate   | `operator-service.ts` `updateStaffProfile`                                                                                                                                                                                                                                                   |
| Ownership                  | `operator-service.ts` `transferOrganizationOwnership`                                                                                                                                                                                                                                        |
| Super-admin grant          | `packages/api/src/organization-access-service.ts` `grantOrganizationAccess`, `resolveWorkOSMembershipRoleSlug`, `synchronizeWorkOSMembership`                                                                                                                                                |
| Player invitation          | `operator-service.ts` `createPlayerInvitation`; `event-operations-service.ts`; `services/invites/subjects.ts`                                                                                                                                                                                |

## States

Staff invitation:

| State       | Meaning         | Data                                                                                                                        |
| ----------- | --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `pending`   | Link is live    | `status = 'pending'` and `expires_at > now`                                                                                 |
| expired     | Link is too old | **derived**: `status = 'pending'` and `expires_at <= now` (the stored value `expired` is not written for staff invitations) |
| `claimed`   | Accepted        | `status = 'claimed'`, `claimed_by_person_id`, `claimed_at`                                                                  |
| `cancelled` | Revoked         | **no writer found** for staff invitations                                                                                   |

Delivery (separate): `queued` → `sent` / `failed` / `not-configured`.

Staff access: no row → role row `active = true` → `active = false` (row kept).

## Events

| Event                     | Source                                                   |
| ------------------------- | -------------------------------------------------------- |
| Invite a team member      | owner / manager                                          |
| Delivery attempt finishes | system (email / SMS provider answer in the same request) |
| Open the link             | invitee                                                  |
| Accept                    | invitee (signed in)                                      |
| Time passes 7 days        | time                                                     |
| Change role, deactivate   | owner / manager                                          |
| Transfer ownership        | owner                                                    |
| Grant access              | super admin                                              |

## Transitions

| From        | Event             | Guard                                                            | To                                                                  | Side effects                                                                                                                                                                                                                                 |
| ----------- | ----------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (none)      | invite            | actor may manage the team                                        | `pending`                                                           | `expires_at = now + 7 days`; delivery attempted; `delivery_status` updated; the private link is returned                                                                                                                                     |
| `pending`   | accept            | `status = 'pending'` and `expires_at > now` (conditional update) | `claimed`                                                           | one transaction: upsert `organization_memberships` (`active = true`), upsert `organization_staff_profiles`, audit; then the club is opened with the identity provider (`openStaffClubsForPerson`), whose failure never undoes the acceptance |
| `claimed`   | accept again      | the same person                                                  | unchanged                                                           | nothing is written; the provider is tried again                                                                                                                                                                                              |
| `pending`   | accept            | expired, or already claimed                                      | unchanged                                                           | error "already accepted" / "no longer active"                                                                                                                                                                                                |
| `pending`   | 7 days pass       |                                                                  | expired (derived)                                                   | none                                                                                                                                                                                                                                         |
| active role | change role       | only the owner deactivates a director                            | other role rows `active = false`, new role active                   | one transaction (`updateStaffProfile`)                                                                                                                                                                                                       |
| owner       | transfer          | target eligible                                                  | new owner active; former owner becomes an active manager (director) | one transaction; the old owner row is deactivated first so the unique index holds                                                                                                                                                            |
| any         | super-admin grant | an active owner is replaced only as director                     | role active                                                         | `synchronizeWorkOSMembership` runs **before** the database transaction                                                                                                                                                                       |

## Who may cause each transition

| Role               | May                                                             |
| ------------------ | --------------------------------------------------------------- |
| Owner              | invite, change roles, deactivate anyone, transfer ownership     |
| Manager / director | invite and manage staff below director (exact scope not traced) |
| Invitee            | accept                                                          |
| Super admin        | grant access                                                    |
| Webhook, cron      | none                                                            |

## Invariants

1. Exactly one active owner per organisation. DB partial unique index (`organization_active_owner_unique`) gives "at most one"; "at least one" is by code (`transferOrganizationOwnership`, `updateStaffProfile` leaves the owner row alone).
2. An invitation is claimed at most once. Code: conditional update on `status = 'pending'` inside the transaction.
3. An expired link grants nothing. Code: `expires_at > now` in the same update.
4. Invitation token is unique. DB unique.
5. Whoever is active staff can open the club in HQ. Two systems: Duna's roster decides; `services/staff-access` `openStaffClubs` adds what the provider lacks after an acceptance and again whenever HQ lists a person's clubs. The other way round (a provider membership without a Duna role) grants nothing to someone who had a role taken away (`context.ts` `resolveWorkOSActor`).

## Terminal states

`claimed`. (`cancelled` and stored `expired` would be terminal; nothing writes them for staff invitations.)

## Timeouts and background jobs

| What                  | Value                               | Where                   |
| --------------------- | ----------------------------------- | ----------------------- |
| Staff invitation life | 7 days                              | `createStaffInvitation` |
| Expiry job            | none; derived when the link is read |                         |

## What the user sees

| State    | Player web                                                                     | Player native | HQ                                                                               | Pro                  |
| -------- | ------------------------------------------------------------------------------ | ------------- | -------------------------------------------------------------------------------- | -------------------- |
| pending  | invite page with the role and club                                             | none          | Team list: invited, delivery `sent` / `failed` / `not-configured`, copyable link | none                 |
| expired  | invite page says it is no longer active                                        | none          | Team list still reads the stored `pending` (list query returns the raw status)   | none                 |
| claimed  | on to Duna HQ, open on the club (`/welcome/open`); a short tour the first time | none          | team member shown                                                                | staff tabs available |
| inactive | loses the club in the switcher (not traced)                                    | same          | shown as inactive                                                                | same                 |

## Interactions with other machines

| Other machine      | Direction                    | Where                                           | One transaction?         |
| ------------------ | ---------------------------- | ----------------------------------------------- | ------------------------ |
| Identity provider  | writes                       | `synchronizeWorkOSMembership`                   | no (external call first) |
| Messaging delivery | calls                        | `createStaffInvitation` (email / SMS)           | no                       |
| Team pay           | reads / writes staff profile | `services/team-pay/pay-service.ts`              | not traced               |
| Account deletion   | reads                        | ownership blocker in deletion readiness         | no                       |
| Check-in           | reads                        | `staffAccess` uses scopes derived from the role | n/a                      |

## If implicit: the explicit machine it should be

`invited → accepted | expired | revoked`, with `expired` stored (by a job or at read) and `revoked` reachable. Fields today: `status` (set in `createStaffInvitation`, `claimStaffInvitation`), `expires_at` (set in `createStaffInvitation`, read where the invitation is loaded by token and in `claimStaffInvitation`), `delivery_status` (set twice in `createStaffInvitation`).

## Gaps and risks noticed

1. **A staff invitation cannot be revoked.** No code sets `cancelled` on `organization_staff_invitations` and no revoke or resend procedure was found; a link sent to the wrong address stays valid for 7 days. Severity: wrong result (access granted to the wrong person). Confirmed (no writer found in `packages/api/src`).
2. **Expired is computed in one place only.** The token read derives `expired` from `expires_at`; the HQ team list query returns the stored `pending`. Surfaces disagree after day 7. Severity: confusing. Confirmed in code (list at `operator-service.ts` selects `status` as stored); UI mapping not traced.
3. **Claiming reactivates a role that was deliberately turned off.** `claimStaffInvitation` upserts the membership with `active = true`; an old pending link accepted after the owner deactivated that person restores access. Severity: wrong result. Confirmed in code.
4. **Provider sync is outside the transaction.** `grantOrganizationAccess` calls `synchronizeWorkOSMembership` first; if the database transaction then fails, the provider says member and Duna does not (and `not-linked` people are never synced later). Severity: surfaces disagree. Confirmed in code.
5. **The invitation's delivery state is written after the insert, without a guard.** A failure in the provider call is caught, but a crash between the insert and the update leaves `queued` for ever (no retry job found). Severity: stuck / confusing. Possible, not confirmed.
6. **`scorekeeper` cannot be invited.** `org_role` has it; the invitation role CHECK does not. Severity: missing path. Confirmed in schema.
7. **`organization_participants.status = 'pending'`** exists; who approves a pending member was not traced. Severity: unknown. Not found.
