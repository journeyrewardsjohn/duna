/**
 * Club player profiles: the words and the checks the API, Duna HQ and the
 * website share. The Duna profile goes with the player; a club profile is
 * the club's own page about them and stays with the club. Rules:
 * docs/product/club-profiles.md.
 */
export type ClubFieldKind =
  "short-text" | "long-text" | "number" | "choice" | "link";
export type ClubFieldFiller = "player" | "staff";
export type ClubFieldAudience = "staff" | "family" | "public";

export const CLUB_FIELD_KINDS: readonly {
  readonly value: ClubFieldKind;
  readonly label: string;
}[] = [
  { value: "short-text", label: "Short answer" },
  { value: "long-text", label: "Longer answer" },
  { value: "number", label: "Number" },
  { value: "choice", label: "Pick one" },
  { value: "link", label: "Link or film" },
];

export const CLUB_FIELD_FILLERS: readonly {
  readonly value: ClubFieldFiller;
  readonly label: string;
}[] = [
  { value: "player", label: "The player or family" },
  { value: "staff", label: "Coaches and staff" },
];

export const CLUB_FIELD_AUDIENCES: readonly {
  readonly value: ClubFieldAudience;
  readonly label: string;
  readonly detail: string;
}[] = [
  {
    value: "staff",
    label: "Staff only",
    detail: "The player and their family never see it.",
  },
  {
    value: "family",
    label: "Staff and family",
    detail: "Never on the website.",
  },
  {
    value: "public",
    label: "Website",
    detail: "Shown once the family says yes.",
  },
];

/** "5 ft 11 in" from a stored height; undefined when there is none. */
export function heightWords(
  millimeters: number | null | undefined,
): string | undefined {
  if (!millimeters) return undefined;
  const inches = Math.round(millimeters / 25.4);
  return `${Math.floor(inches / 12)} ft ${inches % 12} in`;
}

export const CLUB_TEXT_LIMITS = {
  "short-text": 80,
  "long-text": 1000,
} as const;

export interface ClubFieldShape {
  readonly label: string;
  readonly kind: ClubFieldKind;
  readonly options: readonly string[];
}

/**
 * An answer as it is kept, or why it can't be. An empty answer is kept as
 * no answer (`value` undefined).
 */
export function cleanClubFieldValue(
  field: ClubFieldShape,
  raw: string,
): { readonly value?: string } | { readonly problem: string } {
  const text =
    field.kind === "long-text" ? raw.trim() : raw.trim().replace(/\s+/g, " ");
  if (!text) return {};
  switch (field.kind) {
    case "short-text":
    case "long-text": {
      const limit = CLUB_TEXT_LIMITS[field.kind];
      return text.length <= limit
        ? { value: text }
        : { problem: `${field.label}: use ${limit} characters or fewer.` };
    }
    case "number":
      return /^-?\d{1,7}(\.\d{1,2})?$/.test(text)
        ? { value: text }
        : { problem: `${field.label}: enter a number, like 118 or 9.5.` };
    case "choice":
      return field.options.includes(text)
        ? { value: text }
        : { problem: `${field.label}: pick one of the choices.` };
    case "link":
      return isSecureLink(text)
        ? { value: text }
        : {
            problem: `${field.label}: paste a full link that starts with https://`,
          };
  }
}

export function isSecureLink(value: string): boolean {
  if (value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** A film file plays in place; any other link opens. */
export function isFilmFile(value: string): boolean {
  if (!isSecureLink(value)) return false;
  return /\.(mp4|webm|mov)$/i.test(new URL(value).pathname);
}

/** "declined": said no, or took it down; "changed": shared, and a newer version waits. */
export type ClubSharingState =
  "private" | "asked" | "shared" | "changed" | "declined";

export function clubSharingState(row: {
  readonly asked: boolean;
  readonly shared: boolean;
  readonly declined: boolean;
}): ClubSharingState {
  if (row.asked) return row.shared ? "changed" : "asked";
  if (row.shared) return "shared";
  return row.declined ? "declined" : "private";
}

export function clubSharingWords(state: ClubSharingState): string {
  switch (state) {
    case "private":
      return "Not on the website";
    case "asked":
      return "Waiting for the family’s yes";
    case "shared":
      return "On the website";
    case "changed":
      return "On the website, changes waiting";
    case "declined":
      return "The family said no";
  }
}
