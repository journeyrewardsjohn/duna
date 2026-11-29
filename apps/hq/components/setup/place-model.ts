import { isStructuredAddressComplete, type AddressValue } from "@/lib/address";
import type { CreatePlaceInput } from "./place-actions";

/** A place's pure rules (H-LAST): what stops it saving and the API input. */

/** The place as the form edits it. */
export interface PlaceDraft {
  readonly locationKind: "public-location" | "private-venue";
  readonly environment: "indoor" | "outdoor";
  readonly name: string;
  readonly capacity: number;
  readonly timezone: string;
  readonly description: string;
  readonly address: AddressValue;
  readonly heroImageUrl: string;
  readonly amenities: readonly string[];
  readonly temporary: boolean;
}

export interface PlaceProblems {
  readonly name?: string;
  readonly timezone?: string;
  readonly address?: string;
  readonly capacity?: string;
}

/** What still stops the place from saving, in words. Pure. */
export function placeProblems(draft: PlaceDraft): PlaceProblems {
  const problems: Record<string, string> = {};
  if (draft.name.trim().length < 2)
    problems.name = "Give the place a name of at least two letters.";
  if (!draft.timezone.trim())
    problems.timezone = "Add the place's time zone, like America/Los_Angeles.";
  if (!isStructuredAddressComplete(draft.address))
    problems.address =
      "Add the address: street, city, state or region and postal code.";
  if (!Number.isFinite(draft.capacity) || draft.capacity < 0)
    problems.capacity = "Capacity is a number of people, 0 or more.";
  return problems;
}

/** The API input for a draft. Pure. */
export function placeInput(
  draft: PlaceDraft,
): CreatePlaceInput & { capacity: number; amenities: string[] } {
  const address = draft.address;
  return {
    name: draft.name.trim(),
    locationKind: draft.locationKind,
    environment: draft.environment,
    description: draft.description.trim() || undefined,
    capacity: Math.max(0, Math.round(draft.capacity)),
    heroImageUrl: draft.heroImageUrl.trim() || undefined,
    amenities: [...draft.amenities],
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2,
    locality: address.locality,
    administrativeArea: address.administrativeArea,
    postalCode: address.postalCode,
    countryCode: address.countryCode ?? "US",
    googlePlaceId: address.googlePlaceId,
    latitude: address.latitude,
    longitude: address.longitude,
    timezone: draft.timezone.trim(),
    temporary: draft.temporary,
  } as CreatePlaceInput & { capacity: number; amenities: string[] };
}
