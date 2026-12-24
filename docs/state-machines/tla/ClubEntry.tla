----------------------------- MODULE ClubEntry -----------------------------
(***************************************************************************)
(* A club enters several teams in a tournament and pays once, hands in     *)
(* rosters, and the host may take one team out and refund its share.       *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/club-entries checkout.ts       *)
(* startClubEntry (places counted and inserted under the event's row       *)
(* lock), releasePlaces, cancelClubEntry; workflows.ts confirming a paid   *)
(* order; roster.ts submitRosterIn; withdraw.ts withdrawClubPlace.         *)
(*                                                                         *)
(* A place is a registration; the entry has no state of its own.           *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Clubs, Capacity, Players,
  LockEvent,      \* counting and holding places is one step
  ClosePage,      \* cancelling closes the payment page first
  NewsInTime,     \* a payment is reported before the hold runs out
  LockRosters,    \* checking and writing a roster is one step per event
  RefundOnce      \* a team's refund has one key, whoever retries it

Slots == {1, 2}   \* the teams one club may enter
Teams == Clubs \X Slots

VARIABLES
  order,     \* order[c]: none, counted, pending, paid, cancelled
  size,      \* size[c]: how many teams it enters
  page,      \* page[c]: none, open, complete, expired
  inTime,    \* inTime[c]: the hold has not run out
  place,     \* place[t]: none, pending, entered, waiting, cancelled, withdrawn
  checked,   \* checked[t]: a roster that passed its check and is not written
  roster,    \* roster[t]: the players handed in
  refunds,   \* refunds[t]: how often this team's share went back
  lost       \* clubs that paid in time and still found no place

vars == <<order, size, page, inTime, place, checked, roster, refunds, lost>>

Mine(c) == {c} \X (1..size[c])
Entered == {t \in Teams : place[t] = "entered"}
Held == {t \in Teams : place[t] = "pending" /\ inTime[t[1]]}
Left == IF Cardinality(Entered \cup Held) >= Capacity THEN 0
        ELSE Capacity - Cardinality(Entered \cup Held)

Init == /\ order = [c \in Clubs |-> "none"]
        /\ size = [c \in Clubs |-> 0]
        /\ page = [c \in Clubs |-> "none"]
        /\ inTime = [c \in Clubs |-> FALSE]
        /\ place = [t \in Teams |-> "none"]
        /\ checked = [t \in Teams |-> {}]
        /\ roster = [t \in Teams |-> {}]
        /\ refunds = [t \in Teams |-> 0]
        /\ lost = {}

Hold(c, n) ==
  /\ order' = [order EXCEPT ![c] = "pending"]
  /\ size' = [size EXCEPT ![c] = n]
  /\ page' = [page EXCEPT ![c] = "open"]
  /\ inTime' = [inTime EXCEPT ![c] = TRUE]
  /\ place' = [t \in Teams |-> IF t \in {c} \X (1..n) THEN "pending" ELSE place[t]]
  /\ UNCHANGED <<checked, roster, refunds, lost>>

(* All the places it asked for, or none.                                   *)
Start(c, n) == /\ order[c] = "none" /\ LockEvent /\ n <= Left
               /\ Hold(c, n)
Count(c, n) == /\ order[c] = "none" /\ ~LockEvent /\ n <= Left
               /\ order' = [order EXCEPT ![c] = "counted"]
               /\ size' = [size EXCEPT ![c] = n]
               /\ UNCHANGED <<page, inTime, place, checked, roster, refunds, lost>>
Insert(c) == order[c] = "counted" /\ Hold(c, size[c])

(* The director pays on the payment page; the news arrives later.          *)
PayPage(c) == /\ page[c] = "open"
              /\ page' = [page EXCEPT ![c] = "complete"]
              /\ UNCHANGED <<order, size, inTime, place, checked, roster, refunds, lost>>
(* The page closes before the hold does, so a hold only runs out under a   *)
(* payment whose news is late.                                             *)
PageExpires(c) == /\ page[c] = "open"
                  /\ page' = [page EXCEPT ![c] = "expired"]
                  /\ UNCHANGED <<order, size, inTime, place, checked, roster, refunds, lost>>
HoldRunsOut(c) == /\ inTime[c] /\ order[c] = "pending"
                  /\ page[c] = "expired" \/ (page[c] = "complete" /\ ~NewsInTime)
                  /\ inTime' = [inTime EXCEPT ![c] = FALSE]
                  /\ UNCHANGED <<order, size, page, place, checked, roster, refunds, lost>>

(* The paid order takes the places left; the rest wait, first come first   *)
(* served. The slots are filled in the order the club listed them.         *)
Room == IF Cardinality(Entered) >= Capacity THEN 0
        ELSE Capacity - Cardinality(Entered)
Confirm(c) ==
  /\ order[c] = "pending" /\ page[c] = "complete"
  /\ order' = [order EXCEPT ![c] = "paid"]
  /\ place' = [t \in Teams |-> IF t \notin Mine(c) THEN place[t]
                               ELSE IF t[2] <= Room THEN "entered" ELSE "waiting"]
  /\ lost' = IF inTime[c] /\ size[c] > Room THEN lost \cup {c} ELSE lost
  /\ UNCHANGED <<size, page, inTime, checked, roster, refunds>>

Release(c) ==
  /\ order' = [order EXCEPT ![c] = "cancelled"]
  /\ place' = [t \in Teams |-> IF t \in Mine(c) THEN "cancelled" ELSE place[t]]
  /\ UNCHANGED <<size, inTime, checked, roster, refunds, lost>>
Lapse(c) == /\ order[c] = "pending" /\ page[c] = "expired"
            /\ Release(c) /\ UNCHANGED page
CancelEntry(c) ==
  /\ order[c] = "pending"
  /\ IF ClosePage
     THEN page[c] # "complete" /\ page' = [page EXCEPT ![c] = "expired"]
     ELSE UNCHANGED page
  /\ Release(c)

(* Rosters: nobody plays for two teams of the division.                    *)
Plays(t) == place[t] \in {"entered", "waiting"}
Free(t, S) == \A o \in Teams \ {t} : Plays(o) => roster[o] \cap S = {}
Submit(t, S) == /\ LockRosters /\ Plays(t) /\ Free(t, S)
                /\ roster' = [roster EXCEPT ![t] = S]
                /\ UNCHANGED <<order, size, page, inTime, place, checked, refunds, lost>>
CheckRoster(t, S) == /\ ~LockRosters /\ Plays(t) /\ checked[t] = {} /\ Free(t, S)
                     /\ checked' = [checked EXCEPT ![t] = S]
                     /\ UNCHANGED <<order, size, page, inTime, place, roster, refunds, lost>>
WriteRoster(t) == /\ checked[t] # {} /\ Plays(t)
                  /\ roster' = [roster EXCEPT ![t] = checked[t]]
                  /\ checked' = [checked EXCEPT ![t] = {}]
                  /\ UNCHANGED <<order, size, page, inTime, place, refunds, lost>>

(* The host takes one team out: the money first, then the place. Either    *)
(* may be interrupted and tried again.                                     *)
Refund(t) == /\ Plays(t) /\ refunds[t] < 2
             /\ RefundOnce => refunds[t] = 0
             /\ refunds' = [refunds EXCEPT ![t] = @ + 1]
             /\ UNCHANGED <<order, size, page, inTime, place, checked, roster, lost>>
Leave(t) == /\ Plays(t) /\ refunds[t] > 0
            /\ place' = [place EXCEPT ![t] = "withdrawn"]
            /\ UNCHANGED <<order, size, page, inTime, checked, roster, refunds, lost>>
Promote(t) == /\ place[t] = "waiting" /\ Room > 0
              /\ place' = [place EXCEPT ![t] = "entered"]
              /\ UNCHANGED <<order, size, page, inTime, checked, roster, refunds, lost>>

Next ==
  \/ \E c \in Clubs :
       \/ \E n \in Slots : Start(c, n) \/ Count(c, n)
       \/ Insert(c) \/ PayPage(c) \/ PageExpires(c) \/ HoldRunsOut(c)
       \/ Confirm(c) \/ Lapse(c) \/ CancelEntry(c)
  \/ \E t \in Teams :
       \/ \E S \in (SUBSET Players) \ {{}} : Submit(t, S) \/ CheckRoster(t, S)
       \/ WriteRoster(t) \/ Refund(t) \/ Leave(t) \/ Promote(t)
Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
NeverOverfull == Cardinality(Entered) <= Capacity
(* Whoever pays while their places are held gets those places. Late news   *)
(* of another payment breaks this (F44): that club was here first.         *)
HeldIsKept == lost = {}
(* Money is never taken for places that were given back.                   *)
NoMoneyForNothing == \A c \in Clubs : ~(order[c] = "cancelled" /\ page[c] = "complete")
(* The places of an unpaid entry are held or given back together.          *)
Together ==
  \A c \in Clubs : order[c] \in {"pending", "cancelled"} =>
    \A a, b \in Mine(c) : place[a] = place[b]
OnePlayerOneTeam ==
  \A a, b \in Teams : (a # b /\ Plays(a) /\ Plays(b)) => roster[a] \cap roster[b] = {}
RefundedOnce == \A t \in Teams : refunds[t] <= 1
OutMeansRefunded == \A t \in Teams : place[t] = "withdrawn" => refunds[t] > 0

(* Witnesses: these must be violated, so the good outcomes are reachable.  *)
WitnessLateNewsWaits ==
  ~(\E c \in Clubs : order[c] = "paid" /\ ~inTime[c] /\ place[<<c, 2>>] = "waiting")
WitnessOneTeamOut ==
  ~(\E c \in Clubs : place[<<c, 1>>] = "withdrawn" /\ place[<<c, 2>>] = "entered"
                       /\ roster[<<c, 2>>] # {})
=============================================================================
