--------------------------- MODULE TeamInvitation ---------------------------
(***************************************************************************)
(* A published team list that asks families to accept: accept, decline     *)
(* with a reason, take a place on a lower team when the reason is cost or  *)
(* travel, the answer-by time, and staff moving or removing players in the *)
(* meantime.                                                               *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/training-teams/                *)
(* invitation-service.ts (acceptInvitation, readStepDown,                  *)
(* declineInvitation) and draft-service.ts (placePlayer, movePlayer,       *)
(* unplacePlayer, setInvitation).                                          *)
(*                                                                         *)
(* Two published lists, each with one team here: "top" and "low". The top  *)
(* team names the low team as the one to offer. A family looks at the      *)
(* lower team first (Look) and answers later, so the lower team may have   *)
(* filled in between. declineInvitation locks both lists and looks again.  *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Players,
  TopLimit, LowLimit,
  RecheckRoom,      \* taking the lower place counts the lower team again under the lock
  AllOrNothing      \* if the lower place is gone, the first invitation is left as it was

VARIABLES
  top,       \* [Players -> out | pending | accepted | declined]
  low,       \* the same for the lower team
  reason,    \* [Players -> none | cost | other]: why they said no
  offered,   \* players who were shown the lower team and have not answered yet
  closed     \* the answer-by time has passed

vars == <<top, low, reason, offered, closed>>
State == {"out", "pending", "accepted", "declined"}
On(team) == {p \in Players : team[p] \in {"pending", "accepted"}}

TypeOK ==
  /\ top \in [Players -> State]
  /\ low \in [Players -> State]
  /\ reason \in [Players -> {"none", "cost", "other"}]
  /\ offered \subseteq Players
  /\ closed \in BOOLEAN

Init ==
  /\ top \in [Players -> {"out", "pending"}]
  /\ low \in [Players -> {"out", "pending"}]
  /\ \A p \in Players : ~(top[p] = "pending" /\ low[p] = "pending")
  /\ Cardinality(On(top)) <= TopLimit
  /\ Cardinality(On(low)) <= LowLimit
  /\ reason = [p \in Players |-> "none"]
  /\ offered = {}
  /\ closed = FALSE

Accept(p) ==
  /\ ~closed
  /\ \/ /\ top[p] = "pending"
        /\ top' = [top EXCEPT ![p] = "accepted"]
        /\ UNCHANGED low
     \/ /\ low[p] = "pending"
        /\ low' = [low EXCEPT ![p] = "accepted"]
        /\ UNCHANGED top
  /\ offered' = offered \ {p}
  /\ UNCHANGED <<reason, closed>>

(* The family picks cost or travel and is shown the lower team.            *)
Look(p) ==
  /\ ~closed
  /\ top[p] = "pending"
  /\ low[p] \notin {"pending", "accepted"}
  /\ Cardinality(On(low)) < LowLimit
  /\ offered' = offered \cup {p}
  /\ UNCHANGED <<top, low, reason, closed>>

Decline(p, why) ==
  /\ ~closed
  /\ \/ /\ top[p] = "pending"
        /\ top' = [top EXCEPT ![p] = "declined"]
        /\ UNCHANGED low
     \/ /\ low[p] = "pending"
        /\ low' = [low EXCEPT ![p] = "declined"]
        /\ UNCHANGED top
  /\ reason' = [reason EXCEPT ![p] = why]
  /\ offered' = offered \ {p}
  /\ UNCHANGED closed

(* "Decline and take the lower place": one step for the family.            *)
StepDown(p) ==
  /\ ~closed
  /\ p \in offered
  /\ top[p] = "pending"
  /\ LET room == /\ Cardinality(On(low)) < LowLimit
                 /\ low[p] \notin {"pending", "accepted"}
     IN IF room \/ ~RecheckRoom
          THEN /\ top' = [top EXCEPT ![p] = "declined"]
               /\ low' = [low EXCEPT ![p] = "accepted"]
               /\ reason' = [reason EXCEPT ![p] = "cost"]
          ELSE IF AllOrNothing
            THEN UNCHANGED <<top, low, reason>>
            ELSE /\ top' = [top EXCEPT ![p] = "declined"]
                 /\ reason' = [reason EXCEPT ![p] = "cost"]
                 /\ UNCHANGED low
  /\ offered' = offered \ {p}
  /\ UNCHANGED closed

(* Staff put a player on a team (again), which asks them afresh.           *)
StaffPlaceTop(p) ==
  /\ top[p] \in {"out", "declined"}
  /\ low[p] \notin {"pending", "accepted"}
  /\ Cardinality(On(top)) < TopLimit
  /\ top' = [top EXCEPT ![p] = "pending"]
  /\ reason' = [reason EXCEPT ![p] = "none"]
  /\ UNCHANGED <<low, offered, closed>>

StaffPlaceLow(p) ==
  /\ low[p] \in {"out", "declined"}
  /\ top[p] \notin {"pending", "accepted"}
  /\ Cardinality(On(low)) < LowLimit
  /\ low' = [low EXCEPT ![p] = "pending"]
  /\ reason' = [reason EXCEPT ![p] = "none"]
  /\ UNCHANGED <<top, offered, closed>>

StaffRemove(p) ==
  /\ \/ /\ top[p] \in {"pending", "accepted"}
        /\ top' = [top EXCEPT ![p] = "out"]
        /\ UNCHANGED low
     \/ /\ low[p] \in {"pending", "accepted"}
        /\ low' = [low EXCEPT ![p] = "out"]
        /\ UNCHANGED top
  /\ UNCHANGED <<reason, offered, closed>>

TimePasses == ~closed /\ closed' = TRUE /\ UNCHANGED <<top, low, reason, offered>>
StaffExtend == closed /\ closed' = FALSE /\ UNCHANGED <<top, low, reason, offered>>

Next ==
  \/ TimePasses \/ StaffExtend
  \/ \E p \in Players :
       \/ Accept(p) \/ Look(p) \/ StepDown(p)
       \/ Decline(p, "cost") \/ Decline(p, "other")
       \/ StaffPlaceTop(p) \/ StaffPlaceLow(p) \/ StaffRemove(p)

Spec == Init /\ [][Next]_vars

WithinLimits ==
  /\ Cardinality(On(top)) <= TopLimit
  /\ Cardinality(On(low)) <= LowLimit

OneTeam == \A p \in Players : ~(p \in On(top) /\ p \in On(low))

(* Trying for the lower place never costs a family the place they had:     *)
(* a step down ends on the lower team or changes nothing.                  *)
StepDownKeepsAPlace == [][\A p \in Players :
  (/\ p \in offered
   /\ p \notin offered'
   /\ StepDown(p)) => (p \in On(top)' \/ p \in On(low)')]_vars

(* Only staff can change an answer once the time has passed.               *)
ClosedMeansNoAnswers == [][\A p \in Players :
  closed /\ closed' =>
    /\ (top[p] = "pending" => top'[p] \in {"pending", "out"})
    /\ (low[p] = "pending" => low'[p] \in {"pending", "out"})]_vars

(* Not an error: shows that a family can end on the lower team.            *)
WitnessStepDown == ~\E p \in Players : top[p] = "declined" /\ low[p] = "accepted"
=============================================================================
