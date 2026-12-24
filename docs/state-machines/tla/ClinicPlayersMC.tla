--------------------------- MODULE ClinicPlayersMC ---------------------------
(* Two parents who share a child, and a third buyer with no family here.   *)
EXTENDS ClinicPlayers
SelfOf == [b \in Buyers |-> b]
ChildrenOf == [b \in Buyers |-> IF b \in {"ana", "ben"} THEN {"mia"} ELSE {}]
=============================================================================
