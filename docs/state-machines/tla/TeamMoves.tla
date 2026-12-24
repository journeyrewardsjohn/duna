------------------------------ MODULE TeamMoves ------------------------------
(***************************************************************************)
(* An organizer moves players between two teams of a division while the    *)
(* players themselves accept their places and pay.  A team is one row: its *)
(* captain, its roster as one JSON value with who has paid, and whether it *)
(* holds a place in the field.                                             *)
(*                                                                         *)
(* A move locks both teams and rewrites them in one transaction.  Paying   *)
(* reads the row, decides, and writes it in a second statement; so does    *)
(* giving the places out (reconciling the field).                          *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/team-board/move.ts             *)
(* (moveTeamPlayer), checkout.ts (markTeamMemberPaid, teamUnchanged),      *)
(* event-operations-service.ts (reconcileDivisionSelection,                *)
(* planDivisionSelection).  Rules: docs/product/team-board.md.             *)
(* Findings F36, F37.                                                      *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Players,
  CompareAndSet,   \* a write lands only on the row it was decided from
  KeepPlace,       \* a team left short by a move keeps the place it had
  MaxMoves

Teams == {"t1", "t2"}
Limit == 3
Other(t) == IF t = "t1" THEN "t2" ELSE "t1"

VARIABLES
  on,        \* on[t]: who is on the team, captain included
  captain,   \* captain[t]
  paidOn,    \* paidOn[t]: whose payment the team's row shows
  received,  \* who has really paid (the order is paid)
  read,      \* read[p]: the row a payment was decided from, if any
  placed,    \* placed[t]: holds a place in the field
  locked,    \* locked[t]: the place was given by hand and stays
  moves

vars == <<on, captain, paidOn, received, read, placed, locked, moves>>

Row(t) == [team |-> t, on |-> on[t], captain |-> captain[t],
           paid |-> paidOn[t]]
FullyPaid(t) == on[t] \subseteq paidOn[t] /\ Cardinality(on[t]) >= 2

Init ==
  /\ on \in [Teams -> SUBSET Players]
  /\ on["t1"] \cap on["t2"] = {}
  /\ on["t1"] \cup on["t2"] = Players
  /\ \A t \in Teams : on[t] # {} /\ Cardinality(on[t]) <= Limit
  /\ captain \in [Teams -> Players]
  /\ \A t \in Teams : captain[t] \in on[t]
  /\ received = {captain["t1"], captain["t2"]}
  /\ paidOn = [t \in Teams |-> {captain[t]}]
  /\ read = [p \in Players |-> {}]
  /\ placed = [t \in Teams |-> TRUE]
  /\ locked = [t \in Teams |-> FALSE]
  /\ moves = 0

(***************************************************************************)
(* Paying: the money arrives, the row is read, the row is written.         *)
(***************************************************************************)
Pay(p) ==
  /\ p \notin received
  /\ received' = received \cup {p}
  /\ UNCHANGED <<on, captain, paidOn, read, placed, locked, moves>>

ReadRow(p) ==
  /\ p \in received
  /\ read[p] = {}
  /\ \E t \in Teams :
       /\ p \in on[t] /\ p \notin paidOn[t]
       /\ read' = [read EXCEPT ![p] = {Row(t)}]
  /\ UNCHANGED <<on, captain, paidOn, received, placed, locked, moves>>

WriteRow(p) ==
  /\ read[p] # {}
  /\ LET r == CHOOSE x \in read[p] : TRUE IN
       IF CompareAndSet /\ r # Row(r.team)
       THEN UNCHANGED <<on, captain, paidOn>>   \* read again and retried
       ELSE \* the roster is one value: writing it writes everyone on it
            /\ on' = [on EXCEPT ![r.team] = r.on]
            /\ captain' = [captain EXCEPT ![r.team] = r.captain]
            /\ paidOn' = [paidOn EXCEPT ![r.team] = r.paid \cup {p}]
  /\ read' = [read EXCEPT ![p] = {}]
  /\ UNCHANGED <<received, placed, locked, moves>>

(***************************************************************************)
(* The organizer.  Leavers and joiners carry their own payment; a captain  *)
(* who leaves hands over to someone who stays.                             *)
(***************************************************************************)
Change(t, leave, join) ==
  LET u == Other(t)
      first == (on[t] \ leave) \cup join
      second == (on[u] \ join) \cup leave
      paid == paidOn[t] \cup paidOn[u]
  IN
  /\ first # {} /\ second # {}
  /\ Cardinality(first) <= Limit /\ Cardinality(second) <= Limit
  /\ on' = [on EXCEPT ![t] = first, ![u] = second]
  /\ \E a \in first, b \in second :
       /\ captain[t] \in first => a = captain[t]
       /\ captain[u] \in second => b = captain[u]
       /\ captain' = [captain EXCEPT ![t] = a, ![u] = b]
  /\ paidOn' = [paidOn EXCEPT ![t] = paid \cap first, ![u] = paid \cap second]
  /\ locked' = IF KeepPlace THEN [x \in Teams |-> locked[x] \/ placed[x]]
               ELSE locked
  /\ moves' = moves + 1
  /\ UNCHANGED <<received, read, placed>>

Move ==
  /\ moves < MaxMoves
  /\ \E t \in Teams, p \in Players :
       /\ p \in on[t]
       /\ \/ Change(t, {p}, {})
          \/ \E q \in on[Other(t)] : Change(t, {p}, {q})

(***************************************************************************)
(* Giving the places out again: only paid teams, and places given by hand. *)
(***************************************************************************)
Reconcile ==
  /\ moves > 0
  /\ placed' = [t \in Teams |-> placed[t] /\ (FullyPaid(t) \/ locked[t])]
  /\ UNCHANGED <<on, captain, paidOn, received, read, locked, moves>>

Next ==
  \/ Move \/ Reconcile
  \/ \E p \in Players : Pay(p) \/ ReadRow(p) \/ WriteRow(p)

Spec == Init /\ [][Next]_vars
        /\ \A p \in Players : WF_vars(ReadRow(p)) /\ WF_vars(WriteRow(p))

(***************************************************************************)
(* What must hold.                                                         *)
(***************************************************************************)
\* Everyone is on one team: nobody is lost, nobody is on two.
OnOneTeam ==
  /\ on["t1"] \cup on["t2"] = Players
  /\ on["t1"] \cap on["t2"] = {}
CaptainPlays == \A t \in Teams : captain[t] \in on[t]
\* A team never shows a payment nobody made, or one of somebody not on it.
PaymentIsReal ==
  \A t \in Teams : paidOn[t] \subseteq (received \cap on[t])
\* Moving a player never costs a team its place.
PlaceKept == \A t \in Teams : placed[t]
\* Whoever paid is shown as paid, on whichever team they are by then.
PaidIsShown ==
  \A p \in Players :
    (p \in received) ~> (\E t \in Teams : p \in on[t] /\ p \in paidOn[t])

\* Witness: a captain can change teams.
WitnessCaptainMoves ==
  ~(\E t \in Teams : moves > 0 /\ captain[t] \in on[t]
      /\ Cardinality(on[t]) = 3 /\ locked[t] /\ received = Players)
=============================================================================
