------------------------- MODULE ClubProfileConsent -------------------------
(***************************************************************************)
(* What a club's website may show of a junior: staff edit the club profile *)
(* and ask, the family reads the ask and answers later, a field stops and  *)
(* starts being public, the player leaves and comes back.                  *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/club-profiles/                 *)
(* staff-service.ts (saveProfile, askToShare, setLeft), player-service.ts  *)
(* (answerSharing, stopSharing, publicProfiles) and fields-service.ts      *)
(* (saveField, retireField, takeOffWebsites).                              *)
(*                                                                         *)
(* The page has a version (every edit is a new one) and one field whose    *)
(* audience can change. Each step is one transaction on the locked row; an *)
(* ask is read (Open) and answered (Say) in two.                           *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  MaxVersion,
  CheckShownAsk,  \* an answer is refused when the ask on the screen is not the current one
  StripField,     \* a field made private is dropped from the ask and the copy
  ClearOnLeave,   \* leaving takes the page off the website
  GuardianSays    \* only a verified guardian says yes for a junior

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
  agreed,     \* ghost: the version the family read and said yes to
  agreedField,\* ghost: ... with the field, since it last became public
  saidBy      \* ghost: who said yes

vars == <<now, open, asked, askNumber, askedField, screen, shared,
          sharedField, left, agreed, agreedField, saidBy>>

None == [ask |-> 0, version |-> 0, field |-> FALSE]

TypeOK ==
  /\ now \in 1..MaxVersion
  /\ asked \in 0..MaxVersion
  /\ shared \in 0..MaxVersion
  /\ askNumber \in 0..(MaxVersion + 1)
  /\ {open, askedField, sharedField, left, agreedField} \subseteq BOOLEAN
  /\ saidBy \in {"nobody", "junior", "guardian"}

Init ==
  /\ now = 1 /\ open \in BOOLEAN
  /\ asked = 0 /\ askNumber = 0 /\ askedField = FALSE
  /\ screen = None
  /\ shared = 0 /\ sharedField = FALSE /\ left = FALSE
  /\ agreed = 0 /\ agreedField = FALSE /\ saidBy = "nobody"

Edit ==
  /\ ~left /\ now < MaxVersion
  /\ now' = now + 1
  /\ UNCHANGED <<open, asked, askNumber, askedField, screen, shared,
                 sharedField, left, agreed, agreedField, saidBy>>

Ask ==
  /\ ~left /\ askNumber <= MaxVersion
  /\ asked' = now /\ askedField' = open /\ askNumber' = askNumber + 1
  /\ UNCHANGED <<now, open, screen, shared, sharedField, left, agreed,
                 agreedField, saidBy>>

Open ==
  /\ asked # 0
  /\ screen' = [ask |-> askNumber, version |-> asked, field |-> askedField]
  /\ UNCHANGED <<now, open, asked, askNumber, askedField, shared,
                 sharedField, left, agreed, agreedField, saidBy>>

Yes(who) ==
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
  /\ screen.ask # 0 /\ asked # 0
  /\ CheckShownAsk => screen.ask = askNumber
  /\ asked' = 0 /\ askedField' = FALSE /\ screen' = None
  /\ UNCHANGED <<now, open, askNumber, shared, sharedField, left, agreed,
                 agreedField, saidBy>>

\* Anyone who can open the page, the junior included.
Stop ==
  /\ asked' = 0 /\ askedField' = FALSE
  /\ shared' = 0 /\ sharedField' = FALSE
  /\ agreed' = 0 /\ agreedField' = FALSE /\ saidBy' = "nobody"
  /\ UNCHANGED <<now, open, askNumber, screen, left>>

MakePrivate ==
  /\ open /\ open' = FALSE
  /\ askedField' = (askedField /\ ~StripField)
  /\ sharedField' = (sharedField /\ ~StripField)
  /\ agreedField' = FALSE
  /\ UNCHANGED <<now, asked, askNumber, screen, shared, left, agreed, saidBy>>

MakePublic ==
  /\ ~open /\ open' = TRUE
  /\ UNCHANGED <<now, asked, askNumber, askedField, screen, shared,
                 sharedField, left, agreed, agreedField, saidBy>>

Leave ==
  /\ ~left /\ left' = TRUE
  /\ asked' = 0 /\ askedField' = FALSE
  /\ shared' = (IF ClearOnLeave THEN 0 ELSE shared)
  /\ sharedField' = (sharedField /\ ~ClearOnLeave)
  /\ agreed' = 0 /\ agreedField' = FALSE /\ saidBy' = "nobody"
  /\ UNCHANGED <<now, open, askNumber, screen>>

Return ==
  /\ left /\ left' = FALSE
  /\ UNCHANGED <<now, open, asked, askNumber, askedField, screen, shared,
                 sharedField, agreed, agreedField, saidBy>>

Next ==
  \/ Edit \/ Ask \/ Open \/ No \/ Stop \/ MakePrivate \/ MakePublic
  \/ Leave \/ Return
  \/ \E who \in {"junior", "guardian"} : Yes(who)

Spec == Init /\ [][Next]_vars

\* The website only ever shows the version the family read and allowed.
OnlyWhatTheyRead == shared # 0 => (shared = agreed /\ ~left)

\* A field is there only if it is public now, and was agreed to since.
FieldOnlyWhenAgreed == sharedField => (open /\ agreedField)

\* A junior never puts themself on a website.
GuardianDecides == shared # 0 => saidBy = "guardian"

\* Witness: the old copy stays up while a newer version waits.
WitnessOldStaysUp == ~(shared # 0 /\ asked > shared)
=============================================================================
