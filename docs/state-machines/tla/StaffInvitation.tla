-------------------------- MODULE StaffInvitation --------------------------
(***************************************************************************)
(* Someone accepts a club's invitation to its team and opens the club in   *)
(* HQ. Two systems hold who may: Duna's roster (the role) and the identity *)
(* provider (which clubs HQ lists).                                        *)
(*                                                                         *)
(* Code modelled: packages/api/src/operator-service.ts                     *)
(* claimStaffInvitation, updateStaffProfile; services/staff-access         *)
(* openStaffClubs (after accepting, and when HQ lists clubs); context.ts   *)
(* resolveWorkOSActor.                                                     *)
(*                                                                         *)
(* One invitation, one club. The provider may refuse a bounded number of   *)
(* times. Two pages can open at once.                                      *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  People, MaxFailures,
  OpenAfterAccept,   \* accepting also adds the person with the provider
  HealOnVisit,       \* HQ adds the clubs the roster has and the provider lacks
  KeepRemoved        \* signing in gives no role to someone who had one taken

VARIABLES
  claimedBy,   \* "nobody", or who accepted
  roster,      \* roster[p]: none, active, removed
  provider,    \* people the provider has in the club
  opening,     \* people a request is about to add with the provider
  failures

vars == <<claimedBy, roster, provider, opening, failures>>

Init == /\ claimedBy = "nobody"
        /\ roster = [p \in People |-> "none"]
        /\ provider = {}
        /\ opening = {}
        /\ failures = 0

(* The claim is one transaction; a repeat by the same person writes nothing *)
(* but tries the provider again.                                           *)
Accept(p) ==
  /\ claimedBy \in {"nobody", p}
  /\ claimedBy' = p
  /\ roster' = IF claimedBy = "nobody"
               THEN [roster EXCEPT ![p] = "active"] ELSE roster
  /\ opening' = IF OpenAfterAccept /\ roster'[p] = "active"
                THEN opening \cup {p} ELSE opening
  /\ UNCHANGED <<provider, failures>>

Visit(p) ==
  /\ HealOnVisit /\ roster[p] = "active" /\ p \notin provider
  /\ opening' = opening \cup {p}
  /\ UNCHANGED <<claimedBy, roster, provider, failures>>

ProviderAdds(p) ==
  /\ p \in opening
  /\ provider' = provider \cup {p}
  /\ opening' = opening \ {p}
  /\ UNCHANGED <<claimedBy, roster, failures>>
ProviderRefuses(p) ==
  /\ p \in opening /\ failures < MaxFailures
  /\ failures' = failures + 1
  /\ opening' = opening \ {p}
  /\ UNCHANGED <<claimedBy, roster, provider>>

(* The provider keeps the membership; Duna's roster decides.               *)
Remove(p) ==
  /\ roster[p] = "active"
  /\ roster' = [roster EXCEPT ![p] = "removed"]
  /\ UNCHANGED <<claimedBy, provider, opening, failures>>

(* Signing in to HQ gives a first role to someone only the provider knows. *)
SignIn(p) ==
  /\ p \in provider
  /\ roster[p] = "none" \/ (roster[p] = "removed" /\ ~KeepRemoved)
  /\ roster' = [roster EXCEPT ![p] = "active"]
  /\ UNCHANGED <<claimedBy, provider, opening, failures>>

Next == \E p \in People :
          \/ Accept(p) \/ Visit(p) \/ ProviderAdds(p) \/ ProviderRefuses(p)
          \/ Remove(p) \/ SignIn(p)

(* A person who works there keeps opening HQ; requests finish.             *)
Fairness == \A p \in People :
              /\ WF_vars(Visit(p))
              /\ WF_vars(ProviderAdds(p))
Spec == Init /\ [][Next]_vars /\ Fairness

----------------------------------------------------------------------------
CanOpen(p) == p \in provider /\ roster[p] = "active"

OneAccepts == Cardinality({p \in People : roster[p] # "none"}) <= 1
OnlyTheInvited == \A p \in provider : claimedBy = p
(* Being taken off the team lasts until someone invites them again.        *)
RemovedStaysOut ==
  [][\A p \in People : roster[p] = "removed" => roster'[p] = "removed"]_vars
(* Whoever accepted gets into the club that invited them.                  *)
AcceptedGetsIn ==
  \A p \in People : (roster[p] = "active") ~> (CanOpen(p) \/ roster[p] = "removed")

(* Witness: the provider refused once and the person still got in.         *)
WitnessHealed == ~(failures > 0 /\ \E p \in People : CanOpen(p))
=============================================================================
