------------------------------- MODULE RunDay -------------------------------
(***************************************************************************)
(* Running a tournament day from the HQ event desk: courts, calls, a team  *)
(* that does not arrive, a weather hold, a court that closes, a team that  *)
(* withdraws, and a replay after a correction.  This is the design in      *)
(* docs/design/hq-run-day.md; the as-built constants reproduce the gaps   *)
(* the state-machine notes record (courts-and-queue gaps 1, 3, 5, 6;       *)
(* result-confirmation gap 7; event-lifecycle gaps 3 and 4).               *)
(*                                                                         *)
(* Three matches of one pool and the replay slot of match 1:               *)
(*   1: a v b on court 1,  2: c v d on court 2,  3: a v c on court 1,      *)
(*   4: the replay of 1 (a v b), unused until a correction replays 1.      *)
(* Result corrections themselves are modelled in Bracket.tla.              *)
(*                                                                         *)
(* Actors.  The court queue (auto call, auto-assign when on) is a system   *)
(* actor and weakly fair.  Players play a started match to its end (weakly *)
(* fair) but may never arrive.  The desk is a person: it is never forced   *)
(* to act, except on an item HQ puts on its "Needs you" list, where the    *)
(* design promises the desk is asked (weak fairness on listed items only). *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  FixStartGuard,      \* a match starts only after its call: court free, teams not elsewhere, no hold
  FixHoldSuspends,    \* a weather hold suspends every match in play at its score
  FixCourtClose,      \* closing a court suspends its match and takes the court off waiting ones
  FixWithdraw,        \* withdrawing a team forfeits its remaining matches (shown before confirming)
  FixReplayKeepsSlot, \* a replay takes the court of the match it replaces
  ListNoShow,         \* a called team that is not here is on the Needs you list
  ListNoCourt         \* a ready match without an open court is on the Needs you list

Matches == {1, 2, 3, 4}
Real == {1, 2, 3}
Courts == {1, 2}
Team == {"a", "b", "c", "d"}
TeamsOf(m) == CASE m = 1 -> {"a", "b"} [] m = 2 -> {"c", "d"}
                [] m = 3 -> {"a", "c"} [] m = 4 -> {"a", "b"}
Busy == {"called", "live", "suspended"}
Settled == {"decided", "void", "unused"}

VARIABLES
  status,    \* ready, called, live, suspended, decided, void, unused
  court,     \* 0 = none
  present,   \* the team has checked in
  withdrawn,
  closed,    \* the court is closed for the day
  hold,      \* weather hold on the whole event
  held,      \* a hold has happened (one per day keeps the model finite)
  replayed   \* one correction explored

vars == <<status, court, present, withdrawn, closed, hold, held, replayed>>

Init ==
  /\ status = [m \in Matches |-> IF m = 4 THEN "unused" ELSE "ready"]
  /\ court = [m \in Matches |-> CASE m = 1 -> 1 [] m = 2 -> 2 [] m = 3 -> 1 [] m = 4 -> 0]
  /\ present = [t \in Team |-> FALSE]
  /\ withdrawn = [t \in Team |-> FALSE]
  /\ closed = [c \in Courts |-> FALSE]
  /\ hold = FALSE
  /\ held = FALSE
  /\ replayed = FALSE

CourtBusy(c, m) == \E n \in Matches \ {m} : court[n] = c /\ status[n] \in Busy
TeamBusy(m) == \E n \in Matches \ {m} : status[n] \in Busy /\ TeamsOf(n) \cap TeamsOf(m) # {}
AllHere(m) == \A t \in TeamsOf(m) : present[t]
AnyWithdrawn(m) == \E t \in TeamsOf(m) : withdrawn[t]
OpenCourt(m) == court[m] # 0 /\ ~closed[court[m]]

(* What HQ asks the desk to decide. *)
NoShow(m) == status[m] = "called" /\ ~AllHere(m)
NoCourt(m) == status[m] = "ready" /\ ~OpenCourt(m)
NeedsYou(m) ==
  \/ ListNoShow /\ NoShow(m)
  \/ ListNoCourt /\ NoCourt(m)
  \/ status[m] = "suspended" /\ ~hold
  \/ status[m] \in {"ready", "called"} /\ AnyWithdrawn(m)

(* ---------------------------- people ----------------------------------- *)
Arrive(t) ==
  /\ ~present[t] /\ ~withdrawn[t]
  /\ present' = [present EXCEPT ![t] = TRUE]
  /\ UNCHANGED <<status, court, withdrawn, closed, hold, held, replayed>>

(* Players start scoring.  As built a claim checks neither the court nor   *)
(* the teams' other matches (scorekeeper gap 7, courts gap 3).             *)
Start(m) ==
  /\ AllHere(m)
  /\ IF FixStartGuard
       THEN status[m] = "called" /\ ~hold
       ELSE status[m] \in {"ready", "called"} /\ court[m] # 0
  /\ status' = [status EXCEPT ![m] = "live"]
  /\ UNCHANGED <<court, present, withdrawn, closed, hold, held, replayed>>

Finish(m) ==
  /\ status[m] = "live"
  /\ status' = [status EXCEPT ![m] = "decided"]
  /\ UNCHANGED <<court, present, withdrawn, closed, hold, held, replayed>>

(* ------------------------- system (court queue) ------------------------ *)
Call(m) ==
  /\ status[m] = "ready" /\ OpenCourt(m) /\ ~CourtBusy(court[m], m)
  /\ ~TeamBusy(m) /\ ~hold /\ ~AnyWithdrawn(m)
  /\ status' = [status EXCEPT ![m] = "called"]
  /\ UNCHANGED <<court, present, withdrawn, closed, hold, held, replayed>>

(* ------------------------------- desk ---------------------------------- *)
(* Record a no-show: the team that is here wins by forfeit.               *)
RecordNoShow(m) ==
  /\ NoShow(m)
  /\ status' = [status EXCEPT ![m] = "decided"]
  /\ UNCHANGED <<court, present, withdrawn, closed, hold, held, replayed>>

(* Give a waiting match an open court.  A suspended match moves only to a *)
(* court nobody is on (found by TLC: moving it onto a busy court put two   *)
(* matches on one court).                                                  *)
Place(m, c) ==
  /\ ~OpenCourt(m) /\ ~closed[c]
  /\ \/ status[m] = "ready"
     \/ status[m] = "suspended" /\ ~CourtBusy(c, m)
  /\ court' = [court EXCEPT ![m] = c]
  /\ UNCHANGED <<status, present, withdrawn, closed, hold, held, replayed>>

Resume(m) ==
  /\ status[m] = "suspended" /\ ~hold /\ OpenCourt(m) /\ ~CourtBusy(court[m], m)
  /\ status' = [status EXCEPT ![m] = "live"]
  /\ UNCHANGED <<court, present, withdrawn, closed, hold, held, replayed>>

(* End a suspended match at its score (or enter the result).             *)
EndSuspended(m) ==
  /\ status[m] = "suspended" /\ ~hold
  /\ status' = [status EXCEPT ![m] = "decided"]
  /\ UNCHANGED <<court, present, withdrawn, closed, hold, held, replayed>>

StartHold ==
  /\ ~hold /\ ~held
  /\ hold' = TRUE /\ held' = TRUE
  /\ status' = IF FixHoldSuspends
                 THEN [m \in Matches |-> IF status[m] = "live" THEN "suspended" ELSE status[m]]
                 ELSE status
  /\ UNCHANGED <<court, present, withdrawn, closed, replayed>>

EndHold ==
  /\ hold
  /\ hold' = FALSE
  /\ UNCHANGED <<status, court, present, withdrawn, closed, held, replayed>>

(* One court closes for the rest of the day (sand, a net, the tide).      *)
CloseCourt(c) ==
  /\ ~closed[c] /\ \A d \in Courts : ~closed[d]
  /\ closed' = [closed EXCEPT ![c] = TRUE]
  /\ status' = IF FixCourtClose
                 THEN [m \in Matches |->
                        IF court[m] = c /\ status[m] = "live" THEN "suspended"
                        ELSE IF court[m] = c /\ status[m] = "called" THEN "ready"
                        ELSE status[m]]
                 ELSE status
  /\ UNCHANGED <<court, present, withdrawn, hold, held, replayed>>

(* A team leaves.  Fixed: its remaining matches are forfeits in one step. *)
Withdraw(t) ==
  /\ ~withdrawn[t]
  /\ withdrawn' = [withdrawn EXCEPT ![t] = TRUE]
  /\ present' = [present EXCEPT ![t] = FALSE]
  /\ status' = IF FixWithdraw
                 THEN [m \in Matches |->
                        IF t \in TeamsOf(m) /\ status[m] \in {"ready", "called", "live", "suspended"}
                        THEN "decided" ELSE status[m]]
                 ELSE status
  /\ UNCHANGED <<court, closed, hold, held, replayed>>

(* A withdrawn team's match that is still waiting: the desk records it.  *)
ForfeitWithdrawn(m) ==
  /\ status[m] \in {"ready", "called"} /\ AnyWithdrawn(m)
  /\ status' = [status EXCEPT ![m] = "decided"]
  /\ UNCHANGED <<court, present, withdrawn, closed, hold, held, replayed>>

(* A correction replays match 1 (Bracket.tla covers who is seated).       *)
Replay ==
  /\ ~replayed /\ status[1] = "decided"
  /\ replayed' = TRUE
  /\ status' = [status EXCEPT ![1] = "void", ![4] = "ready"]
  /\ court' = [court EXCEPT ![4] = IF FixReplayKeepsSlot THEN court[1] ELSE 0]
  /\ UNCHANGED <<present, withdrawn, closed, hold, held>>

Next ==
  \/ \E t \in Team : Arrive(t) \/ Withdraw(t)
  \/ \E m \in Matches : Start(m) \/ Finish(m) \/ Call(m) \/ RecordNoShow(m)
                        \/ Resume(m) \/ EndSuspended(m) \/ ForfeitWithdrawn(m)
                        \/ \E c \in Courts : Place(m, c)
  \/ \E c \in Courts : CloseCourt(c)
  \/ StartHold \/ EndHold \/ Replay

(* The desk acts on what HQ lists; the hold banner is always listed.     *)
DeskOnList(m) ==
  NeedsYou(m) /\ (RecordNoShow(m) \/ \E c \in Courts : Place(m, c)
                  \/ Resume(m) \/ EndSuspended(m) \/ ForfeitWithdrawn(m))

Fairness ==
  /\ \A m \in Matches : WF_vars(Call(m)) /\ WF_vars(Finish(m))
  /\ \A m \in Matches : WF_vars(Start(m))
  /\ \A m \in Matches : WF_vars(DeskOnList(m))
  /\ WF_vars(EndHold)

Spec == Init /\ [][Next]_vars /\ Fairness

---------------------------------------------------------------------------
TypeOK ==
  /\ status \in [Matches -> {"ready", "called", "live", "suspended", "decided", "void", "unused"}]
  /\ court \in [Matches -> {0} \cup Courts]
  /\ present \in [Team -> BOOLEAN] /\ withdrawn \in [Team -> BOOLEAN]
  /\ closed \in [Courts -> BOOLEAN] /\ hold \in BOOLEAN /\ held \in BOOLEAN /\ replayed \in BOOLEAN

(* One match at a time on a court. *)
OneMatchPerCourt ==
  \A c \in Courts : Cardinality({m \in Matches : court[m] = c /\ status[m] \in Busy}) <= 1

(* A team is never in two matches at once. *)
OneMatchPerTeam ==
  \A t \in Team : Cardinality({m \in Matches : t \in TeamsOf(m) /\ status[m] \in Busy}) <= 1

(* Nobody plays during a weather hold. *)
NothingPlaysInHold == hold => \A m \in Matches : status[m] # "live"

(* Nobody plays or is called to a closed court. *)
NothingOnClosedCourt ==
  \A m \in Matches : status[m] \in {"called", "live"} => ~closed[court[m]]

(* A withdrawn team is never called and never plays. *)
WithdrawnDoNotPlay ==
  \A m \in Matches : status[m] \in {"called", "live"} => ~AnyWithdrawn(m)

(* The day ends: every match is decided, set aside or never needed. *)
DayEnds == <>[](\A m \in Matches : status[m] \in Settled)
=============================================================================
