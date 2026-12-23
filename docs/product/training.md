# Training: programs, practice plans, drills and scenes (B4, B5, B6a)

Dated 28 November 2026. The services behind `operator.trainingPrograms`,
`player.trainingPrograms`, `operator.trainingDrills`,
`player.trainingDrills` and `public.trainingDrills`. Shapes are frozen in
`packages/api/src/contracts/training-programs.ts` and
`contracts/training-drills.ts` (W3-0); the procedures are listed in
[`docs/API.md`](../API.md). Code: `packages/api/src/services/training-programs/`,
`services/training-drills/`, and the pure scene model in
`packages/core/src/training-scene/` (`@duna/core/training-scene`).

## What each thing is

- **Program**: a season or block a club runs (and sells through a linked
  catalog offering: `catalogItemId`, never a second price model). It has a
  date range and time zone, weekly practice slots (weekday, wall-clock start
  and end, every N weeks, venue and courts), date exceptions (blackout,
  break, tournament, travel), coaches (one lead, assistants limited to some
  weekdays), athletes, and a week-by-week plan (phase and planned load).
  States: draft → active → completed; draft | active → cancelled (stored as
  `archived` + `cancelled_at`, reported as `cancelled`). An active program
  past its end date reads as `completed`.
- **Session**: one `training_events` row: a practice generated from a slot,
  or a one-off (`source: manual`) of any kind. It carries coaches, and either
  a practice plan version, a focus with an estimated load, or nothing.
  planned → ready (plan or focus, and a coach) → completed (after-practice
  record); planned | ready → cancelled (row and reason kept).
- **Practice plan**: what a coach runs on the day: blocks on a timeline
  (lane per court or "all", start minute, duration, transition, intensity,
  focus, a drill reference pinned to a version, estimates). Every save is a
  new immutable version; a session keeps the version it was given. Totals
  are computed, never stored from the client: load = duration-weighted mean
  of `intensity × 9.2`; work is any minute with a block at intensity 5+;
  focus mix is by drill and game minutes.
- **Drill**: the club's own (`club`), a coach's own (`personal`, "My
  drills"), Duna's library (`duna`), or bought (`purchased`, derived from
  complete purchases or licences). Every save is a new version; plans pin a
  version.
- **Scene**: the drill's court picture and movement as a v2 document
  (`duna.drill/2`: court, people, slots on named spots or pinned metres from
  the net centre, balls, steps with contact and movement verbs, rotation,
  teaching layer). One per drill version, validated by
  `validateTrainingScene` (never executed, capped at 64 KB, depth 12, 40
  people, 60 steps). `resolveTrainingScene` is the read a 2D or 3D player
  needs (everything in metres, captions filled in).

## The drill editor (H-DRILL)

`/training/drills/create` and `/training/drills/[id]/edit` open one editor
(`apps/hq/components/training/drill-editor.tsx`), on the design system. It
edits the stored `duna.drill/2` document itself, one pure operation at a
time (`scene-draft.ts`), so whatever it does not touch (rotation, cues,
zones, named spots, arcs) survives a save exactly.

- **The court is the canvas**: the design system's own drawing
  (`SceneSvg` / `buildDrawing` from `@duna/ui/tideline/training-scene`, the
  same timeline the player animates) on a fixed frame (court plus free
  zone), with a real button over every person, piece of equipment and
  pinned path end. Drag to place; Tab to a mark and use the arrow keys
  (half a metre, Shift for 10 cm); Delete removes it. "Setup" places people
  (they are pinned in metres); a step draws its paths: pick a verb, who,
  then who or where.
