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
  Notice,
  NumberInput,
  Switch,
} from "@duna/ui/tideline";
import { upload } from "@vercel/blob/client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createEventMediaPath, optimizeImageUpload } from "@/lib/media-storage";
import type { StudioContext } from "./events-data";
import type { Prizes } from "./live-words";
import {
  addKobStage,
  fitKobToField,
  localKey,
  type StudioDivision,
  type StudioDraft,
} from "./studio-model";

/**
 * Parts the setup's steps share (H-LIVE): a titled group, a spot a fix-it
 * action can focus, the address search, the cover picker, the extras on
 * the public page and the King / Queen of the Beach rounds.
 */
export interface StepProps {
  readonly draft: StudioDraft;
  readonly update: (change: (draft: StudioDraft) => StudioDraft) => void;
  readonly context: StudioContext;
  /** The error for a field, once the person tried to move on. */
  readonly errorOf: (field: string) => string | undefined;
  /** What Duna Live holds for this event (memberships, saved prize tables). */
  readonly liveInfo: StudioLiveInfo;
}

/**
 * What the setup knows from Duna Live. `unsaved`: the event is not saved
 * to Duna yet, so there is nothing to read; what the person sets is kept
 * with the draft and sent when it is saved.
 */
export interface StudioLiveInfo {
  readonly state: "unsaved" | "loading" | "ready" | "failed";
  readonly memberships: readonly {
    readonly id: string;
    readonly name: string;
  }[];
  /** The saved event's prize tables and total, as the server answers them. */
  readonly prizes?: Prizes;
  readonly message?: string;
  readonly reference?: string;
  /** What the last save could not store, in words. */
  readonly unsaved: readonly string[];
  readonly retry: () => void;
}

export const options = <Value extends string>(
  words: Readonly<Record<Value, string>>,
) =>
  (Object.keys(words) as Value[]).map((value) => ({
    value,
    label: words[value],
  }));

/**
 * Marks where a field lives, so "fix it" on the readiness page can scroll
 * to it and focus its control. Adds no box of its own.
 */
export function Spot({
  field,
  children,
}: {
  readonly field: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="ev-studio__spot" data-field={field}>
      {children}
    </div>
  );
}

export function Group({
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

interface PlaceChoice {
  readonly address: string;
  readonly name: string;
  readonly placeId?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly timeZone?: string;
}

/** An address with suggestions from the place search, when it is set up. */
export function AddressSearch({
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
export function CoverPicker({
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

/** KOB / QOB rounds: each round's clock or sets, pool size and who goes through. */
export function KobRounds({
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

/** Extras on the public page: a special guest, a side activity, a partner. */
export function Extras({ draft, update, context, errorOf }: StepProps) {
  return (
    <Group
      description="A special guest, a clinic on the side, a partner."
      title="Extras on the page"
    >
      {draft.features.map((feature, index) => (
        <div
          aria-label={feature.title || `Extra ${index + 1}`}
          className="ev-studio__card"
          data-field={`features.${index}`}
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
  );
}
