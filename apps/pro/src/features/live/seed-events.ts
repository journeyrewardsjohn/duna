import type { ScoreEvent } from "@duna/league-engine";

/** Preview builds: a log that folds to the given sets (the last in play). */
export function seedEvents(
  sets: readonly (readonly [number, number])[],
): ScoreEvent[] {
  const events: ScoreEvent[] = [
    {
      id: "pv-start",
      type: "match-started",
      initialServer: "A",
      occurredAt: new Date(0).toISOString(),
    },
  ];
  let count = 0;
  const rally = (winner: "A" | "B") => {
    count += 1;
    events.push({
      id: `pv-rally-${count}`,
      type: "rally-won",
      winner,
      occurredAt: new Date(count * 1000).toISOString(),
    });
  };
  for (const [a, b] of sets) {
    // The loser's points first, so the set ends on the winner's last point.
    const [first, firstCount, second, secondCount] =
      a >= b ? (["B", b, "A", a] as const) : (["A", a, "B", b] as const);
    for (let index = 0; index < firstCount; index += 1) rally(first);
    for (let index = 0; index < secondCount; index += 1) rally(second);
  }
  return events;
}
