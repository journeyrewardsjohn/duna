/**
 * The rated history the preview build shows on "Performance in depth":
 * the demo matches with a rating snapshot each. Never used with a signed-in
 * player.
 */
import { demoMatches, demoPeople } from "@duna/core/demo";
import type { RatedMatch } from "./performance-model";

const snapshots = [
  {
    beforeDisplay: 4.54,
    afterDisplay: 4.62,
    expectedWinProbability: 0.43,
    actualResult: 1,
    pointShare: 0.519,
    verificationWeightBps: 10_000,
  },
  {
    beforeDisplay: 4.58,
    afterDisplay: 4.54,
    expectedWinProbability: 0.61,
    actualResult: 0,
    pointShare: 0.455,
    verificationWeightBps: 9_600,
  },
  {
    beforeDisplay: 4.53,
    afterDisplay: 4.58,
    expectedWinProbability: 0.55,
    actualResult: 1,
    pointShare: 0.592,
    verificationWeightBps: 9_200,
  },
] as const;

export const previewPerformanceHistory = demoMatches.map((match, index) => {
  const snapshot = snapshots[index] ?? snapshots[snapshots.length - 1]!;
  return {
    id: `demo-rating-${match.id}`,
    matchId: match.id,
    beforeDisplay: snapshot.beforeDisplay,
    afterDisplay: snapshot.afterDisplay,
    delta: match.ratingDelta,
    expectedWinProbability: snapshot.expectedWinProbability,
    actualResult: snapshot.actualResult,
    pointShare: snapshot.pointShare,
    verificationWeightBps: snapshot.verificationWeightBps,
    occurredAt: match.playedAt,
    matchTitle: `${match.venueName} match`,
    sourceUrl: undefined,
    sets: match.score.map(([a, b]) => ({ a, b })),
    participants: [
      ...match.teamA.map((person) => ({
        externalPersonId: `demo:${person.id}`,
        personId: person.id,
        name: person.displayName,
        side: "A" as const,
      })),
      ...match.teamB.map((person) => ({
        externalPersonId: `demo:${person.id}`,
        personId: person.id,
        name: person.displayName,
        side: "B" as const,
      })),
    ],
    resultStory: {
      summary:
        snapshot.actualResult >= 0.5
          ? "Held the line when it tightened and carried the result home."
          : "Kept the margins close. Reset, next serve ahead.",
      source: "computed" as const,
    },
  };
}) satisfies readonly RatedMatch[];

const previewRatings = new Map(
  demoPeople.map((person) => [person.id, person.rating.display] as const),
);

/** A demo person's Duna Rating, for a card that has no profile for them. */
export function previewRatingOf(personId: string): number | undefined {
  return previewRatings.get(personId);
}
