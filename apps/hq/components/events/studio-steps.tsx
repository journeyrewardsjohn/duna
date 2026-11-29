"use client";

import { eventMediaForKind } from "@duna/core";
import { Icon } from "@duna/ui/icons";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  Combobox,
  Field,
  Input,
  MoneyInput,
  Notice,
  NumberInput,
  Segmented,
  Select,
  Switch,
  Textarea,
} from "@duna/ui/tideline";
import { upload } from "@vercel/blob/client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createEventMediaPath, optimizeImageUpload } from "@/lib/media-storage";
import type { StudioContext } from "./events-data";
import {
  addKobStage,
  dayWord,
  entryWord,
  FORMAT_WORDS,
  GENDER_WORDS,
  localKey,
  newDivision,
  newTicket,
  SEEDING_WORDS,
  SURFACE_WORDS,
  TEAM_FORMAT_WORDS,
  WEEKDAYS,
  withFormat,
  withKobEntry,
  fitKobToField,
  type CompetitionFormat,
  type Gender,
  type LocationMode,
  type Seeding,
  type StudioDivision,
  type StudioDraft,
  type StudioKind,
  type StudioPolicy,
  type StudioTicket,
  type Surface,
  type TeamFormat,
} from "./studio-model";

export interface StepProps {
  readonly draft: StudioDraft;
  readonly update: (change: (draft: StudioDraft) => StudioDraft) => void;
  readonly context: StudioContext;
  /** The error for a field, once the person tried to move on. */
  readonly errorOf: (field: string) => string | undefined;
}

const options = <Value extends string>(
  words: Readonly<Record<Value, string>>,
) =>
  (Object.keys(words) as Value[]).map((value) => ({
    value,
    label: words[value],
  }));

function Group({
  title,
  description,
  children,
  aside,
}: {
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
  readonly aside?: ReactNode;
}) {
  return (
    <section aria-label={title} className="ev-studio__group">
      <header className="ev-studio__group-head">
        <span>
          <h3>{title}</h3>
          {description ? <p className="ev-quiet">{description}</p> : null}
        </span>
        {aside}
      </header>
      {children}
    </section>
  );
}

/* ─────────────────────────────── Basics ─────────────────────────────── */

export function BasicsStep({ draft, update, context, errorOf }: StepProps) {
  const venue = context.venues.find(
    (candidate) => candidate.id === draft.location.venueId,
  );
  const setLocation = (change: Partial<StudioDraft["location"]>) =>
    update((current) => ({
      ...current,
      location: { ...current.location, ...change },
    }));
  return (
    <div className="ev-studio__fields">
      <Group title="What it is">
        <Field
          hint={
            draft.kindLocked
              ? "People have entered, so the kind stays as it is."
              : undefined
          }
          label="Kind of event"
        >
          <Segmented
            disabled={draft.kindLocked}
            onValueChange={(value) =>
              update((current) => ({
                ...current,
                kind: value as StudioKind,
              }))
            }
            options={[
              { value: "tournament", label: "Tournament" },
              { value: "league", label: "League" },
            ]}
            value={draft.kind}
          />
        </Field>
        <Field error={errorOf("title")} label="Event name">
          <Input
            maxLength={140}
            name="title"
            onChange={(event) => {
              const title = event.currentTarget.value;
              update((current) => ({ ...current, title }));
            }}
            value={draft.title}
          />
        </Field>
        <Field
          error={errorOf("shortSummary")}
          hint="The line under the name on the public page and in search."
          label="One-line summary"
        >
          <Input
            maxLength={180}
            name="shortSummary"
            onChange={(event) => {
              const shortSummary = event.currentTarget.value;
              update((current) => ({ ...current, shortSummary }));
            }}
            value={draft.shortSummary}
          />
        </Field>
        <Field
          hint="Format, prizes, parking, what to bring."
          label="Description"
          optional
        >
          <Textarea
            autoResize
            maxLength={10_000}
            onChange={(event) => {
              const description = event.currentTarget.value;
              update((current) => ({ ...current, description }));
            }}
            rows={3}
            value={draft.description}
          />
        </Field>
      </Group>

      <Group title="Where">
        <Field label="Place">
          <Segmented
            onValueChange={(value) =>
              setLocation({ mode: value as LocationMode })
            }
            options={[
              ...(context.venues.length
                ? [{ value: "venue", label: "One of our places" }]
                : []),
              { value: "address", label: "An address" },
              { value: "online", label: "Online" },
            ]}
            value={draft.location.mode}
          />
        </Field>
        {draft.location.mode === "venue" ? (
          <>
            <Field error={errorOf("venueId")} label="Our place">
              <Select
                onValueChange={(value) => {
                  const chosen = context.venues.find(
                    (candidate) => candidate.id === value,
                  );
                  update((current) => ({
                    ...current,
                    timeZone: chosen?.timezone ?? current.timeZone,
                    location: {
                      ...current.location,
                      venueId: value ?? "",
                      venueName: chosen?.name ?? current.location.venueName,
                      courtIds: [],
                    },
                  }));
                }}
                options={context.venues.map((candidate) => ({
                  value: candidate.id,
                  label: candidate.name,
                }))}
                value={draft.location.venueId || null}
              />
            </Field>
            {venue && venue.courts.length ? (
              <fieldset className="ev-studio__checks">
                <legend className="ev-label">Courts it uses</legend>
                {venue.courts.map((court) => (
                  <Checkbox
                    checked={draft.location.courtIds.includes(court.id)}
                    key={court.id}
                    label={court.name}
                    onCheckedChange={(checked) =>
                      setLocation({
                        courtIds: checked
                          ? [...draft.location.courtIds, court.id]
                          : draft.location.courtIds.filter(
                              (id) => id !== court.id,
                            ),
                      })
                    }
                  />
                ))}
              </fieldset>
            ) : null}
          </>
        ) : null}
        {draft.location.mode === "address" ? (
          <>
            <AddressSearch
              error={errorOf("address")}
              onChoose={(place) =>
                update((current) => ({
                  ...current,
                  ...(place.timeZone ? { timeZone: place.timeZone } : {}),
                  location: {
                    ...current.location,
                    address: place.address,
                    venueName: place.name || current.location.venueName,
                    ...(place.placeId ? { googlePlaceId: place.placeId } : {}),
                    ...(place.latitude !== undefined
                      ? { latitude: place.latitude }
                      : {}),
                    ...(place.longitude !== undefined
                      ? { longitude: place.longitude }
                      : {}),
                  },
                }))
              }
              onType={(address) => {
                const { googlePlaceId, latitude, longitude, ...rest } =
                  draft.location;
                void googlePlaceId;
                void latitude;
                void longitude;
                update((current) => ({
                  ...current,
                  location: { ...rest, address },
                }));
              }}
              value={draft.location.address}
            />
            <Field hint="Comma between each." label="Courts" optional>
              <Input
                onChange={(event) => {
                  const courtNames = event.currentTarget.value;
                  setLocation({ courtNames });
                }}
                placeholder="Court 1, Court 2"
                value={draft.location.courtNames}
              />
            </Field>
          </>
        ) : null}
        {draft.location.mode === "online" ? (
          <Field
            error={errorOf("onlineUrl")}
            hint="Shared with entrants only."
            label="Link"
          >
            <Input
              inputMode="url"
              onChange={(event) => {
                const onlineUrl = event.currentTarget.value;
                setLocation({ onlineUrl });
              }}
              placeholder="https://"
              value={draft.location.onlineUrl}
            />
          </Field>
        ) : null}
        <Field
          error={errorOf("venueName")}
          hint="How the place is named on the public page."
          label="Place name"
        >
          <Input
            maxLength={160}
            onChange={(event) => {
              const venueName = event.currentTarget.value;
              setLocation({ venueName });
            }}
            value={draft.location.venueName}
          />
        </Field>
      </Group>

      <CoverPicker context={context} draft={draft} update={update} />
    </div>
  );
}

