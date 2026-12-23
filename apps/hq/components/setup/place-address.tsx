"use client";

import { Icon } from "@duna/ui/icons";
import { Button, Field, Input, Notice } from "@duna/ui/tideline";
import { useEffect, useId, useRef, useState } from "react";
import {
  addressCountryName,
  addressLocalityLine,
  addressMapImageSrc,
  formatAddress,
  isStructuredAddressComplete,
  normalizeAddress,
  type AddressValue,
} from "@/lib/address";
import { moveMapCoordinate, nudgeMapCoordinate } from "@/lib/map-pin";

/** What the place search answers for a chosen suggestion. */
export interface PlaceLookup {
  readonly placeId?: string;
  readonly name?: string;
  readonly address?: string;
  readonly addressLine1?: string;
  readonly locality?: string;
  readonly administrativeArea?: string;
  readonly postalCode?: string;
  readonly countryCode?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly googleMapsUri?: string;
  readonly timeZone?: string;
}

interface Suggestion {
  readonly placeId: string;
  readonly text: string;
  readonly mainText: string;
  readonly secondaryText?: string;
}

function hasAddress(value: AddressValue): boolean {
  return Boolean(value.addressLine1?.trim() || value.formattedAddress?.trim());
}

/**
 * A place's address on the design system: search Duna's address lookup and
 * choose a result, or type it by hand; a confirmed address shows as a card
 * with its map, and the exact pin can be moved onto the courts. Controlled:
 * the form owns the value.
 */
