"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Choice,
  Field,
  Input,
  RadioGroup,
  RadioOption,
} from "@duna/ui/tideline";
import { report } from "@duna/observability";
import { upload } from "@vercel/blob/client";
import { useId, useRef, useState } from "react";
import {
  createCourtMediaPath,
  createVenueMediaPath,
  optimizeImageUpload,
} from "@/lib/media-storage";
import {
  buildVenueAmenities,
  parkingAmenityOptions,
  parseVenueAmenities,
  restroomAmenityOptions,
  venueAmenityOptions,
} from "@/lib/venue-amenities";

type UploadState =
  | { readonly status: "idle" }
  | { readonly status: "uploading"; readonly words: string }
  | { readonly status: "error"; readonly words: string };

/**
 * A picture for a place or a court: upload one (made smaller first) into
 * Duna's media storage, or paste the address of one already online.
 * `onBusy` keeps Save waiting while a picture is still uploading.
 */
export function PictureField({
  label,
  hint,
  value,
  onChange,
  onBusy,
  organizationId,
  purpose,
}: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly onChange: (url: string) => void;
  readonly onBusy?: (busy: boolean) => void;
  readonly organizationId: string;
  readonly purpose: "venue" | "court";
}) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<UploadState>({ status: "idle" });
  const busy = (next: boolean) => onBusy?.(next);

  async function send(chosen: File | undefined) {
    if (!chosen) return;
    busy(true);
    setState({ status: "uploading", words: "Making it smaller…" });
    try {
      const prepared = await optimizeImageUpload(chosen);
      const path =
        purpose === "venue"
          ? createVenueMediaPath(organizationId, prepared.type)
          : createCourtMediaPath(organizationId, prepared.type);
      const stored = await upload(path, prepared, {
        access: "public",
        clientPayload: JSON.stringify({
          organizationId,
          fileName: prepared.name,
          contentType: prepared.type,
          size: prepared.size,
          purpose,
        }),
        contentType: prepared.type,
        handleUploadUrl: "/api/media/upload",
        onUploadProgress: ({ percentage }) =>
          setState({
            status: "uploading",
            words: `Uploading… ${Math.round(percentage)}%`,
          }),
      });
      if (!stored.url) throw new Error("No address came back for the picture.");
      onChange(stored.url);
      setState({ status: "idle" });
    } catch (error) {
      void report(error, {
        event: "hq.places.picture_upload_failed",
        tags: { purpose },
      });
      setState({
        status: "error",
        words:
          "The picture didn't upload. Try a JPEG, PNG, WebP or AVIF under 15 MB.",
      });
    } finally {
      busy(false);
    }
  }

  return (
    <div className="pl-picture">
      <span className="td-label" id={`${id}-label`}>
        {label}
      </span>
      <div className="pl-picture__row">
        <div
          aria-label={value ? `${label} preview` : undefined}
          className="pl-picture__preview"
          role={value ? "img" : undefined}
          style={value ? { backgroundImage: `url("${value}")` } : undefined}
        >
          {value ? null : <Icon name="venue" size="nav" />}
        </div>
        <div className="pl-picture__controls">
          <p className="td-meta">{hint}</p>
          <div className="pl-actions">
            <Button
              loading={state.status === "uploading"}
              onClick={() => file.current?.click()}
              size="sm"
              variant="secondary"
            >
              {value ? "Replace picture" : "Upload a picture"}
            </Button>
            {value ? (
              <Button onClick={() => onChange("")} size="sm" variant="ghost">
                Remove
              </Button>
            ) : null}
          </div>
          <input
            accept="image/avif,image/jpeg,image/png,image/webp"
            aria-labelledby={`${id}-label`}
            className="td-sr"
            disabled={state.status === "uploading"}
            onChange={(event) => {
              const chosen = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void send(chosen);
            }}
            ref={file}
            tabIndex={-1}
            type="file"
          />
          <Field label="Or the picture's web address" optional>
            <Input
              inputMode="url"
              onChange={(event) => onChange(event.currentTarget.value.trim())}
              placeholder="https://"
              type="url"
              value={value}
            />
          </Field>
          {state.status !== "idle" ? (
            <p
              className={
                state.status === "error" ? "pl-error" : "td-meta pl-status"
              }
              role={state.status === "error" ? "alert" : "status"}
            >
              {state.words}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * How people arrive: parking, restrooms, the other features as switches,
 * and anything else in words. Answers the place's amenity list.
 */
export function ArrivalFeatures({
  value,
  onChange,
}: {
  readonly value: readonly string[];
  readonly onChange: (amenities: readonly string[]) => void;
}) {
  const parsed = parseVenueAmenities(value);
  const [additional, setAdditional] = useState(parsed.additional.join(", "));
  const build = (patch: {
    parking?: string;
    restrooms?: string;
    toggles?: readonly string[];
    additional?: string;
  }) =>
    onChange(
      buildVenueAmenities({
        parking: patch.parking ?? parsed.parking,
        restrooms: patch.restrooms ?? parsed.restrooms,
        toggles: patch.toggles ?? parsed.toggles,
        additional: patch.additional ?? additional,
      }),
    );
  return (
    <div className="pl-features">
      <div className="pl-grid">
        <Field label="Parking">
          <RadioGroup
            onValueChange={(next) => build({ parking: String(next ?? "") })}
            value={parsed.parking}
          >
            {parkingAmenityOptions.map((option) => (
              <RadioOption
                key={option.value || "none"}
                label={option.label}
                value={option.value}
              />
            ))}
          </RadioGroup>
        </Field>
        <Field label="Restrooms">
          <RadioGroup
            onValueChange={(next) => build({ restrooms: String(next ?? "") })}
            value={parsed.restrooms}
          >
            {restroomAmenityOptions.map((option) => (
              <RadioOption
                key={option.value || "none"}
                label={option.label}
                value={option.value}
              />
            ))}
          </RadioGroup>
        </Field>
      </div>
      <fieldset className="pl-fieldset">
        <legend className="td-label">Also at the place</legend>
        <div className="pl-checks">
          {venueAmenityOptions.map((option) => (
            <Choice
              variant="row"
              checked={parsed.toggles.includes(option.value)}
              key={option.value}
              label={option.label}
              onCheckedChange={(checked) =>
                build({
                  toggles: checked
                    ? [...parsed.toggles, option.value]
                    : parsed.toggles.filter((item) => item !== option.value),
                })
              }
            />
          ))}
        </div>
      </fieldset>
      <Field
        hint="Separate them with commas, like lockers, water fountain"
        label="Anything else"
        optional
      >
        <Input
          maxLength={400}
          onChange={(event) => {
            setAdditional(event.currentTarget.value);
            build({ additional: event.currentTarget.value });
          }}
          value={additional}
        />
      </Field>
    </div>
  );
}