interface PlaceChoice {
  readonly address: string;
  readonly name: string;
  readonly placeId?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly timeZone?: string;
}

/** An address with suggestions from the place search, when it is set up. */
function AddressSearch({
  value,
  error,
  onType,
  onChoose,
}: {
  readonly value: string;
  readonly error?: string;
  readonly onType: (value: string) => void;
  readonly onChoose: (place: PlaceChoice) => void;
}) {
  const [suggestions, setSuggestions] = useState<
    readonly { placeId: string; text: string; mainText: string }[]
  >([]);
  const [chosen, setChosen] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    if (chosen || unavailable || value.trim().length < 3) {
      setSuggestions([]);
      return;
    }
    const current = ++request.current;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/places/autocomplete?q=${encodeURIComponent(value.trim())}`,
        );
        if (current !== request.current) return;
        if (response.status === 503) {
          setUnavailable(true);
          return;
        }
        const payload = (await response.json()) as {
          suggestions?: { placeId: string; text: string; mainText: string }[];
        };
        setSuggestions(response.ok ? (payload.suggestions ?? []) : []);
      } catch {
        if (current === request.current) setSuggestions([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [chosen, unavailable, value]);
  const choose = async (suggestion: (typeof suggestions)[number]) => {
    setSuggestions([]);
    setChosen(true);
    try {
      const response = await fetch(
        `/api/places/details?placeId=${encodeURIComponent(suggestion.placeId)}`,
      );
      const details = response.ok
        ? ((await response.json()) as {
            placeId?: string;
            name?: string;
            address?: string;
            latitude?: number;
            longitude?: number;
            timeZone?: string;
          })
        : {};
      onChoose({
        address: details.address ?? suggestion.text,
        name: details.name ?? suggestion.mainText,
        placeId: details.placeId ?? suggestion.placeId,
        ...(details.latitude !== undefined
          ? { latitude: details.latitude }
          : {}),
        ...(details.longitude !== undefined
          ? { longitude: details.longitude }
          : {}),
        ...(details.timeZone ? { timeZone: details.timeZone } : {}),
      });
    } catch {
      onChoose({ address: suggestion.text, name: suggestion.mainText });
    }
  };
  return (
    <div className="ev-studio__address">
      <Field
        error={error}
        hint={
          unavailable
            ? "Address suggestions aren't set up here yet; type the full address."
            : "Start typing and choose the address from the list."
        }
        label="Address"
      >
        <Input
          autoComplete="off"
          onChange={(event) => {
            setChosen(false);
            onType(event.currentTarget.value);
          }}
          value={value}
        />
      </Field>
      {suggestions.length ? (
        <ul aria-label="Suggested addresses" className="ev-studio__suggest">
          {suggestions.map((suggestion) => (
            <li key={suggestion.placeId}>
              <button onClick={() => void choose(suggestion)} type="button">
                <Icon name="pin" size="inline" />
                {suggestion.text}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The cover: Duna's library or the club's own picture or video. */
function CoverPicker({
  draft,
  update,
  context,
}: Pick<StepProps, "draft" | "update" | "context">) {
  const library = useMemo(() => eventMediaForKind(draft.kind), [draft.kind]);
  const [state, setState] = useState<{
    readonly status: "idle" | "uploading" | "error";
    readonly words?: string;
  }>({ status: "idle" });
  const file = useRef<HTMLInputElement>(null);
  const setMedia = (media: StudioDraft["media"]) =>
    update((current) => {
      const { media: _old, ...rest } = current;
      void _old;
      return media ? { ...rest, media } : rest;
    });
  const send = async (chosen: File | undefined) => {
    if (!chosen) return;
    setState({ status: "uploading", words: "Making it smaller…" });
    try {
      const prepared = chosen.type.startsWith("image/")
        ? await optimizeImageUpload(chosen)
        : chosen;
      setState({ status: "uploading", words: "Uploading…" });
      const stored = await upload(
        createEventMediaPath(context.organizationId, prepared.type),
        prepared,
        {
          access: "public",
          clientPayload: JSON.stringify({
            organizationId: context.organizationId,
            fileName: prepared.name,
            contentType: prepared.type,
            size: prepared.size,
          }),
          contentType: prepared.type,
          handleUploadUrl: "/api/media/upload",
          multipart: prepared.size > 100_000_000,
          onUploadProgress: ({ percentage }) =>
            setState({
              status: "uploading",
              words: `Uploading… ${Math.round(percentage)}%`,
            }),
        },
      );
      setMedia({
        kind: prepared.type.startsWith("image/") ? "image" : "video",
        url: stored.url,
      });
      setState({ status: "idle" });
    } catch (error) {
      void report(error, { event: "hq.events.cover_upload_failed" });
      setState({
        status: "error",
        words:
          error instanceof Error && /smaller than/.test(error.message)
            ? error.message
            : "The upload didn't finish. Try again, or pick one from the library.",
      });
    }
  };
  return (
    <Group
      aside={
        <>
          <Button
            loading={state.status === "uploading"}
            onClick={() => file.current?.click()}
            size="sm"
            variant="secondary"
          >
            Upload your own
          </Button>
          <input
            accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/quicktime,video/webm"
            aria-label="Cover picture or video file"
            className="ev-sr"
            onChange={(event) => void send(event.currentTarget.files?.[0])}
            ref={file}
            type="file"
          />
        </>
      }
      description="Shown at the top of the public page."
      title="Cover"
    >
      {state.status === "error" ? (
        <Notice role="alert" title="Not uploaded" tone="attention">
          {state.words}
        </Notice>
      ) : state.status === "uploading" ? (
        <p className="ev-quiet" role="status">
          {state.words}
        </p>
      ) : null}
      <ul aria-label="Cover pictures" className="ev-studio__covers">
        {library.slice(0, 6).map((item) => {
          const url = `${context.publicBase}${item.path}`;
          const selected = draft.media?.url === url;
          return (
            <li key={item.id}>
              <button
                aria-label={`Use ${item.title}`}
                aria-pressed={selected}
                className="ev-studio__cover"
                onClick={() =>
                  setMedia(
                    selected
                      ? undefined
                      : { kind: "image", url, alt: item.alt },
                  )
                }
                type="button"
              >
                {/* Duna's own library on the public site: a plain img keeps it light. */}
                <img alt="" loading="lazy" src={url} />
                <span>{item.title}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {draft.media && !draft.media.url.startsWith(context.publicBase) ? (
        <p className="ev-quiet">
          Your own {draft.media.kind} is the cover.{" "}
          <button
            className="ev-link"
            onClick={() => setMedia(undefined)}
            type="button"
          >
            Remove it
          </button>
        </p>
      ) : null}
    </Group>
  );
}

/* ─────────────────────────── Divisions and fees ─────────────────────────── */

export function DivisionsStep({ draft, update, context, errorOf }: StepProps) {
  const setDivision = (key: string, next: StudioDivision) =>
    update((current) => ({
      ...current,
      divisions: current.divisions.map((division) =>
        division.key === key ? next : division,
      ),
    }));
  const protectedCount = draft.divisions.reduce(
    (total, division) => total + division.paid,
    0,
  );
  return (
    <div className="ev-studio__fields">
      {protectedCount > 0 ? (
        <Notice title="People have paid" tone="info">
          {`${protectedCount} paid ${protectedCount === 1 ? "entry keeps" : "entries keep"} the price they paid. A new fee applies to new entries only.`}
        </Notice>
      ) : (
        <p className="ev-quiet">
          Nobody has paid yet, so fees can change freely until you publish.
        </p>
      )}
      {errorOf("divisions") ? (
        <Notice role="alert" tone="attention">
          {errorOf("divisions")}
        </Notice>
      ) : null}
      {draft.divisions.map((division, index) => (
        <DivisionCard
          canRemove={draft.divisions.length > 1 && !division.removalLocked}
          currency={context.currency}
          division={division}
          errorOf={(field) => errorOf(`divisions.${index}.${field}`)}
          index={index}
          key={division.key}
          kind={draft.kind}
          onChange={(next) => setDivision(division.key, next)}
          onRemove={() =>
            update((current) => ({
              ...current,
              divisions: current.divisions.filter(
                (candidate) => candidate.key !== division.key,
              ),
            }))
          }
        />
      ))}
      <Button
        icon={<Icon name="plus" size="inline" />}
        onClick={() =>
          update((current) => ({
            ...current,
            divisions: [
              ...current.divisions,
              newDivision(
                current.kind,
                `Division ${current.divisions.length + 1}`,
              ),
            ],
          }))
        }
        variant="secondary"
      >
        Add a division
      </Button>
    </div>
  );
}

function DivisionCard({
  division,
  index,
  kind,
  currency,
  canRemove,
  onChange,
  onRemove,
  errorOf,
}: {
  readonly division: StudioDivision;
  readonly index: number;
  readonly kind: StudioKind;
  readonly currency: string;
  readonly canRemove: boolean;
  readonly onChange: (next: StudioDivision) => void;
  readonly onRemove: () => void;
  readonly errorOf: (field: string) => string | undefined;
}) {
  const set = <Key extends keyof StudioDivision>(
    key: Key,
    value: StudioDivision[Key],
  ) => onChange({ ...division, [key]: value });
  const label = division.name.trim() || `Division ${index + 1}`;
  const entries = entryWord(division);
  const kob = division.format === "kob-qob";
  return (
    <section aria-label={label} className="ev-studio__card">
      <header className="ev-studio__group-head">
        <span>
          <h3>{label}</h3>
          {division.entered ? (
            <p className="ev-quiet">
              {division.entered} entered
              {division.competitionLocked ? " · format locked" : ""}
            </p>
          ) : null}
        </span>
        {canRemove ? (
          <Button
            aria-label={`Remove ${label}`}
            icon={<Icon name="close" size="inline" />}
            onClick={onRemove}
            size="sm"
            variant="ghost"
          >
            Remove
          </Button>
        ) : null}
      </header>
      <div className="ev-form__row">
        <Field error={errorOf("name")} label="Division name">
          <Input
            maxLength={80}
            onChange={(event) => set("name", event.currentTarget.value)}
            value={division.name}
          />
        </Field>
        <Field label="Who can enter">
          <Select
            onValueChange={(value) => value && set("gender", value as Gender)}
            options={options(GENDER_WORDS)}
            value={division.gender}
          />
        </Field>
      </div>
      <Field label="About this division" optional>
        <Input
          maxLength={1_000}
          onChange={(event) => set("description", event.currentTarget.value)}
          placeholder="Level, prizes, who it suits"
          value={division.description}
        />
      </Field>

      <div className="ev-form__row">
        <Field
          hint={
            division.competitionLocked
              ? "The draw exists, so the format stays."
              : undefined
          }
          label={kind === "league" ? "Playoff format" : "Tournament format"}
        >
          <Select
            disabled={division.competitionLocked}
            onValueChange={(value) =>
              value &&
              onChange(withFormat(division, value as CompetitionFormat))
            }
            options={options(FORMAT_WORDS)}
            value={division.format}
          />
        </Field>
        {kob ? (
          <Field label="Who registers">
            <Segmented
              disabled={division.competitionLocked}
              onValueChange={(value) =>
                onChange(withKobEntry(division, value as "individual" | "team"))
              }
              options={[
                { value: "individual", label: "Individuals" },
                { value: "team", label: "Fixed teams" },
              ]}
              value={division.kob?.entryMode ?? "individual"}
            />
          </Field>
        ) : (
          <Field
            hint={
              division.teamFormatLocked
                ? "Teams have entered, so the size stays."
                : undefined
            }
            label="Roster size"
          >
            <Select
              disabled={division.teamFormatLocked}
              onValueChange={(value) =>
                value && set("teamFormat", value as TeamFormat)
              }
              options={options(TEAM_FORMAT_WORDS).filter(
                (option) => option.value !== "solo",
              )}
              value={division.teamFormat}
            />
          </Field>
        )}
      </div>

      {kob && division.kob ? (
        <KobRounds division={division} onChange={onChange} />
      ) : (
        <div className="ev-studio__sub">
          <Switch
            checked={division.poolPlay.enabled}
            description="Teams play pools first; the best go to the bracket."
            disabled={division.competitionLocked}
            label="Start with pool play"
            onCheckedChange={(enabled) =>
              set("poolPlay", { ...division.poolPlay, enabled })
            }
          />
          {division.poolPlay.enabled ? (
            <div className="ev-form__row">
              <Field label="Teams in each pool">
                <NumberInput
                  disabled={division.competitionLocked}
                  max={64}
                  min={2}
                  onValueChange={(value) =>
                    set("poolPlay", {
                      ...division.poolPlay,
                      teamsPerPool: value ?? 2,
                    })
                  }
                  value={division.poolPlay.teamsPerPool}
                />
              </Field>
              <Field error={errorOf("pools")} label="Go through from each pool">
                <NumberInput
                  disabled={division.competitionLocked}
                  max={64}
                  min={1}
                  onValueChange={(value) =>
                    set("poolPlay", {
                      ...division.poolPlay,
                      teamsAdvancing: value ?? 1,
                    })
                  }
                  value={division.poolPlay.teamsAdvancing}
                />
              </Field>
              <Field label="Pool shape">
                <Select
                  disabled={division.competitionLocked}
                  onValueChange={(value) =>
                    value &&
                    set("poolPlay", {
                      ...division.poolPlay,
                      format: value as "full" | "olympic-crossover",
                    })
                  }
                  options={[
                    { value: "full", label: "Everyone plays everyone" },
                    { value: "olympic-crossover", label: "Olympic crossover" },
                  ]}
                  value={division.poolPlay.format}
                />
              </Field>
            </div>
          ) : null}
        </div>
      )}

      <div className="ev-form__row">
        <Field label={`Fewest ${entries} to run`}>
          <NumberInput
            max={512}
            min={1}
            onValueChange={(value) => set("minimumTeams", value ?? 1)}
            value={division.minimumTeams}
          />
        </Field>
        <Field error={errorOf("maximumTeams")} label={`Most ${entries}`}>
          <NumberInput
            max={512}
            min={1}
            onValueChange={(value) => {
              const maximumTeams = value ?? 1;
              onChange({
                ...division,
                maximumTeams,
                ...(division.kob
                  ? { kob: fitKobToField(division.kob, maximumTeams) }
                  : {}),
              });
            }}
            value={division.maximumTeams}
          />
        </Field>
        <Field label="Surface">
          <Select
            onValueChange={(value) => value && set("surface", value as Surface)}
            options={options(SURFACE_WORDS)}
            value={division.surface}
          />
        </Field>
        <Field label="Seeds come from">
          <Select
            disabled={division.competitionLocked}
            onValueChange={(value) => value && set("seeding", value as Seeding)}
            options={options(SEEDING_WORDS)}
            value={division.seeding}
          />
        </Field>
      </div>

      <div className="ev-form__row">
        <Field
          error={errorOf("fee")}
          hint={
            division.savedFeeMinor !== undefined &&
            division.feeMinor !== division.savedFeeMinor
              ? `${division.paid} paid ${division.paid === 1 ? "entry keeps" : "entries keep"} the earlier fee.`
              : "0 if it's free."
          }
          label="Entry fee"
        >
          <MoneyInput
            currency={currency}
            onValueChange={(minor) => set("feeMinor", minor)}
            value={division.feeMinor}
          />
        </Field>
        <Field label="Charged">
          <Segmented
            disabled={kob}
            onValueChange={(value) =>
              set("priceBasis", value as "per-person" | "per-team")
            }
            options={[
              { value: "per-team", label: "A team" },
              { value: "per-person", label: "A player" },
            ]}
            value={division.priceBasis}
          />
        </Field>
      </div>

      <div className="ev-studio__sub">
        <Switch
          checked={division.rating.enabled}
          label="Only players in a rating range"
          onCheckedChange={(enabled) =>
            set("rating", {
              enabled,
              minimum: division.rating.minimum ?? (enabled ? 3 : null),
              maximum: division.rating.maximum ?? (enabled ? 6 : null),
            })
          }
        />
        {division.rating.enabled ? (
          <div className="ev-form__row">
            <Field error={errorOf("rating")} label="Lowest Sand Rating">
              <NumberInput
                max={10}
                min={0}
                onValueChange={(value) =>
                  set("rating", { ...division.rating, minimum: value ?? null })
                }
                step={0.25}
                value={division.rating.minimum}
              />
            </Field>
            <Field label="Highest Sand Rating">
              <NumberInput
                max={10}
                min={0}
                onValueChange={(value) =>
                  set("rating", { ...division.rating, maximum: value ?? null })
                }
                step={0.25}
                value={division.rating.maximum}
              />
            </Field>
          </div>
        ) : null}
        <Switch
          checked={division.age.enabled}
          label="Only players in an age range"
          onCheckedChange={(enabled) =>
            set("age", {
              enabled,
              minimum: division.age.minimum ?? (enabled ? 18 : null),
              maximum: division.age.maximum ?? (enabled ? 99 : null),
            })
          }
        />
        {division.age.enabled ? (
          <div className="ev-form__row">
            <Field error={errorOf("age")} label="Youngest">
              <NumberInput
                max={120}
                min={0}
                onValueChange={(value) =>
                  set("age", { ...division.age, minimum: value ?? null })
                }
                value={division.age.minimum}
              />
            </Field>
            <Field label="Oldest">
              <NumberInput
                max={120}
                min={1}
                onValueChange={(value) =>
                  set("age", { ...division.age, maximum: value ?? null })
                }
                value={division.age.maximum}
              />
            </Field>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** KOB / QOB rounds: each round's clock or sets, pool size and who goes through. */
function KobRounds({
  division,
  onChange,
}: {
  readonly division: StudioDivision;
  readonly onChange: (next: StudioDivision) => void;
}) {
  const kob = division.kob!;
  const locked = division.competitionLocked;
  const timed = kob.entryMode === "team";
  const setKob = (next: typeof kob) =>
    onChange({ ...division, kob: fitKobToField(next, division.maximumTeams) });
  const setStage = (
    index: number,
    change: Partial<(typeof kob.stages)[number]>,
  ) =>
    setKob({
      ...kob,
      stages: kob.stages.map((stage, at) =>
        at === index ? { ...stage, ...change } : stage,
      ),
    });
  return (
    <div className="ev-studio__sub">
      <div className="ev-studio__switches">
        <Switch
          checked={kob.balanceByRating}
          disabled={locked}
          label="Balance partners by rating"
          onCheckedChange={(balanceByRating) =>
            setKob({ ...kob, balanceByRating })
          }
        />
        <Switch
          checked={kob.avoidRepeatOpponents}
          disabled={locked}
          label="Avoid repeat opponents"
          onCheckedChange={(avoidRepeatOpponents) =>
            setKob({ ...kob, avoidRepeatOpponents })
          }
        />
      </div>
      <ol aria-label={`${division.name} rounds`} className="ev-studio__rounds">
        {kob.stages.map((stage, index) => (
          <li className="ev-studio__round" key={stage.id}>
            <div className="ev-form__row">
              <Field label="Round">
                <Input
                  disabled={locked}
                  maxLength={60}
                  onChange={(event) =>
                    setStage(index, { name: event.currentTarget.value })
                  }
                  value={stage.name}
                />
              </Field>
              {timed ? (
                <Field label="Minutes on the clock">
                  <NumberInput
                    disabled={locked}
                    max={120}
                    min={1}
                    onValueChange={(value) =>
                      setStage(index, { durationMinutes: value ?? 15 })
                    }
                    value={stage.durationMinutes ?? 15}
                  />
                </Field>
              ) : (
                <>
                  <Field label="Points to win">
                    <NumberInput
                      disabled={locked}
                      max={99}
                      min={1}
                      onValueChange={(value) =>
                        setStage(index, { pointsToWin: value ?? 21 })
                      }
                      value={stage.pointsToWin}
                    />
                  </Field>
                  <Field label="Players in a pool">
                    <NumberInput
                      disabled={locked}
                      max={64}
                      min={4}
                      onValueChange={(value) =>
                        setStage(index, { poolSize: value ?? 4 })
                      }
                      value={stage.poolSize}
                    />
                  </Field>
                </>
              )}
              <Field
                label={
                  index === kob.stages.length - 1 ? "Winners" : "Go through"
                }
              >
                <NumberInput
                  disabled={locked}
                  max={512}
                  min={1}
                  onValueChange={(value) =>
                    setStage(index, { advanceCount: value ?? 1 })
                  }
                  value={stage.advanceCount}
                />
              </Field>
            </div>
            <div className="ev-studio__round-foot">
              <Checkbox
                checked={stage.carryPoints}
                disabled={locked}
                label="Points carry into the next round"
                onCheckedChange={(carryPoints) =>
                  setStage(index, { carryPoints: Boolean(carryPoints) })
                }
              />
              {kob.stages.length > 1 && !locked ? (
                <Button
                  aria-label={`Remove ${stage.name}`}
                  onClick={() =>
                    setKob({
                      ...kob,
                      stages: kob.stages.filter((_, at) => at !== index),
                    })
                  }
                  size="sm"
                  variant="ghost"
                >
                  Remove round
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {!locked ? (
        <Button
          icon={<Icon name="plus" size="inline" />}
          onClick={() =>
            setKob(addKobStage(kob, `Round ${kob.stages.length + 1}`))
          }
          size="sm"
          variant="secondary"
        >
          Add a round
        </Button>
      ) : null}
    </div>
  );
}

/* ─────────────────────── Registration and waivers ─────────────────────── */

export function RegistrationStep({
  draft,
  update,
  context,
  errorOf,
}: StepProps) {
  const rules = draft.rules;
  const setRules = (change: Partial<StudioDraft["rules"]>) =>
    update((current) => ({
      ...current,
      rules: { ...current.rules, ...change },
    }));
  const setPolicy = (id: string, change: Partial<StudioPolicy>) =>
    update((current) => ({
      ...current,
      policies: current.policies.map((policy) =>
        policy.id === id ? { ...policy, ...change } : policy,
      ),
    }));
  const setTicket = (key: string, change: Partial<StudioTicket>) =>
    update((current) => ({
      ...current,
      tickets: current.tickets.map((ticket) =>
        ticket.key === key ? { ...ticket, ...change } : ticket,
      ),
    }));
  const libraryLeft = context.waivers.filter(
    (waiver) =>
      !draft.policies.some((policy) => policy.waiverDocumentId === waiver.id),
  );
  const addPolicy = (policy: StudioPolicy) =>
    update((current) => ({
      ...current,
      policies: [...current.policies, policy],
    }));
  return (
    <div className="ev-studio__fields">
      <Group title="Registration rules">
        <div className="ev-studio__switches">
          <Switch
            checked={rules.waitlistEnabled}
            description="When a division is full, people join the line and move up as places open."
            label="Waitlist"
            onCheckedChange={(waitlistEnabled) => setRules({ waitlistEnabled })}
          />
          <Switch
            checked={rules.approvalRequired}
            description="Entries wait for you before they are confirmed."
            label="You approve each entry"
            onCheckedChange={(approvalRequired) =>
              setRules({ approvalRequired })
            }
          />
        </div>
        <div className="ev-form__row">
          <Field label="Refunds">
            <Select
              onValueChange={(value) =>
                value &&
                setRules({
                  refundPolicyMode: value as "refundable" | "non-refundable",
                })
              }
              options={[
                { value: "refundable", label: "Refund if they cancel in time" },
                { value: "non-refundable", label: "No refunds" },
              ]}
              value={rules.refundPolicyMode}
            />
          </Field>
          {rules.refundPolicyMode === "refundable" ? (
            <Field
              hint="Before it starts."
              label="Hours to cancel with a refund"
            >
              <NumberInput
                max={8_760}
                min={0}
                onValueChange={(value) =>
                  setRules({ freeCancellationHours: value ?? 0 })
                }
                value={rules.freeCancellationHours}
              />
            </Field>
          ) : null}
        </div>
        <Switch
          checked={rules.allowLateCancellation}
          description="They can still cancel after that; the money stays with the club."
          label="Allow late cancellation"
          onCheckedChange={(allowLateCancellation) =>
            setRules({ allowLateCancellation })
          }
        />
        <div className="ev-form__row">
          <Field label="Entries open, days before">
            <NumberInput
              max={730}
              min={0}
              onValueChange={(value) =>
                setRules({ bookingOpensDays: value ?? 0 })
              }
              value={rules.bookingOpensDays}
            />
          </Field>
          <Field label="Entries close, minutes before">
            <NumberInput
              max={43_200}
              min={0}
              onValueChange={(value) =>
                setRules({ bookingClosesMinutes: value ?? 0 })
              }
              value={rules.bookingClosesMinutes}
            />
          </Field>
        </div>
        <Switch
          checked={rules.autoCancelLowAttendance}
          description="Duna cancels and refunds everyone if too few enter by the deadline."
          label="Cancel if too few enter"
          onCheckedChange={(autoCancelLowAttendance) =>
            setRules({ autoCancelLowAttendance })
          }
        />
        {rules.autoCancelLowAttendance ? (
          <Field
            error={errorOf("minimumAttendance")}
            label="Fewest entries to run"
          >
            <NumberInput
              max={10_000}
              min={1}
              onValueChange={(value) =>
                setRules({ minimumAttendance: value ?? 1 })
              }
              value={rules.minimumAttendance}
            />
          </Field>
        ) : null}
      </Group>

      <Group
        description="Entrants read each waiver to the end and accept it at checkout."
        title="Waivers and policies"
      >
        {draft.policies.length === 0 ? (
          <p className="ev-quiet">No waiver yet.</p>
        ) : null}
        {draft.policies.map((policy, index) => (
          <div
            className="ev-studio__card"
            key={policy.id}
            role="group"
            aria-label={policy.title || `Waiver ${index + 1}`}
          >
            <div className="ev-form__row">
              <Field
                error={errorOf(`policies.${index}`)}
                label={
                  policy.kind === "waiver" ? "Waiver title" : "Policy title"
                }
              >
                <Input
                  disabled={Boolean(policy.waiverDocumentId)}
                  maxLength={120}
                  onChange={(event) =>
                    setPolicy(policy.id, { title: event.currentTarget.value })
                  }
                  value={policy.title}
                />
              </Field>
            </div>
            {policy.waiverDocumentId ? (
              <p className="ev-quiet">
                From your waiver library, as signed today.
              </p>
            ) : (
              <Field hint="Plain text; lists and headings work." label="Text">
                <Textarea
                  autoResize
                  maxLength={50_000}
                  onChange={(event) =>
                    setPolicy(policy.id, {
                      markdown: event.currentTarget.value,
                    })
                  }
                  rows={4}
                  value={policy.markdown}
                />
              </Field>
            )}
            <div className="ev-studio__round-foot">
              <Checkbox
                checked={policy.required}
                label="Required to enter"
                onCheckedChange={(checked) =>
                  setPolicy(policy.id, { required: Boolean(checked) })
                }
              />
              <Button
                onClick={() =>
                  update((current) => ({
                    ...current,
                    policies: current.policies.filter(
                      (candidate) => candidate.id !== policy.id,
                    ),
                  }))
                }
                size="sm"
                variant="ghost"
              >
                Remove
              </Button>
            </div>
          </div>
        ))}
        <div className="ev-actions">
          {libraryLeft.map((waiver) => (
            <Button
              key={waiver.id}
              onClick={() =>
                addPolicy({
                  id: localKey("library-waiver"),
                  kind: "waiver",
                  title: waiver.title,
                  markdown: waiver.markdown,
                  required: true,
                  requireFullScroll: true,
                  waiverDocumentId: waiver.id,
                  ...(waiver.versionId
                    ? { waiverVersionId: waiver.versionId }
                    : {}),
                  ...(waiver.contentHash
                    ? { waiverContentHash: waiver.contentHash }
                    : {}),
                })
              }
              size="sm"
              variant="secondary"
            >
              Add {waiver.title}
            </Button>
          ))}
          <Button
            onClick={() =>
              addPolicy({
                id: localKey("waiver"),
                kind: "waiver",
                title: "Participation waiver",
                markdown: "",
                required: true,
                requireFullScroll: true,
              })
            }
            size="sm"
            variant="secondary"
          >
            Write a waiver
          </Button>
          <Button
            onClick={() =>
              addPolicy({
                id: localKey("policy"),
                kind: "policy",
                title: "Event policy",
                markdown: "",
                required: true,
                requireFullScroll: false,
              })
            }
            size="sm"
            variant="ghost"
          >
            Write a policy
          </Button>
        </div>
      </Group>

      <Group
        description="Spectator, VIP or hospitality tickets, apart from entries."
        title="Tickets"
      >
        {draft.tickets.length === 0 ? (
          <p className="ev-quiet">Entries only. Tickets are optional.</p>
        ) : null}
        {draft.tickets.map((ticket, index) => (
          <div
            aria-label={ticket.name || `Ticket ${index + 1}`}
            className="ev-studio__card"
            key={ticket.key}
            role="group"
          >
            <div className="ev-form__row">
              <Field error={errorOf(`tickets.${index}.name`)} label="Ticket">
                <Input
                  maxLength={80}
                  onChange={(event) =>
                    setTicket(ticket.key, { name: event.currentTarget.value })
                  }
                  value={ticket.name}
                />
              </Field>
              <Field
                error={errorOf(`tickets.${index}.price`)}
                hint={
                  ticket.savedPriceMinor !== undefined &&
                  ticket.priceMinor !== ticket.savedPriceMinor
                    ? `${ticket.sold} sold keep the earlier price.`
                    : "0 if it's free."
                }
                label="Price"
              >
                <MoneyInput
                  currency={context.currency}
                  onValueChange={(priceMinor) =>
                    setTicket(ticket.key, { priceMinor })
                  }
                  value={ticket.priceMinor}
                />
              </Field>
              <Field hint="Empty for no limit." label="How many" optional>
                <NumberInput
                  max={1_000_000}
                  min={1}
                  onValueChange={(quantity) =>
                    setTicket(ticket.key, { quantity: quantity ?? null })
                  }
                  value={ticket.quantity}
                />
              </Field>
            </div>
            <Field label="What it includes" optional>
              <Input
                maxLength={1_000}
                onChange={(event) =>
                  setTicket(ticket.key, {
                    description: event.currentTarget.value,
                  })
                }
                value={ticket.description}
              />
            </Field>
            <div className="ev-studio__switches">
              <Checkbox
                checked={ticket.availableOnline}
                label="Sold online"
                onCheckedChange={(checked) =>
                  setTicket(ticket.key, { availableOnline: Boolean(checked) })
                }
              />
              <Checkbox
                checked={ticket.availableInPerson}
                label="Sold at the desk"
                onCheckedChange={(checked) =>
                  setTicket(ticket.key, { availableInPerson: Boolean(checked) })
                }
              />
              <Checkbox
                checked={ticket.waitlistEnabled}
                label="Waitlist when sold out"
                onCheckedChange={(checked) =>
                  setTicket(ticket.key, { waitlistEnabled: Boolean(checked) })
                }
              />
              <Checkbox
                checked={ticket.approvalRequired}
                label="You approve each order"
                onCheckedChange={(checked) =>
                  setTicket(ticket.key, { approvalRequired: Boolean(checked) })
                }
              />
            </div>
            {errorOf(`tickets.${index}.channels`) ? (
              <p className="ev-studio__error" role="alert">
                {errorOf(`tickets.${index}.channels`)}
              </p>
            ) : null}
            {!ticket.hasHistory ? (
              <Button
                onClick={() =>
                  update((current) => ({
                    ...current,
                    tickets: current.tickets.filter(
                      (candidate) => candidate.key !== ticket.key,
                    ),
                  }))
                }
                size="sm"
                variant="ghost"
              >
                Remove ticket
              </Button>
            ) : null}
          </div>
        ))}
        <Button
          icon={<Icon name="plus" size="inline" />}
          onClick={() =>
            update((current) => ({
              ...current,
              tickets: [...current.tickets, newTicket()],
            }))
          }
          size="sm"
          variant="secondary"
        >
          Add a ticket
        </Button>
      </Group>

      <Group
        description="A special guest, a clinic on the side, a partner."
        title="Extras on the page"
      >
        {draft.features.map((feature, index) => (
          <div
            aria-label={feature.title || `Extra ${index + 1}`}
            className="ev-studio__card"
            key={feature.id}
            role="group"
          >
            <div className="ev-form__row">
              <Field error={errorOf(`features.${index}`)} label="Title">
                <Input
                  maxLength={120}
                  onChange={(event) => {
                    const title = event.currentTarget.value;
                    update((current) => ({
                      ...current,
                      features: current.features.map((candidate) =>
                        candidate.id === feature.id
                          ? { ...candidate, title }
                          : candidate,
                      ),
                    }));
                  }}
                  value={feature.title}
                />
              </Field>
              {feature.kind === "guest" && context.people.length ? (
                <Field label="Who">
                  <Combobox
                    onValueChange={(personId) =>
                      update((current) => ({
                        ...current,
                        features: current.features.map((candidate) =>
                          candidate.id === feature.id
                            ? {
                                ...candidate,
                                ...(personId ? { personId } : {}),
                              }
                            : candidate,
                        ),
                      }))
                    }
                    options={context.people.map((person) => ({
                      value: person.id,
                      label: person.name,
                    }))}
                    placeholder="Find a person"
                    value={feature.personId ?? null}
                  />
                </Field>
              ) : null}
            </div>
            <Field label="Description" optional>
              <Input
                maxLength={500}
                onChange={(event) => {
                  const description = event.currentTarget.value;
                  update((current) => ({
                    ...current,
                    features: current.features.map((candidate) =>
                      candidate.id === feature.id
                        ? { ...candidate, description }
                        : candidate,
                    ),
                  }));
                }}
                value={feature.description}
              />
            </Field>
            <Button
              onClick={() =>
                update((current) => ({
                  ...current,
                  features: current.features.filter(
                    (candidate) => candidate.id !== feature.id,
                  ),
                }))
              }
              size="sm"
              variant="ghost"
            >
              Remove
            </Button>
          </div>
        ))}
        <div className="ev-actions">
          {(
            [
              ["guest", "Add a guest", "Special guest"],
              ["activity", "Add an activity", "Side activity"],
              ["sponsor", "Add a partner", "Event partner"],
            ] as const
          ).map(([kind, label, title]) => (
            <Button
              key={kind}
              onClick={() =>
                update((current) => ({
                  ...current,
                  features: [
                    ...current.features,
                    {
                      id: localKey("feature"),
                      kind,
                      title,
                      description: "",
                    },
                  ],
                }))
              }
              size="sm"
              variant="ghost"
            >
              {label}
            </Button>
          ))}
        </div>
      </Group>
    </div>
  );
}

/* ─────────────────────────────── Schedule ─────────────────────────────── */

let zoneList: readonly string[] | undefined;
function timeZones(current: string): readonly string[] {
  if (!zoneList) {
    try {
      zoneList = (
        Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
      ).supportedValuesOf?.("timeZone") ?? [current];
    } catch {
      zoneList = [current];
    }
  }
  return zoneList.includes(current) ? zoneList : [current, ...zoneList];
}

export function ScheduleStep({ draft, update, errorOf }: StepProps) {
  const zones = useMemo(() => timeZones(draft.timeZone), [draft.timeZone]);
  const set = (change: Partial<StudioDraft>) =>
    update((current) => ({ ...current, ...change }));
  const recurrence = draft.recurrence;
  const setRecurrence = (change: Partial<StudioDraft["recurrence"]>) =>
    update((current) => ({
      ...current,
      recurrence: { ...current.recurrence, ...change },
    }));
  return (
    <div className="ev-studio__fields">
      <Group
        description={`Times are the place's own (${draft.timeZone.replaceAll("_", " ")}).`}
        title={draft.kind === "league" ? "The season" : "The day"}
      >
        <div className="ev-form__row">
          <Field error={errorOf("startsAt")} label="Starts">
            <Input
              onChange={(event) => set({ startsAt: event.currentTarget.value })}
              type="datetime-local"
              value={draft.startsAt}
            />
          </Field>
          <Field error={errorOf("endsAt")} label="Ends">
            <Input
              onChange={(event) => set({ endsAt: event.currentTarget.value })}
              type="datetime-local"
              value={draft.endsAt}
            />
          </Field>
        </div>
        <Field
          error={errorOf("registrationClosesAt")}
          hint="Leave empty to keep entries open until it starts. Closing them is when seeds are set."
          label="Entries close"
          optional
        >
          <Input
            onChange={(event) =>
              set({ registrationClosesAt: event.currentTarget.value })
            }
            type="datetime-local"
            value={draft.registrationClosesAt}
          />
        </Field>
        <Field label="Time zone">
          <Combobox
            onValueChange={(value) => value && set({ timeZone: value })}
            options={zones.map((zone) => ({
              value: zone,
              label: zone.replaceAll("_", " "),
            }))}
            value={draft.timeZone}
          />
        </Field>
      </Group>
      {draft.kind === "league" ? (
        <Group title="League nights">
          <Field label="How often">
            <Segmented
              onValueChange={(value) =>
                setRecurrence({ interval: value as "weekly" | "biweekly" })
              }
              options={[
                { value: "weekly", label: "Every week" },
                { value: "biweekly", label: "Every other week" },
              ]}
              value={recurrence.interval}
            />
          </Field>
          {errorOf("recurrence") ? (
            <p className="ev-studio__error" role="alert">
              {errorOf("recurrence")}
            </p>
          ) : null}
          <ul aria-label="Days of the week" className="ev-studio__days">
            {WEEKDAYS.map((day) => {
              const entry = recurrence.days.find(
                (candidate) => candidate.day === day,
              );
              return (
                <li key={day}>
                  <Checkbox
                    checked={Boolean(entry)}
                    label={dayWord(day)}
                    onCheckedChange={(checked) =>
                      setRecurrence({
                        days: checked
                          ? [
                              ...recurrence.days,
                              { day, startsAt: "18:00", endsAt: "21:00" },
                            ].sort(
                              (a, b) =>
                                WEEKDAYS.indexOf(a.day) -
                                WEEKDAYS.indexOf(b.day),
                            )
                          : recurrence.days.filter(
                              (candidate) => candidate.day !== day,
                            ),
                      })
                    }
                  />
                  {entry ? (
                    <span className="ev-studio__times">
                      <Field
                        error={errorOf(`recurrence.${day}`)}
                        label={`${dayWord(day)} from`}
                      >
                        <Input
                          onChange={(event) => {
                            const startsAt = event.currentTarget.value;
                            setRecurrence({
                              days: recurrence.days.map((candidate) =>
                                candidate.day === day
                                  ? { ...candidate, startsAt }
                                  : candidate,
                              ),
                            });
                          }}
                          type="time"
                          value={entry.startsAt}
                        />
                      </Field>
                      <Field label={`${dayWord(day)} to`}>
                        <Input
                          onChange={(event) => {
                            const endsAt = event.currentTarget.value;
                            setRecurrence({
                              days: recurrence.days.map((candidate) =>
                                candidate.day === day
                                  ? { ...candidate, endsAt }
                                  : candidate,
                              ),
                            });
                          }}
                          type="time"
                          value={entry.endsAt}
                        />
                      </Field>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="ev-studio__switches">
            <Switch
              checked={recurrence.substitutesAllowed}
              label="Teams can bring a substitute"
              onCheckedChange={(substitutesAllowed) =>
                setRecurrence({ substitutesAllowed })
              }
            />
            {recurrence.substitutesAllowed ? (
              <Switch
                checked={recurrence.substituteApprovalRequired}
                label="You approve substitutes"
                onCheckedChange={(substituteApprovalRequired) =>
                  setRecurrence({ substituteApprovalRequired })
                }
              />
            ) : null}
          </div>
          <Field label="Teams are made">
            <Select
              onValueChange={(value) =>
                value &&
                setRecurrence({
                  teamAssignment: value as
                    "signup" | "rating-balanced" | "manual",
                })
              }
              options={[
                { value: "signup", label: "As players sign up together" },
                { value: "rating-balanced", label: "Balanced by rating" },
                { value: "manual", label: "By you" },
              ]}
              value={recurrence.teamAssignment}
            />
          </Field>
        </Group>
      ) : null}
    </div>
  );
}
