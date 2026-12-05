------------------------------- MODULE Bracket -------------------------------
(***************************************************************************)
(* Result confirmation, correction (replay / let it stand) and bracket     *)
(* advancement for the smallest bracket that has a downstream match: two   *)
(* semi-finals (1: a v b, 2: c v d) and a final.                           *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/live/hooks.ts                  *)
(* (onMatchScoreSubmitted, onMatchVerified); services/live/advance.ts      *)
(* (recordScorerResult, advanceDivision, writeResolution);                 *)
(* services/live/corrections.ts                                            *)
(* (planCorrection, applyCorrection); services/live/scorekeeper.ts         *)
(* (claimScoring); match-service.ts (confirmMatchResult).                  *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  FixAutoConfirm,          \* a reported score is confirmed or flagged by a timer
  FixAdvanceReliable,      \* a failed advancement is retried, not swallowed
  FixClaimLocksDivision    \* starting a match waits for a correction in progress

Semis == {1, 2}
TeamsOf(m) == IF m = 1 THEN {"a", "b"} ELSE {"c", "d"}
None == "none"

VARIABLES
  st,          \* st[m]: none, reported, standing
  win,         \* win[m]: the winner on record (or the one reported)
  needAdvance, \* a result changed and the bracket has not been resolved since
  fTeams,      \* the final's seats: <<from semi 1, from semi 2>>
  fStatus,     \* scheduled, live, decided
  fWinner,
  fStand,      \* the final "stands after a correction"
  pc,          \* correction: idle or planned
  plan,        \* the planned correction: [m, w, choice]
  corrected    \* one correction explored

vars == <<st, win, needAdvance, fTeams, fStatus, fWinner, fStand, pc, plan, corrected>>

Seating == <<IF st[1] = "standing" THEN win[1] ELSE None,
             IF st[2] = "standing" THEN win[2] ELSE None>>

Init ==
  /\ st = [m \in Semis |-> "none"] /\ win = [m \in Semis |-> None]
  /\ needAdvance = FALSE /\ fTeams = <<None, None>> /\ fStatus = "scheduled"
  /\ fWinner = None /\ fStand = FALSE /\ pc = "idle"
  /\ plan = [m |-> 1, w |-> None, choice |-> None] /\ corrected = FALSE

(* An official scorer (staff, officiating team) finishes a semi, or the desk enters it. *)
OfficialResult(m, w) ==
  /\ st[m] \in {"none", "reported"} /\ w \in TeamsOf(m) /\ pc = "idle"
  /\ st' = [st EXCEPT ![m] = "standing"] /\ win' = [win EXCEPT ![m] = w]
  /\ needAdvance' = TRUE
  /\ UNCHANGED <<fTeams, fStatus, fWinner, fStand, pc, plan, corrected>>

(* A player finishes scoring: pending-verification; nothing advances. *)
PlayerReport(m, w) ==
  /\ st[m] = "none" /\ w \in TeamsOf(m)
  /\ st' = [st EXCEPT ![m] = "reported"] /\ win' = [win EXCEPT ![m] = w]
  /\ UNCHANGED <<needAdvance, fTeams, fStatus, fWinner, fStand, pc, plan, corrected>>

(* The other team confirms (a person), or the timer does (only when fixed). *)
(* Fixed in code (F4): match-service.ts autoAcceptReportedResults, run by  *)
(* the event-operations cron, writes verified / auto-accepted once         *)
(* LIVE_POLICY.reportedResultAcceptMinutes have passed with no dispute and *)
(* no official result.  A disputed score is a person's decision and is not *)
(* modelled here.                                                          *)
Confirm(m) ==
  /\ st[m] = "reported" /\ pc = "idle"
  /\ st' = [st EXCEPT ![m] = "standing"] /\ needAdvance' = TRUE
  /\ UNCHANGED <<win, fTeams, fStatus, fWinner, fStand, pc, plan, corrected>>

OpponentConfirms(m) == Confirm(m)
TimerConfirms(m) == FixAutoConfirm /\ Confirm(m)

(* advanceDivision -> writeResolution: only a scheduled match is re-seated. *)
Advance ==
  /\ needAdvance /\ pc = "idle"
  /\ needAdvance' = FALSE
  /\ fTeams' = (IF fStatus = "scheduled" THEN Seating ELSE fTeams)
  /\ UNCHANGED <<st, win, fStatus, fWinner, fStand, pc, plan, corrected>>

(* The hook catches and reports the error; nothing retries. *)
AdvanceLost ==
  /\ ~FixAdvanceReliable /\ needAdvance /\ pc = "idle"
  /\ needAdvance' = FALSE
  /\ UNCHANGED <<st, win, fTeams, fStatus, fWinner, fStand, pc, plan, corrected>>

(* claimScoring on the final: locks the match row only. *)
StartFinal ==
  /\ fStatus = "scheduled" /\ fTeams[1] # None /\ fTeams[2] # None
  /\ (FixClaimLocksDivision => pc = "idle")
  /\ fStatus' = "live"
  /\ UNCHANGED <<st, win, needAdvance, fTeams, fWinner, fStand, pc, plan, corrected>>

FinishFinal(w) ==
  /\ fStatus = "live" /\ w \in {fTeams[1], fTeams[2]}
  /\ fStatus' = "decided" /\ fWinner' = w
  /\ UNCHANGED <<st, win, needAdvance, fTeams, fStand, pc, plan, corrected>>

(* applyCorrection, first half: planCorrection reads the division.  A     *)
(* later match that is live or decided with other teams needs a choice.   *)
PlanCorrection(m, w, choice) ==
  /\ pc = "idle" /\ ~corrected /\ st[m] = "standing"
  /\ w \in TeamsOf(m) /\ w # win[m]
  /\ LET conflict == fStatus \in {"live", "decided"}
     IN IF conflict THEN choice \in {"stand", "replay"} ELSE choice = None
  /\ pc' = "planned" /\ plan' = [m |-> m, w |-> w, choice |-> choice]
  /\ UNCHANGED <<st, win, needAdvance, fTeams, fStatus, fWinner, fStand, corrected>>

(* applyCorrection, second half: the writes, then writeResolution. *)
ApplyCorrection ==
  /\ pc = "planned"
  /\ pc' = "idle" /\ corrected' = TRUE
  /\ win' = [win EXCEPT ![plan.m] = plan.w]
  /\ LET newSeats == [Seating EXCEPT ![plan.m] = plan.w]
         status == IF plan.choice = "replay" THEN "scheduled" ELSE fStatus
     IN /\ fStatus' = status
        /\ fWinner' = (IF plan.choice = "replay" THEN None ELSE fWinner)
        /\ fStand' = (plan.choice = "stand")
        /\ fTeams' = (IF status = "scheduled" THEN newSeats ELSE fTeams)
  /\ needAdvance' = FALSE
  /\ UNCHANGED <<st, plan>>

Next ==
  \/ \E m \in Semis, w \in {"a", "b", "c", "d"} :
       OfficialResult(m, w) \/ PlayerReport(m, w)
       \/ \E c \in {None, "stand", "replay"} : PlanCorrection(m, w, c)
  \/ \E m \in Semis : OpponentConfirms(m) \/ TimerConfirms(m)
  \/ Advance \/ AdvanceLost \/ StartFinal \/ ApplyCorrection
  \/ \E w \in {"a", "b", "c", "d"} : FinishFinal(w)

(* Fairness: system steps only.  People (the other team, the desk) are not forced. *)
Fairness ==
  /\ WF_vars(Advance) /\ WF_vars(ApplyCorrection)
  /\ \A m \in Semis : WF_vars(TimerConfirms(m))

Spec == Init /\ [][Next]_vars /\ Fairness

--------------------------------------------------------------------------
TypeOK ==
  /\ \A m \in Semis : st[m] \in {"none", "reported", "standing"}
  /\ fStatus \in {"scheduled", "live", "decided"}
  /\ pc \in {"idle", "planned"}

(* A decided final was won by a team that played it. *)
ChampionPlayed == (fStatus = "decided") => (fWinner \in {fTeams[1], fTeams[2]})

(* The teams in a final that is being played, or was played, are the     *)
(* winners on record, unless a person chose to let the match stand.      *)
FinalHasTheWinners ==
  (fStatus \in {"live", "decided"} /\ ~fStand /\ pc = "idle") => (fTeams = Seating)

(* Nothing waits for a seat once both semi-finals stand. *)
BothDecidedSeatsTheFinal ==
  (st[1] = "standing" /\ st[2] = "standing") ~> (fTeams = Seating \/ fStatus # "scheduled")

(* A reported score is eventually confirmed, corrected or decided by the desk. *)
ReportedResolves == \A m \in Semis : (st[m] = "reported") ~> (st[m] # "reported")

=============================================================================
