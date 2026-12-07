/**
 * "At what level do you compete?": the Duna Rating onboarding's first
 * question (`people.playing_experience`; `not-set` until answered).
 */
export type CompetitionLevel =
  "professional" | "collegiate" | "local-tournaments" | "pickup";

export const COMPETITION_LEVELS: readonly {
  readonly value: CompetitionLevel;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    value: "professional",
    label: "Professional",
    description: "A pro tour or league, indoor or beach.",
  },
  {
    value: "collegiate",
    label: "Collegiate",
    description: "College volleyball: NCAA, NAIA, junior college or club.",
  },
  {
    value: "local-tournaments",
    label: "Local tournaments",
    description: "Ranked or open tournaments near home.",
  },
  {
    value: "pickup",
    label: "Pickup only",
    description: "Open play and games with friends.",
  },
];

export function competitionLevelLabel(
  value: string | null | undefined,
): string | undefined {
  return COMPETITION_LEVELS.find((level) => level.value === value)?.label;
}
