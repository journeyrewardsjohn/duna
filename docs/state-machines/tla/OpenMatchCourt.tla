----------------------------- MODULE OpenMatchCourt ----------------------------
(* An open match's court: not held, held until a release time, released,    *)
(* locked, or the match cancelled (docs/product/shared-bookings.md, section *)
(* C; `decideOpenMatchCourt` in packages/core/src/shared-bookings.ts and    *)
(* packages/api/src/services/shared-bookings/open-match.ts).                *)
(*                                                                          *)
(* Doubles: four players. Time is the zone before the start:                *)
(*   0: more than 12 h    1: 12 h to 4 h    2: 4 h to 1 h                   *)
(*   3: under 1 h         4: started                                        *)
(* The venue has one court. `owner` says who has it. The job (`Evaluate`)   *)
(* runs at least once in every zone and after every change before the clock *)
(* moves on, which is the fairness the five-minute job gives.               *)
EXTENDS Naturals

CONSTANTS
  Private,       \* a private booking opened to the public
  LockIsFinal    \* once full the court is never released (as built)

Required == 4

VARIABLES zone, players, state, owner, everHeld, evaluated, refunded,
          everLocked   \* history: the match was once full and locked

vars == <<zone, players, state, owner, everHeld, evaluated, refunded,
          everLocked>>

Init ==
  /\ zone = 0 /\ players = 1 /\ evaluated = FALSE /\ refunded = FALSE
  /\ state = IF Private THEN "locked" ELSE "not-held"
  /\ owner = IF Private THEN "us" ELSE "free"
  /\ everHeld = Private /\ everLocked = Private

Active == state # "cancelled" /\ zone < 4

Join ==
  /\ Active /\ players < Required
  /\ players' = players + 1 /\ evaluated' = FALSE
  /\ UNCHANGED <<zone, state, owner, everHeld, refunded, everLocked>>

Leave ==
  /\ Active /\ players > 1
  /\ players' = players - 1 /\ evaluated' = FALSE
  /\ UNCHANGED <<zone, state, owner, everHeld, refunded, everLocked>>

(* Another booking takes the court while this match does not hold it. *)
OthersTake ==
  /\ owner = "free" /\ owner' = "others" /\ evaluated' = FALSE
  /\ UNCHANGED <<zone, players, state, everHeld, refunded, everLocked>>

OthersLeave ==
  /\ owner = "others" /\ owner' = "free" /\ evaluated' = FALSE
  /\ UNCHANGED <<zone, players, state, everHeld, refunded, everLocked>>

Tick ==
  /\ zone < 4 /\ (evaluated \/ state = "cancelled")
  /\ zone' = zone + 1 /\ evaluated' = FALSE
  /\ UNCHANGED <<players, state, owner, everHeld, refunded, everLocked>>

(* Whether this many players keep a court in this zone. *)
Holds(k, z) == (k = 2 /\ z = 0) \/ (k = 3 /\ z <= 1)

Lapsed == IF everHeld THEN "released" ELSE "not-held"

Cancel ==
  /\ state' = "cancelled" /\ refunded' = TRUE
  /\ owner' = IF owner = "us" THEN "free" ELSE owner
  /\ UNCHANGED everHeld

Evaluate ==
  /\ Active /\ ~evaluated /\ evaluated' = TRUE
  /\ UNCHANGED <<zone, players>>
  /\ IF Private \/ (LockIsFinal /\ state = "locked")
     THEN UNCHANGED <<state, owner, everHeld, refunded>>
     ELSE IF players = Required
     THEN IF owner = "others"
          THEN Cancel                              \* full, but no court left
          ELSE /\ state' = "locked" /\ owner' = "us" /\ everHeld' = TRUE
               /\ UNCHANGED refunded
     ELSE IF zone >= 3
     THEN Cancel                                   \* not full an hour before
     ELSE IF owner = "others"
     THEN Cancel                                   \* every court is taken
     ELSE IF Holds(players, zone)
     THEN /\ state' = "held" /\ owner' = "us" /\ everHeld' = TRUE
          /\ UNCHANGED refunded
     ELSE /\ state' = (IF owner = "us" THEN "released" ELSE Lapsed)
          /\ owner' = "free"
          /\ UNCHANGED <<everHeld, refunded>>
  /\ everLocked' = (everLocked \/ state' = "locked")

Next == Join \/ Leave \/ OthersTake \/ OthersLeave \/ Tick \/ Evaluate

Spec == Init /\ [][Next]_vars /\ SF_vars(Evaluate) /\ SF_vars(Tick)

TypeOK ==
  /\ zone \in 0..4 /\ players \in 1..Required
  /\ state \in {"not-held", "held", "released", "locked", "cancelled"}
  /\ owner \in {"free", "us", "others"}

(* The match has a court exactly when it holds or has locked one, so two    *)
(* matches can never have the same court.                                   *)
CourtMatchesState == (state \in {"held", "locked"}) <=> (owner = "us")
(* After the job has run: one player never holds a court. *)
OnePlayerNeverHolds == (evaluated /\ players = 1 /\ ~Private) => state # "held"
(* After the job has run: a partial match holds only while time remains. *)
HeldOnlyInTime == (evaluated /\ state = "held") => Holds(players, zone)
(* Everyone is refunded exactly when the match is cancelled. *)
CancelledMeansRefunded == (state = "cancelled") <=> refunded
(* A private booking opened to the public keeps its court and is never      *)
(* cancelled by this rule.                                                  *)
PrivateNeverFreed == Private => (state = "locked" /\ owner = "us")
(* Nobody turns up to a match without a court: by the start it is locked or *)
(* cancelled and refunded.                                                  *)
StartedHasCourtOrRefund ==
  (zone = 4) => (state = "locked" \/ (state = "cancelled" /\ refunded))
(* Once full and locked, the court is never released. *)
LockedStays == everLocked => state = "locked"
(* Every match is decided by the start. *)
Decided == <>(state \in {"locked", "cancelled"})
================================================================================
