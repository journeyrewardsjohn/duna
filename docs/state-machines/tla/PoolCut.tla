------------------------------- MODULE PoolCut ------------------------------
(***************************************************************************)
(* Who comes out of a pool when teams tie at the advancement line, and the *)
(* play-off that decides it (docs/design/hq-seeding-and-tiebreakers.md).   *)
(*                                                                         *)
(* A pool of four plays a round robin (six matches, one per pair);       *)
(* Adv teams advance.  Earned criteria rank first: matches won, then head  *)
(* to head among the teams level on wins (sets won is folded into the     *)
(* abstract result: a result is just a winner here).  A team is in, out,  *)
(* or on the cut.  As built (league-engine computeStandings) points and a *)
(* hashed coin flip always separate a cut; the design lets the cut be     *)
(* played off instead, and voids a play-off that a correction made stale. *)
(*                                                                         *)
(* Actors: players finish matches and play-offs (weakly fair), the engine *)
(* resolves the pool (weakly fair), the desk may correct one result and   *)
(* may start the bracket (never forced).                                  *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Adv,            \* teams advancing from the pool (1 or 2)
  FixPlayoff,     \* a tie at the line is played off, never decided on points
  FixVoidStale    \* a correction that changes who is tied voids the play-off

Team == {"a", "b", "c", "d"}
Matches == {p \in SUBSET Team : Cardinality(p) = 2}
Sides(m) == m
None == "none"

VARIABLES
  res,        \* res[m]: the winner, or none
  corrected,  \* one correction explored
  late,       \* the correction came after the bracket started
  po,         \* the play-off: [st |-> none / waiting / decided, teams, win]
  seats,      \* teams written into the bracket from this pool
  started     \* the first bracket match with these seats has started

NoPlayoff == [st |-> None, teams |-> {}, win |-> {}, k |-> 0]

vars == <<res, corrected, late, po, seats, started>>

Init ==
  /\ res = [m \in Matches |-> None] /\ corrected = FALSE /\ late = FALSE
  /\ po = NoPlayoff
  /\ seats = {} /\ started = FALSE

Complete == \A m \in Matches : res[m] # None
Wr(r, t) == Cardinality({m \in Matches : r[m] = t})
Hr(r, t) == Cardinality({m \in Matches : r[m] = t
                         /\ \A x \in Sides(m) : Wr(r, x) = Wr(r, t)})
Better(r, u, t) == Wr(r, u) > Wr(r, t) \/ (Wr(r, u) = Wr(r, t) /\ Hr(r, u) > Hr(r, t))
Same(r, u, t) == Wr(r, u) = Wr(r, t) /\ Hr(r, u) = Hr(r, t)
InOf(r) == {t \in Team : Cardinality({u \in Team : Better(r, u, t)})
                         + Cardinality({u \in Team : Same(r, u, t)}) <= Adv}
OutOf(r) == {t \in Team : Cardinality({u \in Team : Better(r, u, t)}) >= Adv}
CutOf(r) == Team \ (InOf(r) \cup OutOf(r))
In == InOf(res)
Cut == CutOf(res)
Spots == Adv - Cardinality(In)

Play(m, w) ==
  /\ res[m] = None /\ w \in Sides(m)
  /\ res' = [res EXCEPT ![m] = w]
  /\ UNCHANGED <<corrected, late, po, seats, started>>

(* The desk corrects one result: the other team won. *)
Correct(m) ==
  /\ res[m] # None /\ ~corrected
  /\ LET w == CHOOSE x \in Sides(m) : x # res[m]
         res2 == [res EXCEPT ![m] = w] IN
     /\ res' = res2
     /\ corrected' = TRUE
     /\ late' = started
     (* Before the bracket starts its seats are worked out again. *)
     /\ seats' = IF started THEN seats ELSE {}
     (* Fixed: a correction that changes who is tied voids the play-off. *)
     /\ po' = IF FixVoidStale /\ ~started /\ CutOf(res2) # po.teams
                THEN NoPlayoff
                ELSE po
  /\ UNCHANGED started

(* The engine resolves the pool once it is complete. *)
Resolve ==
  /\ Complete /\ seats = {} /\ ~started
  /\ IF Cut = {}
       THEN seats' = In /\ UNCHANGED po
     ELSE IF ~FixPlayoff
       THEN \E S \in SUBSET Cut : Cardinality(S) = Spots /\ seats' = In \cup S /\ UNCHANGED po
     ELSE IF po.st = "decided" /\ (FixVoidStale => po.teams = Cut)
       THEN seats' = In \cup po.win /\ UNCHANGED po
     ELSE /\ po.st = None
          /\ po' = [st |-> "waiting", teams |-> Cut, win |-> {}, k |-> Spots]
          /\ UNCHANGED seats
  /\ UNCHANGED <<res, corrected, late, started>>

(* The tied teams play it off (a set to 15, a match, or a mini round robin). *)
PlayOff(S) ==
  /\ po.st = "waiting" /\ S \subseteq po.teams
  /\ Cardinality(S) = po.k
  /\ po' = [po EXCEPT !.st = "decided", !.win = S]
  /\ UNCHANGED <<res, corrected, late, seats, started>>

StartBracket ==
  /\ seats # {} /\ ~started
  /\ started' = TRUE
  /\ UNCHANGED <<res, corrected, late, po, seats>>

Next ==
  \/ \E m \in Matches, w \in Team : Play(m, w)
  \/ \E m \in Matches : Correct(m)
  \/ Resolve \/ StartBracket
  \/ \E S \in SUBSET Team : PlayOff(S)

Spec == Init /\ [][Next]_vars
        /\ \A m \in Matches : WF_vars(\E w \in Team : Play(m, w))
        /\ WF_vars(Resolve)
        /\ WF_vars(\E S \in SUBSET Team : PlayOff(S))

---------------------------------------------------------------------------
TypeOK ==
  /\ res \in [Matches -> Team \cup {None}]
  /\ seats \subseteq Team /\ started \in BOOLEAN

(* Nobody goes through, or out, on points: unless a director let a started *)
(* bracket stand after a late correction, the seats are the teams in on     *)
(* earned criteria plus the winners of a play-off among exactly the teams   *)
(* tied at the line.                                                        *)
NeverOutOnPoints ==
  (seats # {} /\ ~late) =>
    /\ In \subseteq seats
    /\ seats \ In \subseteq (IF po.st = "decided" /\ po.teams = Cut THEN po.win ELSE {})

(* The bracket always gets the right number of teams. *)
RightCount == seats # {} => Cardinality(seats) = Adv

(* The pool is eventually resolved. *)
Seated == <>(seats # {})
=============================================================================