- **List equivalent**: every step is said in words ("Step 2: P2 (Setter)
  sets to P1 (Passer)"), people and equipment are listed with where they
  stand, and each action can be added and changed with three selects
  (who, does, to: a person, equipment, a named spot or area, a point).
- **Timeline**: steps with the player's computed durations; a step can wait
  for everything before it plus a gap; moves and holds can take seconds.
- **Play** runs `ScenePlayer` on the draft. **Undo / redo** with the buttons
  or Ctrl or Cmd + Z (Shift + Z, or Ctrl + Y, to redo); typing in one field
  is one step. The draft is kept on the device while you work (restore or
  discard it next time); leaving with unsaved changes asks first. Saving is
  blocked, with the reasons listed, while the drawing has errors.
- **Details** carried in the scene too: name (title), purpose (objective),
  minutes, intensity, level, focus, players, tags (`meta.tags`), success
  criteria (`teaching.successCriteria`), court type and net (preset or a
  height 2.00–2.50 m).
- **Describe a drill** (Ask Duna): `operator.trainingDrills.describe` reads
  the words (players, minutes, level, court), runs the training
  methodologist (no template fallback), converts its sketch with
  `convertLegacyTrainingScene` and validates it; the coach sees it playing
  with what was assumed, then uses it (it goes into the editor; undo takes
  it back) or discards it. Nothing is saved until the coach saves. Kill
  switch `training.describeDrill`; without Duna's AI it says "not
  configured"; the demo club answers with an example and says so.
- **What the classic studio did, and what does it now.** The classic
  editor (any coach with `training:write`) had two AI actions:
  - _Interpret with Sol_: the coach's hand drawing (phases, people, ball
    entries, ordered actions) and notes went to the training methodologist,
    which wrote the title, summary, how to run it, coaching cues, scoring and
    a progression (simplify, progress, where it fits, next drill). Now
    **Write the coaching notes with Duna** in the editor (new and edit):
    `operator.trainingDrills.interpret` sends the same methodologist the
    drawing in words (who starts where, every step) and the coach's notes,
    and proposes the purpose, summary, coaching points, success criteria
    and how to run, simplify and progress it, as a before / after the coach
    uses (undoable) or discards. "Describe a drill" covers the other
    direction (words to a drawing). Same kill switch and AI as describe.
  - _Render storyboard_: sent the drill to an outside image model
    (`createHiggsfieldImage`, `gpt_image_2`) for a still "storyboard"
    picture, marked "AI-generated, review before sharing". Now the drill's
    **Step sheet** (`/training/drills/[id]/print`): one court drawing per
    step from the scene renderer itself, with the purpose and coaching
    points, to print or save as a PDF from the print dialog. No image
    model, no provider, and it always matches what plays.
