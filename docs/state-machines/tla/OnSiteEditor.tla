--------------------------- MODULE OnSiteEditor ---------------------------
(***************************************************************************)
(* Editing a club's website on its own address: a preview link             *)
(* (/page?preview=code) that shows the newest finished version, the sign-in *)
(* that lets an owner or manager edit there, and the owner's publish.       *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/website-workspace/on-site.ts,  *)
(* with publishChange and worker.ts build() behind it. The work on a change *)
(* and the publish itself are in WebsiteChange.tla; here a round is one     *)
(* action that ends in a version or in nothing.                            *)
(*                                                                         *)
(* Versions are numbered as they finish; 0 is the site before any change.  *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  People,
  MaxVersions,   \* finished versions
  MaxChanges,    \* changes started from the link
  PublishNames,  \* publish says which version the owner is looking at
  RoleReread,    \* roles are read again on every request, not at sign-in
  LinkLocked,    \* the first ask holds the link's row while it attaches
  KeepsFinished, \* a new round leaves the last finished version on the link
  CodeOnce       \* a sign-in code is spent when it is exchanged

VARIABLES
  role,      \* [People -> owner | manager | none], in HQ, now
  signedAs,  \* [People -> the role they had when they signed in]
  grant,     \* [People -> none | code | open | ended]
  tokens,    \* [People -> tokens given for the last code]
  asking,    \* people whose first ask has read that the link has no change
  changes,   \* open changes the link started
  made,      \* changes ever started
  working,   \* a round is under way
  head,      \* the open change's newest finished version, 0 for none
  shown,     \* what the change offers the link, 0 for none
  live,      \* the version visitors get
  finished,  \* every version that built
  count,
  looking,   \* [People -> the version on their screen]
  badAct,    \* someone acted without the role for it at that moment
  unseen     \* an owner published a version that was not on their screen

vars == <<role, signedAs, grant, tokens, asking, changes, made, working, head,
          shown, live, finished, count, looking, badAct, unseen>>
session == <<role, signedAs, grant, tokens>>
site == <<changes, made, working, head, shown, live, finished, count>>

Init ==
  /\ role \in [People -> {"owner", "manager"}]
  /\ \E p \in People : role[p] = "owner"
  /\ signedAs = [p \in People |-> "none"]
  /\ grant = [p \in People |-> "none"]
  /\ tokens = [p \in People |-> 0]
  /\ asking = {} /\ changes = 0 /\ made = 0 /\ working = FALSE
  /\ head = 0 /\ shown = 0 /\ live = 0 /\ finished = {0} /\ count = 0
  /\ looking = [p \in People |-> 0]
  /\ badAct = FALSE /\ unseen = FALSE

OnLink == IF changes > 0 /\ shown > 0 THEN shown ELSE live
Role(p) == IF RoleReread THEN role[p] ELSE signedAs[p]
MayEdit(p) == grant[p] = "open" /\ Role(p) \in {"owner", "manager"}
Acts(p, need) == badAct' = (badAct \/ role[p] \notin need)
Editors == {"owner", "manager"}

SignIn(p) ==
  /\ role[p] \in Editors /\ grant[p] \in {"none", "ended"}
  /\ grant' = [grant EXCEPT ![p] = "code"]
  /\ signedAs' = [signedAs EXCEPT ![p] = role[p]]
  /\ tokens' = [tokens EXCEPT ![p] = 0]
  /\ UNCHANGED <<role, asking, site, looking, badAct, unseen>>
(* The code comes back in the address; someone may open it twice. *)
Exchange(p) ==
  /\ grant[p] = "code" \/ (~CodeOnce /\ grant[p] = "open" /\ tokens[p] < 2)
  /\ grant' = [grant EXCEPT ![p] = "open"]
  /\ tokens' = [tokens EXCEPT ![p] = @ + 1]
  /\ UNCHANGED <<role, signedAs, asking, site, looking, badAct, unseen>>
End(p) ==
  /\ grant[p] \in {"code", "open"}
  /\ grant' = [grant EXCEPT ![p] = "ended"]
  /\ UNCHANGED <<role, signedAs, tokens, asking, site, looking, badAct, unseen>>
LoseRole(p) ==
  /\ role[p] \in Editors
  /\ role' = [role EXCEPT ![p] = "none"]
  /\ UNCHANGED <<signedAs, grant, tokens, asking, site, looking, badAct, unseen>>

(* The panel looks again every few seconds. *)
Look(p) ==
  /\ looking[p] # OnLink /\ looking' = [looking EXCEPT ![p] = OnLink]
  /\ UNCHANGED <<session, asking, site, badAct, unseen>>

(* The first ask starts the link's change; two people may ask at once. *)
FirstAskReads(p) ==
  /\ MayEdit(p) /\ changes = 0 /\ made < MaxChanges /\ p \notin asking
  /\ LinkLocked => asking = {}
  /\ asking' = asking \cup {p}
  /\ UNCHANGED <<session, site, looking, badAct, unseen>>
FirstAskSaves(p) ==
  /\ p \in asking /\ asking' = asking \ {p}
  /\ IF MayEdit(p) /\ made < MaxChanges
       THEN /\ changes' = changes + 1 /\ made' = made + 1 /\ working' = TRUE
            /\ head' = 0 /\ shown' = 0 /\ Acts(p, Editors)
       ELSE UNCHANGED <<changes, made, working, head, shown, badAct>>
  /\ UNCHANGED <<session, live, finished, count, looking, unseen>>
AskMore(p) ==
  /\ MayEdit(p) /\ changes > 0 /\ ~working /\ count < MaxVersions
  /\ working' = TRUE
  /\ shown' = IF KeepsFinished THEN shown ELSE count + 1
  /\ Acts(p, Editors)
  /\ UNCHANGED <<session, asking, changes, made, head, live, finished, count,
                 looking, unseen>>

Finish ==
  /\ working /\ count < MaxVersions
  /\ count' = count + 1 /\ head' = count + 1 /\ shown' = count + 1
  /\ finished' = finished \cup {count + 1} /\ working' = FALSE
  /\ UNCHANGED <<session, asking, changes, made, live, looking, badAct, unseen>>
Fails ==
  /\ working /\ working' = FALSE
  /\ UNCHANGED <<session, asking, changes, made, head, shown, live, finished,
                 count, looking, badAct, unseen>>

Publish(p) ==
  /\ grant[p] = "open" /\ Role(p) = "owner"
  /\ changes > 0 /\ ~working /\ head > 0
  /\ looking[p] > 0 /\ looking[p] # live   \* there is a Publish button
  /\ PublishNames => looking[p] = head
  /\ live' = head /\ changes' = 0 /\ head' = 0 /\ shown' = 0
  /\ unseen' = (unseen \/ looking[p] # head)
  /\ Acts(p, {"owner"})
  /\ UNCHANGED <<session, asking, made, working, finished, count, looking>>
Discard(p) ==
  /\ MayEdit(p) /\ changes > 0
  /\ changes' = 0 /\ working' = FALSE /\ head' = 0 /\ shown' = 0
  /\ Acts(p, Editors)
  /\ UNCHANGED <<session, asking, made, live, finished, count, looking, unseen>>

Next ==
  \/ \E p \in People :
       SignIn(p) \/ Exchange(p) \/ End(p) \/ LoseRole(p) \/ Look(p)
       \/ FirstAskReads(p) \/ FirstAskSaves(p) \/ AskMore(p) \/ Publish(p)
       \/ Discard(p)
  \/ Finish \/ Fails
Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
TypeOK ==
  /\ head \in 0..MaxVersions /\ shown \in 0..(MaxVersions + 1)
  /\ live \in 0..MaxVersions /\ made <= MaxChanges
(* The link never opens a version that isn't finished. *)
LinkOpensFinished == OnLink \in finished
(* Nobody edits or publishes with a role they no longer have. *)
OnlyWithTheRole == ~badAct
(* What goes live is what the owner was looking at. *)
OwnerSawIt == ~unseen
(* One link, one open change. *)
OneChangePerLink == changes <= 1
(* A code in someone's history opens nothing a second time. *)
CodeIsSpent == \A p \in People : tokens[p] <= 1

(* Witness, violated to show the model gets this far: a second change from *)
(* the same link goes live after the first.                                *)
NoSecondPublish == ~(made = 2 /\ live = 2 /\ changes = 0)
=============================================================================
