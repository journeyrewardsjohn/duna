/** Who a player page is about, and how a route carries it. Pure. */
export type DaySubject =
  | { readonly kind: "player"; readonly playerKey: string }
  | { readonly kind: "team"; readonly teamId: string };

/** "player:<key>" or "team:<id>", as a route carries it. */
export function parseSubject(value: string | undefined): DaySubject | null {
  if (!value) return null;
  const [kind, ...rest] = value.split(":");
  const id = rest.join(":");
  if (!id) return null;
  if (kind === "player") return { kind: "player", playerKey: id };
  if (kind === "team") return { kind: "team", teamId: id };
  return null;
}

export function subjectKey(subject: DaySubject): string {
  return subject.kind === "player"
    ? `player:${subject.playerKey}`
    : `team:${subject.teamId}`;
}