- **Duplicate** (`?copy=<id>`, not for purchased drills), **archive /
  restore** (`operator.trainingDrills.archive`, the people who may edit it;
  archived drills leave the library and are listed with "Show archived
  drills"), **use in a plan**, and **import**: paste a v2 scene, or an older
  drill, converted with what changed said plainly.
- On a phone the court can't be drawn on (it says so); steps, details and
  Play work. Training's capability switches
  (`components/training/training-capabilities.ts`) offer describe and
  archive only when their procedures exist; a guard test checks each is
  wired.

## What each role can do

| Role               | Programs                       | Sessions                                                                       | Practice plans         | Drills                                                                |
| ------------------ | ------------------------------ | ------------------------------------------------------------------------------ | ---------------------- | --------------------------------------------------------------------- |
| Owner, manager     | create, edit, activate, cancel | everything                                                                     | everything             | edit any club drill, list, buy for the club                           |
| Coach              | read                           | add, cancel, coaches, plan, conflicts, after practice — on programs they coach | create; edit their own | create; edit their own; share personal → club; list in their own name |
| Front desk         | read schedules                 | read schedules                                                                 | no                     | no                                                                    |
| Athlete / guardian | own programs (not drafts)      | own schedule (and a verified junior's)                                         | no                     | published Duna, listed, or used in their program                      |

Another club's ids answer `NOT_FOUND`. Duna and purchased drills are
read-only. Archiving and restoring follow editing. What the club paid for
a store drill (`purchases[].price`) is club money: only `payments:read`
roles get it (docs/product/money-visibility.md). Nothing public is added beyond `public.trainingDrills.store` and
`listing` (the contract's storefront).

## Generating sessions

`activate` and every later `update` of an active program regenerate future
practices from the slots minus exceptions (`schedule.ts`, pure, tested
across daylight-saving changes). A session someone relied on (athlete
responses, an outcome, a plan or focus, a substitute, a coverage request, any
status but planned) is never moved or deleted: it stays, the audit row
counts it as "left for review", and if an exception now covers it the
conflicts read shows it. Untouched future practices that no longer fit are
removed; cancelled ones keep their slot. Running it twice changes nothing.

## Who's coming (migration `0160_session_answers`)

John's ask, 2026-12-22: "I'm in" and "Can't make it" really work.

- **Who answers**: everyone on the program, for themselves, and a verified
  guardian for their junior. On the web under Tryouts and teams and on the
  team page; in the Player app on Home (the next one without an answer),
  Training and the team page.
- **"I'm in"** is saved at once. **"Can't make it"** asks for a reason (not
  feeling well, injured, school, family, travel, something else) and takes a
  short note. Both can change until the session starts.
- **A session that moves asks again.** An answer is about the time it was
  given for; after a move it no longer counts, and an answer sent from a page
  that still shows the old time is refused with a sentence saying so.
- **Cancelled and started sessions** take no answers.
- **Coaches** see the counts, then who can't make it and why, on the practice
  page in HQ. The front desk sees the counts and the answers, never the
  reasons. Teammates see nothing of each other's answers.
- **After practice**, those who said they're in are proposed as present; the
  coach still confirms the record.
- A team's sessions stay hidden from a player until they open their result.

Procedures: `player.trainingPrograms.coming`, `.answerSession`,
`operator.trainingPrograms.sessionAnswers`. The shared words are in
`packages/core/src/session-answers.ts`. Model: `SessionAnswers.tla`. Not
built: reminders to people who have not answered, and answers in the Pro app.

## Conflicts

Computed on every read, never stored: a practice on an exception date, a
coach's blackout or approved time off (team availability), a court closure
(facility play stops). A decision is kept on the session
(`external_load.conflictResolutions`): `drop-practice` cancels it,
`keep-both` records the choice, `ask-cover` opens a coverage request (with
the named substitute asked), `move-practice` moves it to the day after the
blocking period at the same local time, inside the program.

## Review and the store

`submitForReview` runs two automatic checks on the latest version: the scene
validates, and the text and scene carry no personal data (emails, phone
numbers, handles, photo links). Both pass → `in-review` (waiting for Duna
review); otherwise `changes-requested`. Duna's decision has no procedure yet.
A listing is `pending-review` until the drill is approved, then `listed`.
The store and purchases honour the `training.storefront` kill switch. Paid
listings need the owner's marketplace fee (`TRAINING_MARKETPLACE_FEE_BPS`);
without it they answer "not configured". A free purchase completes at once;
a paid one stays pending until checkout (no money moves here).

## What happens to existing club data

Nothing is deleted or rewritten.

- **Programs** made by the legacy training workspace live in the same
  tables. Reads derive weekly slots from `recurrence` (days, start,
  duration, interval), exceptions from `milestones` (tournament, travel,
  break; assessments are not exceptions) and `recurrence.excludedDates`
  (blackouts), and the lead coach from who led most sessions. The first
  write (update, activate) copies them into the W3 tables once, under an
  advisory lock with an audit marker `training-program.legacy-copied`.
  Legacy `ai-draft` sessions are kept and never duplicated. New writes keep
  `recurrence` and `milestones` in step so the old page still lists them.
- **Practice plans** are read as they are: unknown block kinds read as
  `custom`, missing assumptions read as 8 athletes, 1 court, 3 balls.
- **Drills** keep their v1 scene in `training_drills.choreography`. Reads
  convert it on the fly (`source: converted`); the first write (a new
  version or a review) stores it once in `training_drill_scenes`, audit
  marker `training-drill.legacy-scene-converted`. Drills saved by the new
  service are not shown by the old HQ training page (its snapshot shape is
  different); the new screens replace it. The classic drill studio and its
  court editor were removed in H-DRILL; their addresses open the drill
  editor, which opens converted drills with a note of what changed.

## Logging

`log.info` events `training-programs.*` and `training-drills.*` carry ids,
counts and states only — never names, notes, scene text or messages. Audit
rows carry hashes of what changed, never coach notes.
