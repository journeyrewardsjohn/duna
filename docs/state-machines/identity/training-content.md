# Training programmes, events and content (brief)

**Kind today:** explicit (three `pgEnum` status columns), with archive kept as a timestamp beside the status. **Area:** identity. **Modelled in TLA+:** see README

These are real lifecycles, but simple ones: no payments, no timeouts, no webhooks. Traced at outline level only (`packages/api/src/training-service.ts` is over 6,000 lines).

## Where it lives

| Thing                          | Enum and values                                                                                                                  | Written by (`packages/api/src/training-service.ts`)                                                                                                                                                                                                               |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Programme                      | `training_program_status`: `draft`, `active`, `completed`, `archived`; `archived_at`                                             | `createTrainingProgram`, `archiveTrainingProgram` (`archived`), `restoreTrainingProgramArchive` (back to `draft`), `restoreTrainingProgramVersion`. A writer of `completed` was **not found** by name                                                             |
| Programme event                | `training_event_status`: `planned`, `ready`, `completed`, `cancelled`; `training_event_kind` (11 kinds)                          | `createTrainingProgramEvent`, `updateTrainingProgramEvent`, `removeTrainingProgramEvent`, `assignTrainingPracticePlan`, `recordTrainingOutcome` (`completed`); `cancelled` is set in the programme-version restore area (function not named here)                 |
| Content (drill, practice plan) | `training_content_status`: `draft`, `review`, `published`, `archived`; `training_visibility`: `organization`, `public`           | `createTrainingDrill`, `createTrainingPracticePlan` (`draft`), `updateTrainingPracticePlan` (accepts `draft`, `review`, `published`), `archiveTrainingPracticePlan`, `restoreTrainingPracticePlanArchive` (back to `draft`), `restoreTrainingPracticePlanVersion` |
| Athlete response               | `attendance_status`: `planned`, `attended`, `partial`, `excused`, `absent` (CHECK)                                               | `submitTrainingAthleteResponse`                                                                                                                                                                                                                                   |
| Newer tables                   | `packages/db/src/schema/training-programs.ts`, `training-drills.ts`, `training-scene-ai.ts` with their own routers and contracts | not traced                                                                                                                                                                                                                                                        |
| Product reference              | `docs/product/training.md`                                                                                                       |                                                                                                                                                                                                                                                                   |

## States

| Machine   | States                                                                                 |
| --------- | -------------------------------------------------------------------------------------- |
| Programme | `draft` → `active` → `completed`; any → `archived` → `draft` (restore)                 |
| Event     | `planned` → `ready` (a plan is assigned) → `completed` (outcome recorded); `cancelled` |
| Content   | `draft` → `review` → `published`; any → `archived` → `draft` (restore)                 |

## Events

| Event                                   | Source                                                                |
| --------------------------------------- | --------------------------------------------------------------------- |
| Create, edit, publish, archive, restore | coach / staff                                                         |
| Assign a practice plan to an event      | coach                                                                 |
| Record an outcome                       | coach                                                                 |
| Athlete responds                        | player                                                                |
| AI drafts a drill or programme          | system (`draftTrainingDrill`, `draftTrainingProgram`; a person saves) |

## Transitions

| From                      | Event                | Guard                          | To                                | Side effects                   |
| ------------------------- | -------------------- | ------------------------------ | --------------------------------- | ------------------------------ |
| content `draft`           | update with a status | role (not traced)              | `review` / `published`            | new version row; audit         |
| content any               | archive              |                                | `archived`                        | `archived_at`; audit           |
| content `archived`        | restore              |                                | `draft` (not the state it was in) | `archived_at` cleared          |
| event `planned`           | assign plan          |                                | `ready`                           |                                |
| event `planned` / `ready` | record outcome       |                                | `completed`                       | attendance count, block counts |
| programme any             | archive              | idempotent if already archived | `archived`                        |                                |
| programme `archived`      | restore              |                                | `draft`                           |                                |

## Who may cause each transition

Coaches and staff with the training scopes (not traced per procedure). Players only submit their own response. No webhook or cron.

## Invariants

1. Status is one of the enum values. DB enum.
2. Completed block counts lie between 0 and the planned count; attendance count is not negative. DB CHECK.
3. Athlete attendance status is in its list. DB CHECK.
4. Archive is reversible. Code.

## Terminal states

Event `completed`, `cancelled`. Programme `completed` (if reached). Nothing else is terminal.

## Timeouts and background jobs

None found.

## What the user sees

| State                      | Player web                                                 | Player native                                  | HQ                 | Pro                          |
| -------------------------- | ---------------------------------------------------------- | ---------------------------------------------- | ------------------ | ---------------------------- |
| content `draft` / `review` | none                                                       | none                                           | library, marked    | library, marked (not traced) |
| content `published`        | public drill pages when `visibility = public` (not traced) | assigned plans (`loadPlayerTrainingWorkspace`) | library            | library                      |
| event `planned` / `ready`  | none                                                       | upcoming training                              | programme calendar | session plan                 |
| event `completed`          | none                                                       | response prompt (not traced)                   | outcome recorded   | outcome recorded             |
| `archived`                 | none                                                       | none                                           | hidden, restorable | hidden                       |

## Interactions with other machines

Attendance vocabulary overlaps with `attendance.md` but is separate (`excused`, `partial` exist only here). A training event is not a calendar session; check-in does not match it. Health readiness is read by training screens (not traced).

## If implicit: the explicit machine it should be

Already explicit. Fold `archived_at` into the status history so restore can return to the previous state.

## Gaps and risks noticed

1. **No writer of programme `completed` was found** by name; a programme may stay `active` after its last event. Severity: dead state / confusing. Possible, not confirmed (the file was read by outline).
2. **Restore always lands on `draft`.** A published practice plan that is archived and restored is unpublished without saying so; assignments that pointed at it were not traced. Severity: confusing. Confirmed in code (`restoreTrainingPracticePlanArchive` sets `draft`).
3. **`review` has no reviewer.** `updateTrainingPracticePlan` accepts `review` as a value; no approval step or role distinction was found. Severity: dead-end state by convention. Possible, not confirmed.
4. **Two generations of training tables** (the enums in `schema.ts` and the newer `schema/training-*.ts`) may carry parallel statuses. Not traced.
5. **Training attendance and booking attendance never meet.** A player can be `attended` in a training response and unmarked on the session's roster. Severity: surfaces disagree. Confirmed in schema.
