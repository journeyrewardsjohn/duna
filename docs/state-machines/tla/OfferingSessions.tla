--------------------------- MODULE OfferingSessions ---------------------------
(***************************************************************************)
(* An offering on set dates and the sessions it puts on the calendar.      *)
(* Two people in the club change its dates and its coaches (guest coaches  *)
(* here: a name with no hours, so they can run every date they are chosen  *)
(* for), take guests off the team, and put it on sale, while a player      *)
(* books.  A session is a row of its own; saving the offering and bringing *)
(* the rows in line are two transactions, and the second is planned from a *)
(* read made before it.                                                    *)
(*                                                                         *)
(* Code modelled: packages/api/src/catalog-session-fit.ts                  *)
(* (syncSessionsToSchedule, applyPlan, assertSessionsFitCoaches),          *)
(* catalog-service.ts (updateCatalogItem, setCatalogItemStatus),           *)
(* catalog-checkout.ts (the first booking picks the coaches),              *)
(* services/guest-coaches/index.ts (removeGuestCoach).                     *)
(* Rules: docs/product/team.md.  Findings F38, F39.                        *)
(*                                                                         *)
(* Kept simple: publishing is one step, and so is a booking's choice of    *)
(* coaches with its insert.  In code each is a read and a write            *)
(* milliseconds apart.                                                     *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Dates,
  Guests,
  Editors,
  SyncOnSave,   \* a save brings the calendar in line
  PlanGuard,    \* a plan is applied only to the offering it was made from
  MaxSaves

VARIABLES
  live, dates, coaches,   \* the saved offering
  team,                   \* guests on the team
  row,                    \* row[d]: the coaches of the session on d, or none
  booked,                 \* dates whose session has a booking
  promised,               \* promised[d]: the coaches shown when d was booked
  step,                   \* step[e]: "idle", "plan" or "apply"
  plan,                   \* plan[e]: the offering an editor's plan came from
  viewing,                \* the date the player is about to book, if any
  saves

vars == <<live, dates, coaches, team, row, booked, promised, step, plan,
          viewing, saves>>

NoRow == {}
Running == coaches \cap team
Offering == [dates |-> dates, coaches |-> Running]

Init ==
  /\ live = FALSE
  /\ dates \in SUBSET Dates
  /\ coaches = {}
  /\ team = Guests
  /\ row = [d \in Dates |-> NoRow]
  /\ booked = {}
  /\ promised = [d \in Dates |-> {}]
  /\ step = [e \in Editors |-> "idle"]
  /\ plan = [e \in Editors |-> [dates |-> {}, coaches |-> {}]]
  /\ viewing = {}
  /\ saves = 0

(***************************************************************************)
(* The club.  A draft saves with anything; a live offering keeps a session *)
(* somebody can run.                                                       *)
(***************************************************************************)
Save(e) ==
  /\ step[e] = "idle" /\ saves < MaxSaves
  /\ \E D \in SUBSET Dates, C \in SUBSET team :
       /\ <<D, C>> # <<dates, coaches>>
       /\ live => D # {} /\ C # {}
       /\ dates' = D /\ coaches' = C
  /\ step' = [step EXCEPT ![e] = IF SyncOnSave THEN "plan" ELSE "idle"]
  /\ saves' = saves + 1
  /\ UNCHANGED <<live, team, row, booked, promised, plan, viewing>>

Plan(e) ==
  /\ step[e] = "plan"
  /\ plan' = [plan EXCEPT ![e] = Offering]
  /\ step' = [step EXCEPT ![e] = "apply"]
  /\ UNCHANGED <<live, dates, coaches, team, row, booked, promised, viewing,
                 saves>>

\* A booked session keeps its date and coaches.  The rest follow the plan; with
\* nobody to run it a session already there stays, and is not offered.
Follow(p) ==
  [d \in Dates |->
     IF d \in booked THEN row[d]
     ELSE IF d \notin p.dates THEN NoRow
     ELSE IF p.coaches = {} THEN row[d]
     ELSE p.coaches]

Apply(e) ==
  /\ step[e] = "apply"
  /\ IF PlanGuard /\ plan[e] # Offering
     THEN step' = [step EXCEPT ![e] = "plan"] /\ UNCHANGED row
     ELSE step' = [step EXCEPT ![e] = "idle"] /\ row' = Follow(plan[e])
  /\ UNCHANGED <<live, dates, coaches, team, booked, promised, plan, viewing,
                 saves>>

Publish ==
  /\ ~live /\ dates # {} /\ Running # {}
  /\ live' = TRUE
  /\ row' = IF SyncOnSave THEN Follow(Offering) ELSE row
  /\ UNCHANGED <<dates, coaches, team, booked, promised, step, plan, viewing,
                 saves>>

RemoveGuest(g) ==
  /\ g \in team /\ g \notin coaches
  /\ \A d \in booked : g \notin row[d]
  /\ team' = team \ {g}
  /\ UNCHANGED <<live, dates, coaches, row, booked, promised, step, plan,
                 viewing, saves>>

(***************************************************************************)
(* The player sees a session that is on the calendar and in the schedule.  *)
(* The first booking settles its coaches; the row must still be there.     *)
(***************************************************************************)
View(d) ==
  /\ live /\ viewing = {} /\ d \notin booked
  /\ d \in dates /\ row[d] # NoRow /\ Running # {}
  /\ viewing' = {d}
  /\ UNCHANGED <<live, dates, coaches, team, row, booked, promised, step, plan,
                 saves>>

Book ==
  /\ viewing # {}
  /\ LET d == CHOOSE x \in viewing : TRUE IN
       IF row[d] = NoRow \/ d \notin dates \/ Running = {}
       THEN UNCHANGED <<row, booked, promised>>   \* refused, nothing taken
       ELSE /\ row' = [row EXCEPT ![d] = Running]
            /\ promised' = [promised EXCEPT ![d] = Running]
            /\ booked' = booked \cup {d}
  /\ viewing' = {}
  /\ UNCHANGED <<live, dates, coaches, team, step, plan, saves>>

Next ==
  \/ \E e \in Editors : Save(e) \/ Plan(e) \/ Apply(e)
  \/ Publish \/ Book
  \/ \E g \in Guests : RemoveGuest(g)
  \/ \E d \in Dates : View(d)

Spec == Init /\ [][Next]_vars
        /\ \A e \in Editors : WF_vars(Plan(e)) /\ WF_vars(Apply(e))

(***************************************************************************)
(* What must hold.                                                         *)
(***************************************************************************)
\* Whoever booked keeps the date and the coaches they were shown.
BookedKept == \A d \in booked : row[d] = promised[d] /\ promised[d] # {}
\* No coach of a booked session is taken off the team.
BookedOnTeam == \A d \in booked : promised[d] \subseteq team
Settled == \A e \in Editors : step[e] = "idle"
\* Once the saves are done, the calendar is the offering: every date somebody
\* can run is there with its coaches, and no unbooked session is left over.
CalendarFollows ==
  Settled =>
    \A d \in Dates \ booked :
      /\ row[d] # NoRow => d \in dates
      /\ (d \in dates /\ Running # {}) => row[d] = Running
\* What is on sale can be booked.
LiveHasSession ==
  (live /\ Settled) => \E d \in dates : row[d] # NoRow
Settles == <>[]Settled

\* Reachable: a guest leaves the team after their old date was given to another
\* guest and somebody booked it.
WitnessGuestReplaced ==
  ~(live /\ booked # {} /\ team # Guests /\ saves = MaxSaves)
=============================================================================
