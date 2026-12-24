----------------------------- MODULE Recruiting -----------------------------
(***************************************************************************)
(* Who may see whom in recruiting: a junior writes a page, a guardian puts *)
(* it up, either takes it down, a college asks to be confirmed, marks the  *)
(* player, opens the page and looks up the contact, and the day comes when *)
(* the rules let that college write to the player.                         *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/recruiting/ player-service.ts  *)
(* (saveSharing, setStatus), college-service.ts (startCollege,             *)
(* reviewAccount, saveAccount), search-service.ts (favorite, player,       *)
(* contact), shared.ts (visibleToColleges, interestIn), club-service.ts    *)
(* (clubBoard) and public-service.ts (publicPlayers).                      *)
(*                                                                         *)
(* Each step is one transaction. What anybody sees is worked out when they *)
(* look, never stored; a college's open page is the exception, so looking  *)
(* up the contact is two steps (OpenPage, LookUp). A new rulebook may move *)
(* the first day later as well as sooner (Rules).                          *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  GuardianSays,    \* only a verified guardian puts it up or changes sharing
  PersonConfirms,  \* a person confirms the college, not its email address
  NameGate,        \* a college is named only once it may message the class
  ContactGate,     \* the family's address likewise
  CheckAtLookUp,   \* the contact is checked again when asked for
  PauseUnlists     \* taking the page down also takes it off the open listing

VARIABLES
  status,     \* the page: "draft", "live" or "paused"
  listed,     \* the open listing's switch
  contact,    \* "club" or "family"
  withClub,   \* the family shares the list and the interest with the club
  account,    \* the college: "none", "pending", "verified" or "declined"
  confirmedBy,\* ghost: who confirmed it
  accountShares,
  mark,       \* "none", "private" or "shared"
  mayMessage, \* do the rules let this college message the class today
  screen,     \* the college has the player's page open
  given,      \* ghost: what the last look-up returned, and whether it could
  yes,        \* ghost: a guardian said yes to colleges, and it still stands
  everYes,    \* the code's allowedAt
  listedYes   \* ghost: a guardian asked for the listing since it last went down

vars == <<status, listed, contact, withClub, account, confirmedBy,
          accountShares, mark, mayMessage, screen, given, yes, everYes,
          listedYes>>
page == <<status, listed, contact, withClub, yes, everYes, listedYes>>
school == <<account, confirmedBy, accountShares, mark>>

CollegeSees == account = "verified" /\ status = "live"
Counted == account = "verified" /\ accountShares /\ mark = "shared"
Named == Counted /\ (NameGate => mayMessage)
ClubSees == withClub /\ everYes
Listed == status = "live" /\ listed
Route == IF contact = "family" /\ (ContactGate => mayMessage)
         THEN "family" ELSE "club"

TypeOK ==
  /\ status \in {"draft", "live", "paused"}
  /\ contact \in {"club", "family"}
  /\ account \in {"none", "pending", "verified", "declined"}
  /\ confirmedBy \in {"nobody", "email", "person"}
  /\ mark \in {"none", "private", "shared"}
  /\ given \in {"nothing", "club", "family", "wrong"}
  /\ {listed, withClub, accountShares, mayMessage, screen, yes, everYes,
      listedYes} \subseteq BOOLEAN

Init ==
  /\ status = "draft" /\ listed = FALSE /\ contact = "club"
  /\ withClub = TRUE /\ yes = FALSE /\ everYes = FALSE /\ listedYes = FALSE
  /\ account = "none" /\ confirmedBy = "nobody"
  /\ accountShares = TRUE /\ mark = "none"
  /\ mayMessage = FALSE /\ screen = FALSE /\ given = "nothing"

May(who) == GuardianSays => who = "guardian"

PutUp(who) ==
  /\ May(who) /\ status # "live"
  /\ status' = "live" /\ yes' = (who = "guardian") /\ everYes' = TRUE
  /\ listedYes' = listedYes
  /\ UNCHANGED <<listed, contact, withClub, school, mayMessage, screen, given>>

\* Anyone the page is about, the junior included.
TakeDown ==
  /\ status = "live"
  /\ status' = "paused" /\ yes' = FALSE /\ listedYes' = FALSE
  /\ listed' = (listed /\ ~PauseUnlists)
  /\ UNCHANGED <<contact, withClub, everYes, school, mayMessage, screen,
                 given>>

Share(who) ==
  /\ May(who)
  /\ \E l \in BOOLEAN, w \in BOOLEAN, c \in {"club", "family"} :
       /\ listed' = l /\ withClub' = w /\ contact' = c
       /\ listedYes' = (l /\ who = "guardian")
  /\ UNCHANGED <<status, yes, everYes, school, mayMessage, screen, given>>

\* Starting again, for another school too, asks for a new confirmation.
Start ==
  /\ account # "verified"
  /\ account' = (IF PersonConfirms THEN "pending" ELSE "verified")
  /\ confirmedBy' = (IF PersonConfirms THEN "nobody" ELSE "email")
  /\ UNCHANGED <<accountShares, mark, page, mayMessage, screen, given>>

Review ==
  /\ account # "none"
  /\ \/ account' = "verified" /\ confirmedBy' = "person"
     \/ account' = "declined" /\ confirmedBy' = "nobody"
  /\ UNCHANGED <<accountShares, mark, page, mayMessage, screen, given>>

ShareInterest ==
  /\ account # "none" /\ accountShares' = ~accountShares
  /\ UNCHANGED <<account, confirmedBy, mark, page, mayMessage, screen, given>>

Mark ==
  /\ CollegeSees /\ mark' \in {"private", "shared"}
  /\ UNCHANGED <<account, confirmedBy, accountShares, page, mayMessage,
                 screen, given>>

Unmark ==
  /\ account = "verified" /\ mark' = "none"
  /\ UNCHANGED <<account, confirmedBy, accountShares, page, mayMessage,
                 screen, given>>

OpenPage ==
  /\ CollegeSees /\ screen' = TRUE
  /\ UNCHANGED <<page, school, mayMessage, given>>

LookUp ==
  /\ screen /\ (CheckAtLookUp => CollegeSees)
  /\ given' = (IF CollegeSees /\ (Route = "family" => mayMessage)
               THEN Route ELSE "wrong")
  /\ UNCHANGED <<page, school, mayMessage, screen>>

Rules ==
  /\ mayMessage' = ~mayMessage
  /\ UNCHANGED <<page, school, screen, given>>

Next ==
  \/ \E who \in {"junior", "guardian"} : PutUp(who) \/ Share(who)
  \/ TakeDown \/ Start \/ Review \/ ShareInterest \/ Mark \/ Unmark
  \/ OpenPage \/ LookUp \/ Rules

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------

SeenOnlyWithAYes == CollegeSees => yes /\ confirmedBy = "person"
NamedOnlyInTime == Named => mayMessage
ListedOnlyWhenAsked == Listed => listedYes
ContactOnlyWhenAllowed == given # "wrong"
ClubWaitsForAYes == ClubSees => everYes

\* Reachable, so the rules above are not true because nothing ever happens.
WitnessNamed == ~(Named /\ CollegeSees /\ Listed)
WitnessFamilyAddress == given # "family"
WitnessCountedNotNamed == ~(Counted /\ ~Named /\ CollegeSees)
=============================================================================
