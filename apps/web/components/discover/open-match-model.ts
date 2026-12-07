/**
 * Starting an open match from the court booking flow: the pure parts. The
 * price of a place, the players needed and the club's hold and cancel times
 * are the server's quote (`player.sharedBookings.quoteOpenMatch`); this file
 * only reads the optional Duna Rating range a host typed.
 */
export const OPEN_MATCH_FORMATS = ["2s", "3s", "4s", "6s"] as const;
export type OpenMatchFormat = (typeof OPEN_MATCH_FORMATS)[number];

/** The scale a match's Duna Rating range is set on. */
const RATING_FLOOR = 1;
const RATING_CEILING = 8;

export type OpenMatchRatingRange =
  | {
      readonly ok: true;
      readonly minimum?: number;
      readonly maximum?: number;
    }
  | { readonly ok: false; readonly message: string };

function rating(text: string): number | undefined | "invalid" {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  if (!/^\d(\.\d)?$/.test(trimmed)) return "invalid";
  const value = Number(trimmed);
  return value >= RATING_FLOOR && value <= RATING_CEILING ? value : "invalid";
}

/** Both ends are optional; a typed end must be on the scale, lowest first. */
export function openMatchRatingRange(
  lowest: string,
  highest: string,
): OpenMatchRatingRange {
  const minimum = rating(lowest);
  const maximum = rating(highest);
  if (minimum === "invalid" || maximum === "invalid") {
    return {
      ok: false,
      message: "Use a Duna Rating from 1.0 to 8.0, such as 3.5",
    };
  }
  if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
    return {
      ok: false,
      message: "Put the lowest Duna Rating first",
    };
  }
  return {
    ok: true,
    ...(minimum !== undefined ? { minimum } : {}),
    ...(maximum !== undefined ? { maximum } : {}),
  };
}
