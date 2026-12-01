"use client";

import { useState } from "react";
import { normalizeAddress, type AddressValue } from "@/lib/address";
import { PlaceAddress, type PlaceLookup } from "../setup/place-address";

export type { AddressValue } from "@/lib/address";

/**
 * An address a form submits: the design system's place search, with the same
 * fields an admin action reads (`addressLine1`, `locality`, `latitude` and
 * so on) kept in hidden inputs.
 */
export function AddressEntry({
  initial = {},
  label,
  onPlaceResolved,
  onVenueName,
}: {
  readonly initial?: AddressValue;
  readonly label?: string;
  readonly onPlaceResolved?: (place: PlaceLookup) => void;
  readonly onVenueName?: (name: string) => void;
}) {
  const [address, setAddress] = useState<AddressValue>(
    normalizeAddress(initial),
  );
  const fields: readonly (readonly [string, string | number | undefined])[] = [
    ["googlePlaceId", address.googlePlaceId],
    ["googleMapsUri", address.googleMapsUri],
    ["formattedAddress", address.formattedAddress],
    ["addressLine1", address.addressLine1],
    ["addressLine2", address.addressLine2],
    ["locality", address.locality],
    ["administrativeArea", address.administrativeArea],
    ["postalCode", address.postalCode],
    ["countryCode", address.countryCode],
    ["latitude", address.latitude],
    ["longitude", address.longitude],
  ];
  return (
    <>
      <PlaceAddress
        label={label}
        onChange={setAddress}
        onLookup={(place) => {
          if (place.name) onVenueName?.(place.name);
          onPlaceResolved?.(place);
        }}
        value={address}
      />
      {fields.map(([name, value]) => (
        <input key={name} name={name} type="hidden" value={value ?? ""} />
      ))}
    </>
  );
}
