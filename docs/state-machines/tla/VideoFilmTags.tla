---------------------------- MODULE VideoFilmTags ----------------------------
(***************************************************************************)
(* Film of a match that is not on Duna: the uploader (a parent, a scout, a *)
(* player) tags Duna players and guests on two sides; the video starts     *)
(* private; tagged players say whether it may appear on their profile;     *)
(* the uploader asks for "public"; who reads it sees it only while the     *)
(* uploader still has standing.                                            *)
(*                                                                         *)
(* Code modelled: packages/api/src/video-service.ts beginVideoUpload and   *)
(* updateVideoPrivacy; packages/api/src/video-film-tags.ts writeFilmTags;  *)
(* packages/api/src/video-link-gate.ts tagRelations,                       *)
(* uploaderMayPublishLinkedVideo and videoLinksBarredFromPublic.           *)
(*                                                                         *)
(* The owner's rule (17 December 2026): tagged film may be public when the *)
(* uploader is a tagged player, a verified guardian of one, has Premium,   *)
(* or once an adult tagged player says yes. A junior's yes is not consent, *)
(* and juniors are never messaged. Tags are fixed once written.            *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Adults,          \* adult Duna players who may be tagged
  Juniors,         \* junior Duna players who may be tagged
  Others,          \* uploaders who are not players: parents, scouts
  GuardianOf,      \* [Juniors -> Others]: the verified guardian
  FixGuestsOnly    \* film naming only guests counts as unconsented tagged film,
                   \* not as an ordinary unlinked video

ModelGuardianOf == [j1 |-> "parent"]

Players == Adults \cup Juniors
People == Players \cup Others
NoOne == "noone"

VARIABLES
  owner,      \* the uploader, or NoOne before the upload
  tagged,     \* the Duna players tagged
  guests,     \* guests were named
  status,     \* [Players -> none | pending | included | hidden]
  messaged,   \* who was sent "tagged you in a video"
  visibility, \* the stored recording visibility: private | public
  premium     \* the uploader holds Premium now (it can start or lapse)

vars == <<owner, tagged, guests, status, messaged, visibility, premium>>

TypeOK ==
  /\ owner \in People \cup {NoOne}
  /\ tagged \subseteq Players
  /\ guests \in BOOLEAN
  /\ status \in [Players -> {"none", "pending", "included", "hidden"}]
  /\ messaged \subseteq People
  /\ visibility \in {"private", "public"}
  /\ premium \in BOOLEAN

Uploaded == owner /= NoOne
OwnerAdult == owner \in Adults \cup Others
Wards == {j \in Juniors : GuardianOf[j] = owner}

(* tagRelations, as the code computes it. *)
Relation ==
  IF tagged = {} THEN (IF FixGuestsOnly THEN "unrelated" ELSE "unlinked")
  ELSE IF owner \in tagged THEN "participant"
  ELSE IF Wards \cap tagged /= {} THEN "guardian"
  ELSE IF \E p \in tagged \cap Adults : status[p] = "included" THEN "consented"
  ELSE "unrelated"

(* linkedVideoMayBePublic: unrelated needs Premium. *)
GateAllows == Relation /= "unrelated" \/ premium

(* What a viewer sees: stored public and not barred at read time. *)
Shown == Uploaded /\ visibility = "public" /\ GateAllows

(* The owner's rule, written independently of the code's relations. *)
HasStanding ==
  \/ owner \in tagged
  \/ Wards \cap tagged /= {}
  \/ premium
  \/ \E p \in tagged \cap Adults : status[p] = "included"

Init ==
  /\ owner = NoOne
  /\ tagged = {}
  /\ guests = FALSE
  /\ status = [p \in Players |-> "none"]
  /\ messaged = {}
  /\ visibility = "private"
  /\ premium \in BOOLEAN

(* beginVideoUpload with tags; writeFilmTags. *)
Upload(o, t, g, wants) ==
  /\ ~Uploaded
  /\ t /= {} \/ g
  /\ owner' = o
  /\ tagged' = t
  /\ guests' = g
  /\ status' = [p \in Players |->
                  IF p \notin t THEN "none"
                  ELSE IF p = o THEN "included" ELSE "pending"]
  /\ messaged' = (t \cap Adults) \ {o}
  /\ LET allowed ==
           /\ o \in Adults \cup Others
           /\ LET rel ==
                    IF t = {} THEN (IF FixGuestsOnly THEN "unrelated" ELSE "unlinked")
                    ELSE IF o \in t THEN "participant"
                    ELSE IF {j \in Juniors : GuardianOf[j] = o} \cap t /= {} THEN "guardian"
                    ELSE "unrelated"
              IN rel /= "unrelated" \/ premium
     IN visibility' = IF wants = "public" /\ allowed THEN "public" ELSE "private"
  /\ UNCHANGED premium

(* A tagged player answers the profile invitation (included or hidden). *)
Decide(p, s) ==
  /\ Uploaded
  /\ p \in tagged
  /\ p /= owner
  /\ status' = [status EXCEPT ![p] = s]
  /\ UNCHANGED <<owner, tagged, guests, messaged, visibility, premium>>

(* updateVideoPrivacy. *)
SetPublic ==
  /\ Uploaded
  /\ OwnerAdult /\ GateAllows
  /\ visibility' = "public"
  /\ UNCHANGED <<owner, tagged, guests, status, messaged, premium>>

SetPrivate ==
  /\ Uploaded
  /\ visibility' = "private"
  /\ UNCHANGED <<owner, tagged, guests, status, messaged, premium>>

PremiumChanges ==
  /\ premium' = ~premium
  /\ UNCHANGED <<owner, tagged, guests, status, messaged, visibility>>

Next ==
  \/ \E o \in People, t \in SUBSET Players, g \in BOOLEAN,
        w \in {"private", "public"} : Upload(o, t, g, w)
  \/ \E p \in Players, s \in {"included", "hidden"} : Decide(p, s)
  \/ SetPublic
  \/ SetPrivate
  \/ PremiumChanges

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Safety. *)

(* Nobody sees tagged film unless the uploader has standing under the rule. *)
ShownOnlyWithStanding == Shown => HasStanding

(* A junior is never messaged; the uploader is never messaged about their own film. *)
JuniorsNeverMessaged == messaged \cap Juniors = {}
OwnerNotMessaged == owner \notin messaged

(* Every adult tagged by someone else is asked. *)
AdultsAsked == Uploaded => (tagged \cap Adults) \ {owner} \subseteq messaged

(* Film with no match names someone. *)
NamesSomeone == Uploaded => (tagged /= {} \/ guests)

(* A junior uploader cannot make it public. *)
JuniorOwnerPrivate == owner \in Juniors => visibility = "private"

(* Witnesses (expected to be violated: the paths are reachable). *)
NeverShownByScoutAfterYes ==
  ~(Shown /\ owner \in Others /\ ~premium /\ Wards \cap tagged = {})
NeverShown == ~Shown
=============================================================================
