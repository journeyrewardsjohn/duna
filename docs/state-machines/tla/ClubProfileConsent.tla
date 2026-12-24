------------------------- MODULE ClubProfileConsent -------------------------
(***************************************************************************)
(* What a club's website may show of a junior: staff edit the club profile *)
(* and ask, the family reads the ask and answers later, a field stops and  *)
(* starts being public, the player changes teams, leaves and comes back.    *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/club-profiles/                 *)
(* staff-service.ts (saveProfile, askToShare, setLeft), player-service.ts  *)
(* (answerSharing, stopSharing, publicProfiles) and fields-service.ts      *)
(* (saveField, retireField, takeOffWebsites).                              *)
(*                                                                         *)
(* The page has a version (every edit is a new one) and one field whose    *)
(* audience can change. Each step is one transaction on the locked row; an *)
(* ask is read (Open) and answered (Say) in two. The player's team is not  *)
(* part of the page: it changes on its own (Move), an ask copies it, and   *)
(* the website checks the copy against the team they are on.               *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  MaxVersion,
  CheckShownAsk,  \* an answer is refused when the ask on the screen is not the current one
  StripField,     \* a field made private is dropped from the ask and the copy
  ClearOnLeave,   \* leaving takes the page off the website
  GuardianSays,   \* only a verified guardian says yes for a junior
  TeamShown       \* "agreed and current" (the code), "agreed" or "current"

VARIABLES
  now,        \* the page as staff see it
  open,       \* is the field one a website may show
  asked,      \* the version waiting for a yes, 0 when none
  askNumber,  \* which ask this is (askedAt)
  askedField, \* does the waiting ask carry the field
  screen,     \* the ask on the family's open page, 0 when none
  shared,     \* the version on the website, 0 when none
  sharedField,
  left,
  team,       \* the team they are on, 0 when none
  askedTeam,  \* the team in the waiting ask
  sharedTeam, \* the team in the copy
  agreedTeam, \* ghost: the team the family read and said yes to
  agreed,     \* ghost: the version the family read and said yes to
  agreedField,\* ghost: ... with the field, since it last became public
  saidBy      \* ghost: who said yes

teams == <<team, askedTeam, sharedTeam, agreedTeam>>
vars == <<now, open, asked, askNumber, askedField, screen, shared,
          sharedField, left, agreed, agreedField, saidBy, teams>>

None == [ask |-> 0, version |-> 0, field |-> FALSE, team |-> 0]

TypeOK ==
  /\ now \in 1..MaxVersion
  /\ asked \in 0..MaxVersion
  /\ shared \in 0..MaxVersion
  /\ askNumber \in 0..(MaxVersion + 1)
  /\ {open, askedField, sharedField, left, agreedField} \subseteq BOOLEAN
  /\ {team, askedTeam, sharedTeam, agreedTeam} \subseteq 0..2
  /\ saidBy \in {"nobody", "junior", "guardian"}

Init ==
  /\ now = 1 /\ open \in BOOLEAN
  /\ asked = 0 /\ askNumber = 0 /\ askedField = FALSE
  /\ screen = None
  /\ shared = 0 /\ sharedField = FALSE /\ left = FALSE
  /\ agreed = 0 /\ agreedField = FALSE /\ saidBy = "nobody"
  /\ team = 0 /\ askedTeam = 0 /\ sharedTeam = 0 /\ agreedTeam = 0

Edit ==
  /\ UNCHANGED teams
  /\ ~left /\ now < MaxVersion
  /\ now' = now + 1
  /\ UNCHANGED <<open, asked, askNumber, askedField, screen, shared,
                 sharedField, left, agreed, agreedField, saidBy>>

Ask ==
  /\ askedTeam' = team /\ UNCHANGED <<team, sharedTeam, agreedTeam>>
  /\ ~left /\ askNumber <= MaxVersion
  /\ asked' = now /\ askedField' = open /\ askNumber' = askNumber + 1
  /\ UNCHANGED <<now, open, screen, shared, sharedField, left, agreed,
                 agreedField, saidBy>>

Open ==
  /\ UNCHANGED teams
  /\ asked # 0
  /\ screen' = [ask |-> askNumber, version |-> asked, field |-> askedField,
                team |-> askedTeam]
  /\ UNCHANGED <<now, open, asked, askNumber, askedField, shared,
                 sharedField, left, agreed, agreedField, saidBy>>

Yes(who) ==
  /\ sharedTeam' = askedTeam /\ agreedTeam' = screen.team
  /\ askedTeam' = 0 /\ UNCHANGED team
  /\ screen.ask # 0 /\ asked # 0
  /\ CheckShownAsk => screen.ask = askNumber
  /\ GuardianSays => who = "guardian"
  /\ shared' = asked /\ sharedField' = askedField
  /\ asked' = 0 /\ askedField' = FALSE
  /\ screen' = None
  /\ agreed' = screen.version
  /\ agreedField' = (screen.field /\ askedField)
  /\ saidBy' = who
  /\ UNCHANGED <<now, open, askNumber, left>>

No ==
  /\ askedTeam' = 0 /\ UNCHANGED <<team, sharedTeam, agreedTeam>>
  /\ screen.ask # 0 /\ asked # 0
  /\ CheckShownAsk => screen.ask = askNumber
  /\ asked' = 0 /\ askedField' = FALSE /\ screen' = None
  /\ UNCHANGED <<now, open, askNumber, shared, sharedField, left, agreed,
                 agreedField, saidBy>>

\* Anyone who can open the page, the junior included.
Stop ==
  /\ askedTeam' = 0 /\ sharedTeam' = 0 /\ agreedTeam' = 0
  /\ UNCHANGED team
  /\ asked' = 0 /\ askedField' = FALSE
  /\ shared' = 0 /\ sharedField' = FALSE
  /\ agreed' = 0 /\ agreedField' = FALSE /\ saidBy' = "nobody"
  /\ UNCHANGED <<now, open, askNumber, screen, left>>

MakePrivate ==
  /\ UNCHANGED teams
  /\ open /\ open' = FALSE
  /\ askedField' = (askedField /\ ~StripField)
  /\ sharedField' = (sharedField /\ ~StripField)
  /\ agreedField' = FALSE
  /\ UNCHANGED <<now, asked, askNumber, screen, shared, left, agreed, saidBy>>

MakePublic ==
  /\ UNCHANGED teams
  /\ ~open /\ open' = TRUE
  /\ UNCHANGED <<now, asked, askNumber, askedField, screen, shared,
                 sharedField, left, agreed, agreedField, saidBy>>

Leave ==
  /\ askedTeam' = 0 /\ sharedTeam' = 0 /\ agreedTeam' = 0
  /\ UNCHANGED team
  /\ ~left /\ left' = TRUE
  /\ asked' = 0 /\ askedField' = FALSE
  /\ shared' = (IF ClearOnLeave THEN 0 ELSE shared)
  /\ sharedField' = (sharedField /\ ~ClearOnLeave)
  /\ agreed' = 0 /\ agreedField' = FALSE /\ saidBy' = "nobody"
  /\ UNCHANGED <<now, open, askNumber, screen>>

Return ==
  /\ UNCHANGED teams
  /\ left /\ left' = FALSE
  /\ UNCHANGED <<now, open, asked, askNumber, askedField, screen, shared,
                 sharedField, agreed, agreedField, saidBy>>

\* The club moves them to another team, or takes them off theirs.
Move ==
  /\ ~left /\ team' \in (0..2) \ {team}
  /\ UNCHANGED <<now, open, asked, askNumber, askedField, screen, shared,
                 sharedField, left, agreed, agreedField, saidBy, askedTeam,
                 sharedTeam, agreedTeam>>

Next ==
  \/ Move
  \/ Edit \/ Ask \/ Open \/ No \/ Stop \/ MakePrivate \/ MakePublic
  \/ Leave \/ Return
  \/ \E who \in {"junior", "guardian"} : Yes(who)

Spec == Init /\ [][Next]_vars

\* The website only ever shows the version the family read and allowed.
OnlyWhatTheyRead == shared # 0 => (shared = agreed /\ ~left)

\* A field is there only if it is public now, and was agreed to since.
FieldOnlyWhenAgreed == sharedField => (open /\ agreedField)

\* The team the website names, 0 when none.
SiteTeam ==
  IF shared = 0 THEN 0
  ELSE CASE TeamShown = "agreed"  -> sharedTeam
         [] TeamShown = "current" -> team
         [] OTHER -> IF sharedTeam = team THEN sharedTeam ELSE 0

\* A team is there only if the family said yes to it and they are on it.
TeamAgreedAndCurrent ==
  SiteTeam # 0 => (SiteTeam = agreedTeam /\ SiteTeam = team)

\* A junior never puts themself on a website.
GuardianDecides == shared # 0 => saidBy = "guardian"

\* Witness: the old copy stays up while a newer version waits.
WitnessTeamShown == SiteTeam = 0
WitnessOldStaysUp == ~(shared # 0 /\ asked > shared)
=============================================================================
