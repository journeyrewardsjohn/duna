---------------------------- MODULE PartnerBoard ----------------------------
(***************************************************************************)
(* The tournament partner board and the team entries it feeds: a post per  *)
(* player, a team entry per captain, join requests, a junior's guardian    *)
(* acting and approving, payment, the registration deadline and the two    *)
(* scheduled sweeps that follow it.                                        *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/partner-board/index.ts        *)
(* (postForPartner, closePartnerPost, requestPartnerPost,                  *)
(* decidePartnerRequest, withdrawPartnerRequest, joinPartnerPost,          *)
(* claimedElsewhere, partnerFit, sweepPartnerPosts);                       *)
(* packages/api/src/checkout.ts (claimTeamEntry, startEventCheckout for a  *)
(* team member); packages/api/src/commerce.ts assertSubjectAuthority;      *)
(* packages/api/src/event-operations-service.ts                            *)
(* withdrawIncompleteTeamEntries; the HQ cron                              *)
(* apps/hq/app/api/cron/event-operations/route.ts.                         *)
(*                                                                         *)
(* One division, teams of two. Each player posts at most once and captains *)
(* at most one entry. A junior never acts: a verified guardian acts for    *)
(* them (assertSubjectAuthority). The two sweeps are separate actions that *)
(* may run in either order or fail, as each is caught on its own in the   *)
(* cron.                                                                   *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Adults,            \* adult players
  Juniors,           \* junior players
  Guardians,         \* guardians (not players)
  GuardianOf,        \* [Juniors -> Guardians]: the verified guardian
  Mixed,             \* the division admits adults and juniors; FALSE = juniors only
  InRange,           \* players inside the posts' Duna Rating range
  Posters,           \* who may post (a bound on the model, not a rule)
  Captains,          \* who may register a team (a bound on the model, not a rule)
  FixSweepClosedEntry,   \* the sweep ends a post whose entry was cancelled or withdrawn
                         \* as expired, rather than marking it filled
  FixClaimPageReadOnly,  \* opening the team page after the deadline no longer marks the
                         \* entry expired (which hid it from the refunding sweep)
  FixOneTeam             \* joining a team, asking to join one and claiming an invitation
                         \* all refuse a player already on a team in the division, as
                         \* captain or as teammate

(* The bounded model's guardians (cfg: GuardianOf <- ModelGuardianOf1 or 2). *)
ModelGuardianOf1 == [j1 |-> "g1"]
ModelGuardianOf2 == [j1 |-> "g1", j2 |-> "g2"]

Players == Adults \cup Juniors
Actors == Players \cup Guardians
NoOne == "noone"
Active == {"assembling", "ready", "confirmed"}

VARIABLES
  phase,       \* registration: "open" or "closed"
  post,        \* [Players -> none | open | filled | expired | closed]
  postEntry,   \* [Players -> BOOLEAN]: the post belongs to the poster's team entry
  entry,       \* [Players -> none | assembling | ready | confirmed | cancelled | expired]
  mate,        \* [Players -> Players \cup {NoOne}]: the claimed teammate of a captain
  invited,     \* [Players -> Players \cup {NoOne}]: an open invitation on a captain's entry
  inviteOk,    \* [Players -> SUBSET Guardians]: guardians who agreed to that invitation
  pairOk,      \* [Players -> SUBSET Guardians]: guardians who agreed to the claimed pairing
  paid,        \* [Players -> SUBSET Players]: whose spots on the entry are paid
  refunded,    \* [Players -> BOOLEAN]: every paid order on the entry was refunded
  req          \* [Players \X Players -> none | pending | approved | declined | ended]
               \* (ended = withdrawn or expired; the unique index allows no second ask)

vars == <<phase, post, postEntry, entry, mate, invited, inviteOk, pairOk, paid,
          refunded, req>>

Pairs == {pq \in Players \X Players : pq[1] # pq[2]}

TypeOK ==
  /\ phase \in {"open", "closed"}
  /\ post \in [Players -> {"none", "open", "filled", "expired", "closed"}]
  /\ postEntry \in [Players -> BOOLEAN]
  /\ entry \in [Players -> {"none", "assembling", "ready", "confirmed", "cancelled", "expired"}]
  /\ mate \in [Players -> Players \cup {NoOne}]
  /\ invited \in [Players -> Players \cup {NoOne}]
  /\ inviteOk \in [Players -> SUBSET Guardians]
  /\ pairOk \in [Players -> SUBSET Guardians]
  /\ paid \in [Players -> SUBSET Players]
  /\ refunded \in [Players -> BOOLEAN]
  /\ req \in [Pairs -> {"none", "pending", "approved", "declined", "ended"}]

Init ==
  /\ phase = "open"
  /\ post = [p \in Players |-> "none"]
  /\ postEntry = [p \in Players |-> FALSE]
  /\ entry = [p \in Players |-> "none"]
  /\ mate = [p \in Players |-> NoOne]
  /\ invited = [p \in Players |-> NoOne]
  /\ inviteOk = [p \in Players |-> {}]
  /\ pairOk = [p \in Players |-> {}]
  /\ paid = [p \in Players |-> {}]
  /\ refunded = [p \in Players |-> FALSE]
  /\ req = [pq \in Pairs |-> "none"]

(* assertSubjectAuthority: an adult for themselves, a verified guardian for *)
(* their junior. A junior's own account satisfies neither.                  *)
ActsFor(a, p) == IF p \in Juniors THEN a = GuardianOf[p] ELSE a = p

(* The division's age rules. *)
Admits(p) == Mixed \/ p \in Juniors

(* partnerFit: in range, and an adult may not partner a junior's post      *)
(* without the guardian's approval. A junior joining an adult's post is    *)
(* the guardian acting, which is that approval.                            *)
Fit(q, p) == /\ Admits(q) /\ q \in InRange
             /\ ~(p \in Juniors /\ q \in Adults)
Eligible(q, p) == Admits(q) /\ (Fit(q, p) \/ req[<<p, q>>] = "approved")
CanRequest(q, p) == Admits(q) /\ ~Fit(q, p)

(* requestDeciders: the poster, or a junior poster's guardian; the one     *)
(* actor ActsFor allows. An approval is that actor's agreement.            *)
Decider(p) == IF p \in Juniors THEN GuardianOf[p] ELSE p
Approver(p, q) == IF req[<<p, q>>] = "approved" THEN Decider(p) ELSE NoOne

(* The entries a player is on: as captain, or as the claimed teammate. *)
TeamsOf(x) == {c \in Players : entry[c] \in Active /\ (c = x \/ mate[c] = x)}

(* claimedElsewhere: as built it looks only for a claimed roster place, *)
(* not for the player's own entry as captain.                            *)
ClaimedAsMate(x) == \E c \in Players : entry[c] \in Active /\ mate[c] = x
OnATeam(x) == TeamsOf(x) # {}
(* Joining or asking to join a team: as built, claimedElsewhere. *)
BlockedFromTeam(x) == IF FixOneTeam THEN OnATeam(x) ELSE ClaimedAsMate(x)
(* claimTeamEntry from an invitation: as built, no check at all. *)
BlockedFromClaim(x) == IF FixOneTeam THEN OnATeam(x) ELSE FALSE

(* Consent that a pairing of an adult and a junior needs: the junior's     *)
(* guardian, by acting or by approving.                                    *)
GuardianConsent(a, appr) ==
  (IF a \in Guardians THEN {a} ELSE {}) \cup (IF appr \in Guardians THEN {appr} ELSE {})

ExpirePendingOn(p) ==
  [pq \in Pairs |-> IF pq[1] = p /\ req[pq] = "pending" THEN "ended" ELSE req[pq]]

---------------------------------------------------------------------------
(* Checkout for a captain: the entry is made and the captain's spot paid. *)
Register(a, c) ==
  /\ phase = "open" /\ c \in Captains /\ ActsFor(a, c) /\ Admits(c)
  /\ entry[c] = "none" /\ TeamsOf(c) = {}
  /\ entry' = [entry EXCEPT ![c] = "assembling"]
  /\ paid' = [paid EXCEPT ![c] = {c}]
  /\ UNCHANGED <<phase, post, postEntry, mate, invited, inviteOk, pairOk, refunded, req>>

(* postForPartner: with the poster's entry (a place to fill), or as a free *)
(* agent with no team yet.                                                  *)
PostWithEntry(a, p) ==
  /\ phase = "open" /\ p \in Posters /\ ActsFor(a, p) /\ Admits(p) /\ post[p] = "none"
  /\ entry[p] = "assembling" /\ mate[p] = NoOne
  /\ post' = [post EXCEPT ![p] = "open"]
  /\ postEntry' = [postEntry EXCEPT ![p] = TRUE]
  /\ UNCHANGED <<phase, entry, mate, invited, inviteOk, pairOk, paid, refunded, req>>

PostFreeAgent(a, p) ==
  /\ phase = "open" /\ p \in Posters /\ ActsFor(a, p) /\ Admits(p) /\ post[p] = "none"
  /\ TeamsOf(p) = {}
  /\ post' = [post EXCEPT ![p] = "open"]
  /\ UNCHANGED <<phase, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded, req>>

(* closePartnerPost: the poster or their guardian; pending requests end. *)
ClosePost(a, p) ==
  /\ ActsFor(a, p) /\ post[p] = "open"
  /\ post' = [post EXCEPT ![p] = "closed"]
  /\ req' = ExpirePendingOn(p)
  /\ UNCHANGED <<phase, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded>>

(* requestPartnerPost: only when a direct join is refused but a request is *)
(* possible; one request per post and player.                               *)
Request(a, q, p) ==
  /\ phase = "open" /\ q # p /\ ActsFor(a, q) /\ post[p] = "open"
  /\ CanRequest(q, p)
  /\ IF postEntry[p] THEN ~BlockedFromTeam(q) ELSE ~ClaimedAsMate(q)
  /\ req[<<p, q>>] = "none"
  /\ req' = [req EXCEPT ![<<p, q>>] = "pending"]
  /\ UNCHANGED <<phase, post, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded>>

(* decidePartnerRequest: the poster, or a junior poster's guardian. *)
Decide(a, p, q, yes) ==
  /\ q # p /\ ActsFor(a, p) /\ req[<<p, q>>] = "pending"
  /\ req' = [req EXCEPT ![<<p, q>>] = IF yes THEN "approved" ELSE "declined"]
  /\ UNCHANGED <<phase, post, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded>>

WithdrawRequest(a, q, p) ==
  /\ q # p /\ ActsFor(a, q) /\ req[<<p, q>>] = "pending"
  /\ req' = [req EXCEPT ![<<p, q>>] = "ended"]
  /\ UNCHANGED <<phase, post, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded>>

(* joinPartnerPost on a post with a team entry: claimTeamEntry for q, the *)
(* post fills and its pending requests end.                               *)
JoinEntry(a, q, p) ==
  /\ phase = "open" /\ q # p /\ ActsFor(a, q) /\ post[p] = "open" /\ postEntry[p]
  /\ Eligible(q, p) /\ entry[p] = "assembling" /\ mate[p] = NoOne
  /\ ~BlockedFromTeam(q)
  /\ mate' = [mate EXCEPT ![p] = q]
  /\ pairOk' = [pairOk EXCEPT ![p] = GuardianConsent(a, Approver(p, q))]
  /\ post' = [post EXCEPT ![p] = "filled"]
  /\ req' = ExpirePendingOn(p)
  /\ invited' = [invited EXCEPT ![p] = NoOne]
  /\ UNCHANGED <<phase, postEntry, entry, inviteOk, paid, refunded>>

(* joinPartnerPost on a free agent's post: q registers (paying their own  *)
(* spot) with the poster invited, or invites the poster to q's own entry. *)
JoinFreeAgent(a, q, p) ==
  /\ phase = "open" /\ q # p /\ ActsFor(a, q) /\ post[p] = "open" /\ ~postEntry[p]
  /\ Eligible(q, p) /\ ~ClaimedAsMate(q)
  /\ \/ /\ q \in Captains /\ entry[q] = "none" /\ TeamsOf(q) = {}
        /\ entry' = [entry EXCEPT ![q] = "assembling"]
        /\ paid' = [paid EXCEPT ![q] = {q}]
     \/ /\ entry[q] = "assembling" /\ mate[q] = NoOne /\ invited[q] = NoOne
        /\ UNCHANGED <<entry, paid>>
  /\ invited' = [invited EXCEPT ![q] = p]
  /\ inviteOk' = [inviteOk EXCEPT ![q] = GuardianConsent(a, Approver(p, q))]
  /\ UNCHANGED <<phase, post, postEntry, mate, pairOk, refunded, req>>

(* claimTeamEntry from the invitation link (the team claim page). *)
ClaimInvite(a, x, c) ==
  /\ phase = "open" /\ ActsFor(a, x) /\ invited[c] = x
  /\ entry[c] = "assembling" /\ mate[c] = NoOne /\ Admits(x)
  /\ ~BlockedFromClaim(x)
  /\ mate' = [mate EXCEPT ![c] = x]
  /\ invited' = [invited EXCEPT ![c] = NoOne]
  /\ pairOk' = [pairOk EXCEPT ![c] = inviteOk[c] \cup GuardianConsent(a, NoOne)]
  /\ UNCHANGED <<phase, post, postEntry, entry, inviteOk, paid, refunded, req>>

(* A teammate's spot is paid (by them, their guardian or the captain); the *)
(* entry is ready when the whole roster is claimed and paid.                *)
Pay(a, c) ==
  /\ phase = "open" /\ entry[c] = "assembling" /\ mate[c] # NoOne
  /\ mate[c] \notin paid[c]
  /\ ActsFor(a, mate[c]) \/ ActsFor(a, c)
  /\ paid' = [paid EXCEPT ![c] = @ \cup {mate[c]}]
  /\ entry' = [entry EXCEPT ![c] = "ready"]
  /\ UNCHANGED <<phase, post, postEntry, mate, invited, inviteOk, pairOk, refunded, req>>

(* The captain withdraws before the deadline; what was paid is refunded. *)
Cancel(a, c) ==
  /\ phase = "open" /\ ActsFor(a, c) /\ entry[c] = "assembling"
  /\ entry' = [entry EXCEPT ![c] = "cancelled"]
  /\ refunded' = [refunded EXCEPT ![c] = TRUE]
  /\ UNCHANGED <<phase, post, postEntry, mate, invited, inviteOk, pairOk, paid, req>>

CloseRegistration ==
  /\ phase = "open" /\ phase' = "closed"
  /\ UNCHANGED <<post, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded, req>>

(* Seeding takes complete entries only. *)
Confirm(c) ==
  /\ phase = "closed" /\ entry[c] = "ready"
  /\ entry' = [entry EXCEPT ![c] = "confirmed"]
  /\ UNCHANGED <<phase, post, postEntry, mate, invited, inviteOk, pairOk, paid, refunded, req>>

(* withdrawIncompleteTeamEntries: one entry per step (each is its own     *)
(* batch); every paid order on it is refunded.                            *)
WithdrawIncomplete(c) ==
  /\ phase = "closed" /\ entry[c] = "assembling"
  /\ entry' = [entry EXCEPT ![c] = "expired"]
  /\ refunded' = [refunded EXCEPT ![c] = TRUE]
  /\ UNCHANGED <<phase, post, postEntry, mate, invited, inviteOk, pairOk, paid, req>>

(* buildTeamClaimSummary (anyone opening the team link or team page): as *)
(* built, an assembling entry past its claim expiry (the registration     *)
(* deadline) is written "expired" on read, with no refund.               *)
ReadClaimPage(c) ==
  /\ ~FixClaimPageReadOnly
  /\ phase = "closed" /\ entry[c] = "assembling"
  /\ entry' = [entry EXCEPT ![c] = "expired"]
  /\ UNCHANGED <<phase, post, postEntry, mate, invited, inviteOk, pairOk, paid, refunded, req>>

(* sweepPartnerPosts, in its three statements: expire posts past their     *)
(* deadline; end posts whose team is settled; expire requests on posts     *)
(* that are no longer open. As built, the second statement marks a post    *)
(* "filled" whenever its entry is no longer assembling, including an entry *)
(* that was cancelled or withdrawn.                                        *)
PostOutcome(p) ==
  IF phase = "closed" THEN "expired"
  ELSE IF postEntry[p] /\ entry[p] # "assembling"
    THEN IF FixSweepClosedEntry /\ entry[p] \in {"cancelled", "expired"}
           THEN "expired" ELSE "filled"
  ELSE IF ~postEntry[p] /\ TeamsOf(p) # {} THEN "filled"
  ELSE "open"

SweepPosts ==
  /\ \E p \in Players : post[p] = "open" /\ PostOutcome(p) # "open"
  /\ post' = [p \in Players |-> IF post[p] = "open" THEN PostOutcome(p) ELSE post[p]]
  /\ req' = [pq \in Pairs |->
               IF req[pq] = "pending" /\ post'[pq[1]] # "open" THEN "ended" ELSE req[pq]]
  /\ UNCHANGED <<phase, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded>>

SweepRequests ==
  /\ \E pq \in Pairs : req[pq] = "pending" /\ post[pq[1]] # "open"
  /\ req' = [pq \in Pairs |->
               IF req[pq] = "pending" /\ post[pq[1]] # "open" THEN "ended" ELSE req[pq]]
  /\ UNCHANGED <<phase, post, postEntry, entry, mate, invited, inviteOk, pairOk, paid, refunded>>

Next ==
  \/ \E a \in Actors, p \in Players :
       \/ Register(a, p) \/ PostWithEntry(a, p) \/ PostFreeAgent(a, p)
       \/ ClosePost(a, p) \/ Pay(a, p) \/ Cancel(a, p)
  \/ \E a \in Actors, p, q \in Players :
       \/ Request(a, q, p) \/ WithdrawRequest(a, q, p)
       \/ Decide(a, p, q, TRUE) \/ Decide(a, p, q, FALSE)
       \/ JoinEntry(a, q, p) \/ JoinFreeAgent(a, q, p) \/ ClaimInvite(a, q, p)
  \/ CloseRegistration
  \/ \E c \in Players : Confirm(c) \/ WithdrawIncomplete(c) \/ ReadClaimPage(c)
  \/ SweepPosts \/ SweepRequests

(* People are never forced to act; the cron is. *)
Fairness ==
  /\ \A c \in Players : WF_vars(WithdrawIncomplete(c))
  /\ WF_vars(SweepPosts) /\ WF_vars(SweepRequests)

Spec == Init /\ [][Next]_vars /\ Fairness

---------------------------------------------------------------------------
(* Safety *)

(* A junior's own account never takes a step: every action is gated by    *)
(* ActsFor, and a junior acts for no one, not even themselves.            *)
JuniorsNeverAct == \A j \in Juniors, p \in Players : ~ActsFor(j, p)
ASSUME JuniorsNeverAct

(* Every pairing respects the division's age rules. *)
AgeRulesHold ==
  \A c \in Players : entry[c] # "none" => Admits(c) /\ (mate[c] # NoOne => Admits(mate[c]))

(* An adult and a junior are only ever on one team with the junior's       *)
(* guardian having agreed to that pairing.                                 *)
JuniorWithAdultNeedsGuardian ==
  \A c \in Players :
    mate[c] # NoOne /\ ({c, mate[c]} \cap Juniors # {}) /\ ({c, mate[c]} \cap Adults # {}) =>
      \A j \in {c, mate[c]} \cap Juniors : GuardianOf[j] \in pairOk[c]

(* A player is on at most one live team in the division. *)
OneTeamPerPlayer == \A x \in Players : Cardinality(TeamsOf(x)) <= 1

(* A complete entry has its whole roster claimed and paid. *)
ReadyMeansComplete ==
  \A c \in Players : entry[c] \in {"ready", "confirmed"} =>
    mate[c] # NoOne /\ paid[c] = {c, mate[c]}

(* Money: an entry that ends without playing returns everything paid; one  *)
(* that plays (or may still) has refunded nothing.                         *)
RefundsExact ==
  \A c \in Players :
    /\ entry[c] \in {"cancelled", "expired"} => refunded[c]
    /\ entry[c] \in Active \cup {"none"} => ~refunded[c]

(* A post the board shows as "found a partner" has one: its entry has a    *)
(* claimed teammate, or the free agent is on a team.                      *)
FilledMeansPartnered ==
  \A p \in Players : post[p] = "filled" =>
    IF postEntry[p] THEN mate[p] # NoOne
    ELSE \E c \in Players : entry[c] # "none" /\ (c = p \/ mate[c] = p)

(* Nothing joins or claims after registration closes. *)
RosterFrozenAfterClose ==
  [][phase = "closed" => mate' = mate /\ invited' = invited]_vars

(* A declined request stays declined; one request per post and player. *)
DeclinedIsFinal ==
  [][\A pq \in Pairs : req[pq] = "declined" => req'[pq] = "declined"]_vars

(* Witnesses (each must be violated, to show the model reaches the case):  *)
(* an adult on a junior's team after the guardian approved a request, and *)
(* a complete mixed-age team.                                              *)
NoApprovedAdultOnJuniorTeam ==
  ~\E j \in Juniors : mate[j] \in Adults /\ req[<<j, mate[j]>>] = "approved"
NoCompleteMixedTeam ==
  ~\E c \in Players : entry[c] = "ready" /\ mate[c] # NoOne
                      /\ {c, mate[c]} \cap Juniors # {} /\ {c, mate[c]} \cap Adults # {}

(* Liveness: once registration closes, the cron settles everything. *)
DeadlineSettles ==
  phase = "closed" ~>
    /\ \A c \in Players : entry[c] # "assembling"
    /\ \A p \in Players : post[p] # "open"
    /\ \A pq \in Pairs : req[pq] # "pending"
=============================================================================
