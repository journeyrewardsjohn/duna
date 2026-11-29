"use client";

import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import {
  Button,
  Field,
  Input,
  NumberInput,
  RadioGroup,
  RadioOption,
  Switch,
  Textarea,
  useAction,
  useLeaveGuard,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { isStructuredAddressComplete, type AddressValue } from "@/lib/address";
import { PlaceAddress } from "./place-address";
import {
  createPlaceAction,
  updatePlaceAction,
  type CreatePlaceInput,
} from "./place-actions";
import { ArrivalFeatures, PictureField } from "./place-fields";
import { unwrap } from "./setup-result";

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

const kindOptions = [
  {
    value: "public-location",
    label: "Public location",
    description: "A beach, park, pier or public courts you play at.",
  },
  {
    value: "private-venue",
    label: "Private venue",
    description: "A club, academy or facility your club runs.",
  },
] as const;

const environmentOptions = [
  {
    value: "outdoor",
    label: "Outdoors",
    description: "Courts are laid out over the satellite map.",
  },
  {
    value: "indoor",
    label: "Indoors",
    description: "Courts are laid out over a floor plan you upload.",
  },
] as const;

/**
 * Create or edit a place: what kind of place it is, its name, address and
 * exact pin, a picture, and how people arrive. One explicit Save; leaving
 * with unsaved changes asks first; offline, Save waits.
 */
export function PlaceForm({
  mode,
  initial,
  venueId,
  organizationId,
}: {
  readonly mode: "create" | "edit";
  readonly initial: PlaceDraft;
  readonly venueId?: string;
  readonly organizationId: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const [draft, setDraft] = useState<PlaceDraft>(initial);
  const [saved, setSaved] = useState<PlaceDraft>(initial);
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(saved),
    [draft, saved],
  );
  const leave = useLeaveGuard(dirty);
  const problems = placeProblems(draft);
  const shown: PlaceProblems = tried ? problems : {};
  const count = Object.keys(problems).length;
  const set = <K extends keyof PlaceDraft>(key: K, value: PlaceDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const save = useAction(
    async ({ idempotencyKey }) => {
      const input = placeInput(draft);
      if (mode === "create") {
        return unwrap(await createPlaceAction(input, idempotencyKey));
      }
      return unwrap(
        await updatePlaceAction(
          { ...input, venueId: venueId! },
          idempotencyKey,
        ),
      );
    },
    {
      messages: {
        success: mode === "create" ? "Place saved as a draft" : "Place saved",
        error:
          mode === "create"
            ? "The place wasn't saved. Your details are still here."
            : "The changes weren't saved. They're still here.",
      },
      report: (error) =>
        void report(error, {
          event: "hq.places.save_failed",
          tags: { mode },
        }),
      onSuccess: (result) => {
        setSaved(draft);
        if (mode === "create") {
          router.push(
            `${hqHref("place", { venueId: result.id })}?created=true`,
          );
        } else {
          router.refresh();
        }
      },
    },
  );

  const submit = () => {
    setTried(true);
    if (count > 0) return;
    void save.run();
  };

  return (
    <form
      aria-label={mode === "create" ? "New place" : "Place details"}
      className="pl-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {tried && count > 0 ? (
        <p className="pl-error" role="status">
          {count === 1
            ? "One thing needs attention before saving."
            : `${count} things need attention before saving.`}
        </p>
      ) : null}
      <section className="pl-block" aria-labelledby="pl-kind">
        <h2 className="pl-block__title" id="pl-kind">
          What kind of place
        </h2>
        <div className="pl-grid">
          <Field label="Place type">
            <RadioGroup
              onValueChange={(next) =>
                set("locationKind", next as PlaceDraft["locationKind"])
              }
              value={draft.locationKind}
            >
              {kindOptions.map((option) => (
                <RadioOption
                  description={option.description}
                  key={option.value}
                  label={option.label}
                  value={option.value}
                />
              ))}
            </RadioGroup>
          </Field>
          <Field label="Where people play">
            <RadioGroup
              onValueChange={(next) =>
                set("environment", next as PlaceDraft["environment"])
              }
              value={draft.environment}
            >
              {environmentOptions.map((option) => (
                <RadioOption
                  description={option.description}
                  key={option.value}
                  label={option.label}
                  value={option.value}
                />
              ))}
            </RadioGroup>
          </Field>
        </div>
      </section>

      <section className="pl-block" aria-labelledby="pl-where">
        <h2 className="pl-block__title" id="pl-where">
          Where it is
        </h2>
        <PlaceAddress
          error={shown.address}
          label={
            draft.locationKind === "public-location"
              ? "Find the beach, park or public courts"
              : "Find the venue or its street address"
          }
          onChange={(address) => set("address", address)}
          onLookup={(place) => {
            setDraft((current) => ({
              ...current,
              ...(place.timeZone ? { timezone: place.timeZone } : {}),
              ...(!current.name.trim() && place.name
                ? { name: place.name }
                : {}),
            }));
          }}
          value={draft.address}
        />
      </section>

      <section className="pl-block" aria-labelledby="pl-about">
        <h2 className="pl-block__title" id="pl-about">
          About the place
        </h2>
        <div className="pl-grid">
          <Field className="pl-grid__wide" error={shown.name} label="Name">
            <Input
              autoComplete="off"
              maxLength={120}
              onChange={(event) => set("name", event.currentTarget.value)}
              placeholder="Hermosa Beach Pier"
              value={draft.name}
            />
          </Field>
          <Field
            error={shown.capacity}
            hint="How many people fit comfortably at once"
            label="Comfortable capacity"
          >
            <NumberInput
              min={0}
              onValueChange={(next) => set("capacity", Number(next ?? 0))}
              value={draft.capacity}
            />
          </Field>
          <Field
            error={shown.timezone}
            hint="Found with the address; times at the place use it"
            label="Time zone"
          >
            <Input
              onChange={(event) => set("timezone", event.currentTarget.value)}
              value={draft.timezone}
            />
          </Field>
          <Field
            className="pl-grid__wide"
            hint="Players see this: where to meet, the sand, what makes it special"
            label="Description"
            optional
          >
            <Textarea
              maxLength={2000}
              onChange={(event) =>
                set("description", event.currentTarget.value)
              }
              rows={4}
              value={draft.description}
            />
          </Field>
        </div>
        <PictureField
          hint="A wide photo of the courts. JPEG, PNG, WebP or AVIF, up to 15 MB."
          label="Picture"
          onBusy={setUploading}
          onChange={(url) => set("heroImageUrl", url)}
          organizationId={organizationId}
          purpose="venue"
          value={draft.heroImageUrl}
        />
        <Switch
          checked={draft.temporary}
          description="For a tournament, clinic or pop-up that ends."
          label="Temporary event place"
          onCheckedChange={(checked) => set("temporary", checked)}
        />
      </section>

      <section className="pl-block" aria-labelledby="pl-arrive">
        <h2 className="pl-block__title" id="pl-arrive">
          Arriving
        </h2>
        <ArrivalFeatures
          onChange={(amenities) => set("amenities", amenities)}
          value={draft.amenities}
        />
      </section>

      <div className="pl-submit">
        <span className="td-meta pl-submit__note">
          {!online
            ? "You're offline. Save when you're back online."
            : mode === "create"
              ? "It stays a private draft until you publish it."
              : dirty
                ? "Unsaved changes"
                : "All changes saved"}
        </span>
        {mode === "edit" ? (
          <Button
            disabled={!dirty || save.pending}
            onClick={() => setDraft(saved)}
            variant="ghost"
          >
            Undo changes
          </Button>
        ) : (
          <Button
            onClick={() =>
              void leave.guard(() => router.push(hqHref("places")))
            }
            variant="ghost"
          >
            Cancel
          </Button>
        )}
        <Button
          disabled={!online || uploading || (mode === "edit" && !dirty)}
          loading={save.pending}
          type="submit"
          variant="primary"
        >
          {mode === "create" ? "Save place as a draft" : "Save place"}
        </Button>
      </div>
    </form>
  );
}
