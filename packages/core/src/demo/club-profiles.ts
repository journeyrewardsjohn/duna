/**
 * Demo fixtures: club player profiles. The demo player has a page at the
 * demo club, waiting for their yes, and one from a club they left. Shaped by
 * `contracts/club-profiles.ts`. Invented throughout; nothing is saved.
 */
import { demoOrganization, demoPlayer } from "../demo";
import { demoId } from "./ids";

const id = (n: number) => demoId("club-profiles", n);
export const clubProfilesDemoIds = {
  pastClub: id(1),
  reach: id(11),
  side: id(12),
  walkOut: id(13),
  pregame: id(14),
  notes: id(15),
  oldField: id(16),
  team: id(17),
} as const;

interface DemoField {
  readonly id: string;
  readonly label: string;
  readonly help?: string;
  readonly kind: "short-text" | "long-text" | "number" | "choice" | "link";
  readonly options: readonly string[];
  readonly unit?: string;
  readonly filledBy: "player" | "staff";
  readonly audience: "staff" | "family" | "public";
  readonly retired: boolean;
  readonly answers: number;
}

export const clubProfilesDemoFields: readonly DemoField[] = [
  {
    id: clubProfilesDemoIds.reach,
    label: "Standing reach",
    help: "Measured flat-footed at the start of the season.",
    kind: "number",
    options: [],
    unit: "in",
    filledBy: "staff",
    audience: "public",
    retired: false,
    answers: 14,
  },
  {
    id: clubProfilesDemoIds.side,
    label: "Side",
    kind: "choice",
    options: ["Left", "Right", "Both"],
    filledBy: "player",
    audience: "public",
    retired: false,
    answers: 11,
  },
  {
    id: clubProfilesDemoIds.walkOut,
    label: "Walk-out song",
    help: "Played when you’re introduced. Keep it clean.",
    kind: "short-text",
    options: [],
    filledBy: "player",
    audience: "public",
    retired: false,
    answers: 9,
  },
  {
    id: clubProfilesDemoIds.pregame,
    label: "What helps before a match",
    kind: "long-text",
    options: [],
    filledBy: "player",
    audience: "family",
    retired: false,
    answers: 6,
  },
  {
    id: clubProfilesDemoIds.notes,
    label: "Coach’s focus this season",
    kind: "long-text",
    options: [],
    filledBy: "staff",
    audience: "staff",
    retired: false,
    answers: 12,
  },
  {
    id: clubProfilesDemoIds.oldField,
    label: "Shirt size",
    kind: "choice",
    options: ["Small", "Medium", "Large"],
    filledBy: "player",
    audience: "family",
    retired: true,
    answers: 8,
  },
];

const values: Readonly<Record<string, string>> = {
  [clubProfilesDemoIds.reach]: "94",
  [clubProfilesDemoIds.side]: "Left",
  [clubProfilesDemoIds.notes]: "Late hands on the block. Film twice a month.",
};
const club = {
  id: demoOrganization.id,
  name: demoOrganization.name,
  slug: demoOrganization.slug,
};
const pastClub = {
  id: clubProfilesDemoIds.pastClub,
  name: "Harbor Volleyball",
  slug: "harbor-volleyball",
};
const ASKED_AT = "2026-11-24T18:00:00.000Z";
const shared = {
  jerseyNumber: 7,
  position: "Defender",
  headline: "Reads the hitter before the set leaves the hands.",
  teams: [{ teamId: clubProfilesDemoIds.team, name: "Swell" }],
  values: [
    {
      fieldId: clubProfilesDemoIds.reach,
      label: "Standing reach",
      value: "94 in",
    },
    { fieldId: clubProfilesDemoIds.side, label: "Side", value: "Left" },
  ],
};

/** One page; `reader` decides what is on it, as the API does. */
export function demoClubProfile(input: {
  readonly reader: "staff" | "family";
  readonly organizationId?: string;
  readonly person?: {
    readonly personId: string;
    readonly displayName: string;
    readonly initials: string;
  };
}) {
  const past = input.organizationId === clubProfilesDemoIds.pastClub;
  return {
    organization: past ? pastClub : club,
    person: {
      personId: demoPlayer.id,
      displayName: demoPlayer.displayName,
      initials: demoPlayer.initials ?? "ML",
      ...input.person,
      isMinor: false,
      height: "5 ft 9 in",
    },
    jerseyNumber: past ? 12 : shared.jerseyNumber,
    position: past ? "Setter" : shared.position,
    ...(past ? {} : { headline: shared.headline }),
    answers: past
      ? []
      : clubProfilesDemoFields
          .filter(
            (field) =>
              !field.retired &&
              (input.reader === "staff" || field.audience !== "staff"),
          )
          .map((field) => ({
            id: field.id,
            label: field.label,
            ...(field.help ? { help: field.help } : {}),
            kind: field.kind,
            options: field.options,
            ...(field.unit ? { unit: field.unit } : {}),
            filledBy: field.filledBy,
            audience: field.audience,
            ...(values[field.id] ? { value: values[field.id] } : {}),
          })),
    sharing: past
      ? { state: "private" as const, newer: false, canAnswer: true }
      : {
          state: "asked" as const,
          asked: shared,
          askedAt: ASKED_AT,
          newer: false,
          canAnswer: input.reader === "family",
        },
    ...(past ? { leftAt: "2025-08-01T18:00:00.000Z" } : {}),
    canEdit: !past,
  };
}

export function demoMyClubProfiles() {
  return [undefined, clubProfilesDemoIds.pastClub].map((organizationId) => {
    const page = demoClubProfile({ reader: "family", organizationId });
    return {
      organizationId: page.organization.id,
      organizationName: page.organization.name,
      personId: page.person.personId,
      displayName: page.person.displayName,
      isSelf: true,
      jerseyNumber: page.jerseyNumber,
      position: page.position,
      sharing: page.sharing.state,
      toFill: page.answers.filter(
        (answer) => answer.filledBy === "player" && !("value" in answer),
      ).length,
      ...("leftAt" in page ? { leftAt: page.leftAt } : {}),
    };
  });
}