export function PlaceAddress({
  value,
  onChange,
  onLookup,
  label = "Find the place or its street address",
  error,
}: {
  readonly value: AddressValue;
  readonly onChange: (value: AddressValue) => void;
  /** A suggestion was chosen: its name and time zone can fill other fields. */
  readonly onLookup?: (place: PlaceLookup) => void;
  readonly label?: string;
  readonly error?: string;
}) {
  const id = useId();
  const complete = isStructuredAddressComplete(value);
  const [editing, setEditing] = useState(!complete);
  const [manual, setManual] = useState(false);
  const [query, setQuery] = useState(formatAddress(value));
  const [suggestions, setSuggestions] = useState<readonly Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [problem, setProblem] = useState("");
  const [chosen, setChosen] = useState(false);
  const sequence = useRef(0);

  const commit = (next: AddressValue) => onChange(normalizeAddress(next));

  // Suggestions while typing: debounced, the newest answer wins.
  useEffect(() => {
    if (!editing || manual || chosen || unavailable || query.trim().length < 3)
      return;
    const current = ++sequence.current;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(
          `/api/places/autocomplete?q=${encodeURIComponent(query.trim())}`,
        );
        if (current !== sequence.current) return;
        if (response.status === 503) {
          setUnavailable(true);
          setSuggestions([]);
          return;
        }
        const payload = (await response.json().catch(() => ({}))) as {
          readonly suggestions?: readonly Suggestion[];
        };
        setSuggestions(response.ok ? (payload.suggestions ?? []) : []);
        if (!response.ok) {
          setProblem(
            "Address search isn't answering right now. Type the address by hand.",
          );
        }
      } catch {
        if (current === sequence.current) setSuggestions([]);
      } finally {
        if (current === sequence.current) setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [chosen, editing, manual, query, unavailable]);

  async function choose(suggestion: Suggestion) {
    setSuggestions([]);
    setChosen(true);
    setResolving(true);
    setProblem("");
    try {
      const response = await fetch(
        `/api/places/details?placeId=${encodeURIComponent(suggestion.placeId)}`,
      );
      if (!response.ok) throw new Error("lookup");
      const place = (await response.json()) as PlaceLookup;
      const next = normalizeAddress({
        googlePlaceId: place.placeId ?? suggestion.placeId,
        googleMapsUri: place.googleMapsUri,
        formattedAddress: place.address ?? suggestion.text,
        addressLine1:
          place.addressLine1 ?? place.address?.split(",")[0] ?? suggestion.text,
        addressLine2: value.addressLine2,
        locality: place.locality,
        administrativeArea: place.administrativeArea,
        postalCode: place.postalCode,
        countryCode: place.countryCode ?? value.countryCode,
        latitude: place.latitude,
        longitude: place.longitude,
      });
      onChange(next);
      onLookup?.({ ...place, name: place.name ?? suggestion.mainText });
      setQuery(formatAddress(next));
      if (isStructuredAddressComplete(next)) {
        setEditing(false);
        setManual(false);
      } else {
        setManual(true);
        setProblem(
          "We found the street, but the city, state or region, or postal code is missing. Add them below.",
        );
      }
    } catch {
      setProblem(
        "We couldn't open that address. Choose another result or type it by hand.",
      );
      setChosen(false);
    } finally {
      setResolving(false);
    }
  }

  function useTyped() {
    if (!hasAddress(value)) {
      setProblem("Type the street address first.");
      return;
    }
    if (!isStructuredAddressComplete(value)) {
      setProblem("Add the city, state or region, postal code and country.");
      setManual(true);
      return;
    }
    setProblem("");
    setEditing(false);
    setManual(false);
  }

  if (!editing && hasAddress(value)) {
    const locality = addressLocalityLine(value);
    return (
      <div className="pl-address">
        <div className="pl-address__card">
          <img
            alt={`Map of ${formatAddress(value)}`}
            className="pl-address__map"
            loading="lazy"
            src={addressMapImageSrc(value)}
          />
          <div className="pl-address__lines">
            <span className="td-meta">
              {value.googlePlaceId ? "Address found" : "Address typed by hand"}
            </span>
            <strong className="pl-address__street">
              {value.addressLine1 ?? value.formattedAddress}
            </strong>
            {value.addressLine2 ? <span>{value.addressLine2}</span> : null}
            {locality ? <span>{locality}</span> : null}
            <span>{addressCountryName(value.countryCode)}</span>
          </div>
          <Button
            onClick={() => {
              setEditing(true);
              setChosen(false);
              setQuery(formatAddress(value));
            }}
            size="sm"
            variant="secondary"
          >
            Change address
          </Button>
        </div>
        {value.latitude !== undefined && value.longitude !== undefined ? (
          <PinPicker
            latitude={value.latitude}
            longitude={value.longitude}
            onChange={(coordinates) => commit({ ...value, ...coordinates })}
          />
        ) : (
          <p className="setup-quiet">
            Typed addresses have no map pin. Choose a search result to place the
            pin on the courts.
          </p>
        )}
        {error ? (
          <p className="pl-address__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="pl-address">
      <div className="pl-address__search">
        <Field
          error={error}
          hint={
            manual
              ? "Type the street, then the city, region and postal code."
              : unavailable
                ? "Address suggestions aren't set up here yet; type the address by hand."
                : searching || resolving
                  ? "Looking…"
                  : "Start typing and choose the address from the list."
          }
          label={manual ? "Street address" : label}
        >
          <Input
            autoComplete="off"
            onChange={(event) => {
              const typed = event.currentTarget.value;
              setQuery(typed);
              setChosen(false);
              setProblem("");
              if (!typed.trim()) setSuggestions([]);
              commit({
                addressLine1: typed,
                addressLine2: value.addressLine2,
                locality: manual ? value.locality : undefined,
                administrativeArea: manual
                  ? value.administrativeArea
                  : undefined,
                postalCode: manual ? value.postalCode : undefined,
                countryCode: value.countryCode,
              });
            }}
            value={query}
          />
        </Field>
        {suggestions.length > 0 ? (
          <ul aria-label="Suggested addresses" className="pl-address__suggest">
            {suggestions.map((suggestion) => (
              <li key={suggestion.placeId}>
                <button onClick={() => void choose(suggestion)} type="button">
                  <Icon name="pin" size="inline" />
                  <span>
                    <strong>{suggestion.mainText}</strong>
                    {suggestion.secondaryText ? (
                      <span className="td-meta">
                        {" "}
                        {suggestion.secondaryText}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <Field label="Address line 2" optional>
        <Input
          autoComplete="address-line2"
          id={`${id}-line-two`}
          onChange={(event) =>
            commit({ ...value, addressLine2: event.currentTarget.value })
          }
          placeholder="Suite, unit or building"
          value={value.addressLine2 ?? ""}
        />
      </Field>
      {manual ? (
        <div className="pl-grid">
          <Field label="City">
            <Input
              autoComplete="address-level2"
              onChange={(event) =>
                commit({
                  ...value,
                  locality: event.currentTarget.value,
                  googlePlaceId: undefined,
                })
              }
              value={value.locality ?? ""}
            />
          </Field>
          <Field label="State or region">
            <Input
              autoComplete="address-level1"
              onChange={(event) =>
                commit({
                  ...value,
                  administrativeArea: event.currentTarget.value,
                })
              }
              value={value.administrativeArea ?? ""}
            />
          </Field>
          <Field label="Postal code">
            <Input
              autoComplete="postal-code"
              onChange={(event) =>
                commit({ ...value, postalCode: event.currentTarget.value })
              }
              value={value.postalCode ?? ""}
            />
          </Field>
          <Field hint="Two letters, like US or AU" label="Country code">
            <Input
              autoComplete="country"
              maxLength={2}
              onChange={(event) =>
                commit({ ...value, countryCode: event.currentTarget.value })
              }
              value={value.countryCode ?? "US"}
            />
          </Field>
        </div>
      ) : null}
      <div className="pl-actions">
        <Button
          onClick={() => {
            setManual((current) => !current);
            setProblem("");
          }}
          size="sm"
          variant="ghost"
        >
          {manual
            ? "Search for the address instead"
            : "Type the address by hand"}
        </Button>
        {manual || complete ? (
          <Button onClick={useTyped} size="sm" variant="secondary">
            Use this address
          </Button>
        ) : null}
      </div>
      {problem ? (
        <Notice role="alert" tone="attention">
          {problem}
        </Notice>
      ) : null}
    </div>
  );
}

const PIN_ZOOM = 17;
const MAP_WIDTH = 640;
const MAP_HEIGHT = 360;

function mapDelta(map: HTMLElement, x: number, y: number) {
  const bounds = map.getBoundingClientRect();
  const scale = Math.max(bounds.width / MAP_WIDTH, bounds.height / MAP_HEIGHT);
  return { deltaX: x / scale, deltaY: y / scale };
}

/**
 * The exact pin on a still map: drag it, click the map, or use the arrow
 * keys (Shift for a bigger step). Saves the coordinates; the address stays.
 */
export function PinPicker({
  latitude,
  longitude,
  onChange,
}: {
  readonly latitude: number;
  readonly longitude: number;
  readonly onChange: (coordinates: {
    readonly latitude: number;
    readonly longitude: number;
  }) => void;
}) {
  const origin = useRef<{ x: number; y: number } | undefined>(undefined);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const move = (map: HTMLElement, x: number, y: number) => {
    const { deltaX, deltaY } = mapDelta(map, x, y);
    onChange(
      moveMapCoordinate({
        latitude,
        longitude,
        deltaX,
        deltaY,
        zoom: PIN_ZOOM,
      }),
    );
  };
  return (
    <section aria-label="Exact place pin" className="pl-pin">
      <header className="pl-pin__head">
        <span className="td-label">
          <Icon name="locate" size="inline" /> The exact pin
        </span>
        <span className="td-meta td-num" data-testid="pin-coordinates">
          {latitude.toFixed(6)}, {longitude.toFixed(6)}
        </span>
      </header>
      <div
        className="pl-pin__map"
        onClick={(event) => {
          if (dragging) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          move(
            event.currentTarget,
            event.clientX - (bounds.left + bounds.width / 2),
            event.clientY - (bounds.top + bounds.height / 2),
          );
        }}
      >
        <img
          alt="Map centred on the exact place"
          draggable={false}
          src={`/api/places/map?latitude=${latitude}&longitude=${longitude}&zoom=${PIN_ZOOM}&marker=false`}
        />
        <button
          aria-label="Exact venue pin. Drag it, click the map, or use the arrow keys to move it."
          className="pl-pin__pin"
          data-dragging={dragging || undefined}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            const direction =
              event.key === "ArrowUp"
                ? "up"
                : event.key === "ArrowDown"
                  ? "down"
                  : event.key === "ArrowLeft"
                    ? "left"
                    : event.key === "ArrowRight"
                      ? "right"
                      : undefined;
            if (!direction) return;
            event.preventDefault();
            onChange(
              nudgeMapCoordinate({
                latitude,
                longitude,
                direction,
                large: event.shiftKey,
                zoom: PIN_ZOOM,
              }),
            );
          }}
          onPointerCancel={() => {
            origin.current = undefined;
            setDragging(false);
            setOffset({ x: 0, y: 0 });
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
            origin.current = { x: event.clientX, y: event.clientY };
            setDragging(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (!origin.current) return;
            setOffset({
              x: event.clientX - origin.current.x,
              y: event.clientY - origin.current.y,
            });
          }}
          onPointerUp={(event) => {
            if (!origin.current) return;
            const x = event.clientX - origin.current.x;
            const y = event.clientY - origin.current.y;
            event.currentTarget.releasePointerCapture(event.pointerId);
            origin.current = undefined;
            setDragging(false);
            setOffset({ x: 0, y: 0 });
            const map = event.currentTarget.parentElement;
            if (map && Math.abs(x) + Math.abs(y) >= 2) move(map, x, y);
          }}
          style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
          type="button"
        >
          <Icon name="pin" size="nav" />
        </button>
      </div>
      <p className="setup-quiet">
        Move the pin to the entrance or the courts. The address stays as it is.
      </p>
    </section>
  );
}
