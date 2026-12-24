"use client";

/**
 * Who each place is for: how many places, one tap for the buyer and the
 * children on their account, and a name for everyone else. Used by the club
 * catalog checkout (players on a clinic, names on a pass) and by event
 * tickets. The rules are in `lib/checkout-places.ts`; the server checks them
 * again.
 */
import type { AttendeeNamePolicy } from "@duna/core";
import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  Field,
  FilterChip,
  IconButton,
  Input,
} from "@duna/ui/tideline";
import {
  setPlaceCount,
  setPlaceName,
  togglePlacePerson,
  type CheckoutPlace,
  type PlacePerson,
} from "@/lib/checkout-places";

export function PlacesStepper({
  title,
  detail,
  noun,
  places,
  maximum,
  onChange,
}: {
  readonly title: string;
  readonly detail?: string;
  /** "player", "ticket": names the buttons for a screen reader. */
  readonly noun: string;
  readonly places: readonly CheckoutPlace[];
  readonly maximum: number;
  readonly onChange: (places: readonly CheckoutPlace[]) => void;
}) {
  return (
    <div className="ck-between">
      <span className="ck-option__text">
        <strong>{title}</strong>
        {detail ? <small>{detail}</small> : null}
      </span>
      <div className="ck-stepper">
        <IconButton
          disabled={places.length <= 1}
          label={`One ${noun} fewer`}
          onClick={() => onChange(setPlaceCount(places, places.length - 1))}
          variant="outline"
        >
          <Icon name="minus" />
        </IconButton>
        <output aria-label={title} aria-live="polite">
          {places.length}
        </output>
        <IconButton
          disabled={places.length >= maximum}
          label={`One ${noun} more`}
          onClick={() => onChange(setPlaceCount(places, places.length + 1))}
          variant="outline"
        >
          <Icon name="plus" />
        </IconButton>
      </div>
    </div>
  );
}

export function PlaceNames({
  label,
  hint,
  rowLabel,
  policy,
  places,
  people,
  maximum,
  onChange,
}: {
  readonly label: string;
  readonly hint?: string;
  /** "Player", "Ticket": each row reads "Player 2". */
  readonly rowLabel: string;
  readonly policy: AttendeeNamePolicy;
  readonly places: readonly CheckoutPlace[];
  readonly people: readonly PlacePerson[];
  readonly maximum: number;
  readonly onChange: (places: readonly CheckoutPlace[]) => void;
}) {
  const full =
    places.length >= maximum &&
    places.every((place) => place.key || place.name.trim());
  return (
    <div aria-label={label} className="ck-stack" role="group">
      <div className="ck-option__text">
        <strong>{label}</strong>
        {hint ? <small>{hint}</small> : null}
      </div>
      <div
        aria-label="People on your account"
        className="ck-actions"
        role="group"
      >
        {people.map((person, index) => {
          const pressed = places.some((place) => place.key === person.key);
          return (
            <FilterChip
              className="ck-person"
              disabled={!pressed && full}
              key={person.key}
              onPressedChange={() =>
                onChange(togglePlacePerson(places, person.key, maximum))
              }
              pressed={pressed}
            >
              <Avatar
                decorative
                name={person.name}
                size="xs"
                src={person.avatarUrl}
              />
              {index === 0 ? "You" : person.name}
              <Icon name={pressed ? "check" : "plus"} size="chip" />
            </FilterChip>
          );
        })}
      </div>
      <ol className="ck-places">
        {places.map((place, index) => {
          const person = people.find(
            (candidate) => candidate.key === place.key,
          );
          const row = `${rowLabel} ${index + 1}`;
          return (
            <li key={index}>
              {person ? (
                <div className="ck-between">
                  <span className="ck-placed">
                    <Avatar
                      decorative
                      name={person.name}
                      src={person.avatarUrl}
                    />
                    <span className="ck-option__text">
                      <small>{row}</small>
                      <strong>{person.name}</strong>
                    </span>
                  </span>
                  <IconButton
                    label={`Take ${person.name} off ${row.toLowerCase()}`}
                    onClick={() =>
                      onChange(togglePlacePerson(places, person.key, maximum))
                    }
                    variant="ghost"
                  >
                    <Icon name="close" />
                  </IconButton>
                </div>
              ) : (
                <Field label={row} optional={policy !== "required"}>
                  <Input
                    autoComplete="off"
                    maxLength={120}
                    onValueChange={(value) =>
                      onChange(setPlaceName(places, index, String(value ?? "")))
                    }
                    placeholder="First and last name"
                    value={place.name}
                  />
                </Field>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
