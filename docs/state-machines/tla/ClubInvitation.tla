--------------------------- MODULE ClubInvitation ---------------------------
(***************************************************************************)
(* A club writes to a player or a parent, corrects an address, and someone *)
(* accepts: the club's record of the player becomes that account's.        *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/club-invitations addresses.ts  *)
(* saveAddresses; index.ts sendInvitations, sendDue and sendOne (a lease,  *)
(* then a write that only settles its own send), claimInvitation;          *)
(* club-teams/people.ts replacePerson.                                     *)
(*                                                                         *)
(* Invitation i holds one address. All are for the same club record.       *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Addresses, Accounts, MaxSends,
  ApprovedOnly,   \* the sender skips addresses nobody said to write to
  SettleOwn,      \* a finished send writes only over the state it started from
  RecordLocked    \* accepting checks under a lock that the record is free

VARIABLES
  inv,       \* inv[a]: none, ready, queued, sent, failed, claimed, cancelled
  sends,     \* sends[a]: how often a person approved a send
  flying,    \* flying[a]: 0, or the approval an email on its way belongs to
  mails,     \* mails[a]: emails that went out
  owners,    \* accounts that took the club's record over
  accepting  \* accepting[p]: the address whose link p passed the check with

vars == <<inv, sends, flying, mails, owners, accepting>>
Nothing == "nothing"
Live == {a \in Addresses : inv[a] \notin {"none", "cancelled"}}
Open(a) == inv[a] \in {"queued", "sent", "failed"}

Init == /\ inv = [a \in Addresses |-> "none"]
        /\ sends = [a \in Addresses |-> 0]
        /\ flying = [a \in Addresses |-> 0]
        /\ mails = [a \in Addresses |-> 0]
        /\ owners = {}
        /\ accepting = [p \in Accounts |-> Nothing]

(* A corrected address takes the place of one not accepted yet.            *)
Save(a) ==
  /\ inv[a] = "none" /\ \A b \in Addresses : inv[b] # "claimed"
  /\ inv' = [b \in Addresses |->
               IF b = a THEN "ready" ELSE IF b \in Live THEN "cancelled" ELSE inv[b]]
  /\ UNCHANGED <<sends, flying, mails, owners, accepting>>
Approve(a) ==
  /\ inv[a] \in {"ready", "sent", "failed"} /\ sends[a] < MaxSends
  /\ inv' = [inv EXCEPT ![a] = "queued"]
  /\ sends' = [sends EXCEPT ![a] = @ + 1]
  /\ UNCHANGED <<flying, mails, owners, accepting>>
(* The lease; a sender that died leaves it and the next one takes it over, *)
(* with the same key, so the mail service sends once per approval.         *)
Take(a) ==
  /\ inv[a] = "queued" \/ (inv[a] = "ready" /\ ~ApprovedOnly)
  /\ flying[a] = 0
  /\ flying' = [flying EXCEPT ![a] = sends[a] + 1]
  /\ mails' = [mails EXCEPT ![a] = IF @ <= sends[a] THEN @ + 1 ELSE @]
  /\ UNCHANGED <<inv, sends, owners, accepting>>
Settle(a, result) ==
  /\ flying[a] > 0
  /\ inv' = IF ~SettleOwn \/ (inv[a] = "queued" /\ flying[a] = sends[a] + 1)
            THEN [inv EXCEPT ![a] = result] ELSE inv
  /\ flying' = [flying EXCEPT ![a] = 0]
  /\ UNCHANGED <<sends, mails, owners, accepting>>

(* Accepting with the link from an email.                                  *)
Look(p, a) ==
  /\ accepting[p] = Nothing /\ mails[a] > 0 /\ Open(a)
  /\ accepting' = [accepting EXCEPT ![p] = a]
  /\ UNCHANGED <<inv, sends, flying, mails, owners>>
Accept(p) ==
  LET a == accepting[p] IN
  /\ a # Nothing
  /\ accepting' = [accepting EXCEPT ![p] = Nothing]
  /\ IF RecordLocked /\ (~Open(a) \/ owners # {})
     THEN UNCHANGED <<inv, owners>>
     ELSE /\ owners' = owners \cup {p}
          /\ inv' = [inv EXCEPT ![a] = "claimed"]
  /\ UNCHANGED <<sends, flying, mails>>

Next == \/ \E a \in Addresses :
             \/ Save(a) \/ Approve(a) \/ Take(a)
             \/ Settle(a, "sent") \/ Settle(a, "failed")
        \/ \E p \in Accounts : Accept(p) \/ \E a \in Addresses : Look(p, a)
Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* Nobody is written to before a person says so, or more often than that.  *)
OnlyApprovedMail == \A a \in Addresses : mails[a] <= sends[a]
OneOwner == Cardinality(owners) <= 1
(* Once accepted it stays accepted.                                        *)
AcceptedStays == owners # {} => \E a \in Addresses : inv[a] = "claimed"
OneLiveAddress == Cardinality(Live) <= 1

(* Witness: accepted on a corrected address after a first, wrong one.      *)
WitnessCorrected ==
  ~(\E a, b \in Addresses : inv[a] = "cancelled" /\ mails[a] > 0 /\ inv[b] = "claimed")
=============================================================================
