"use client";

import type { VenueLayout, VenueLayoutWorkspace } from "@duna/api";
import { COURT_SURFACE_OPTIONS, type CourtSurface } from "@duna/core";
import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Icon,
  IconButton,
  Input,
  Notice,
  NumberInput,
  Select,
  Switch,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import {
  VENUE_LAYOUT_TEMPLATES,
  type VenueLayoutTemplate,
} from "@/lib/venue-layout-geometry";
import { bookingAudiences } from "../court-model";
import { unwrap } from "../setup-result";
import {
  createCourtFromLayoutAction,
  type CourtFromLayoutInput,
} from "./layout-actions";
import {
  assetWords,
  canTurn,
  isTicketed,
  kindLabel,
  SPACE_PRESETS,
  type Frame,
  type LayoutAsset,
} from "./layout-model";

type Venue = VenueLayoutWorkspace["venue"];
type Court = Venue["courts"][number];
type LayoutEvent = VenueLayoutWorkspace["events"][number];

const surfaceLabel = (surface: string): string =>
  COURT_SURFACE_OPTIONS.find((option) => option.id === surface)?.label ??
  surface;

// ── Everything on the layout, as a list ──────────────────────────────────────

/**
 * Every element by name: the way to find and select one without the
 * drawing, and where a court that is not on the map yet is put on it.
 */
export function ElementList({
  assets,
  courts,
  selectedId,
  readOnly,
  liveByCourt,
  onSelect,
  onPlaceCourt,
}: {
  readonly assets: readonly LayoutAsset[];
  readonly courts: readonly Court[];
  readonly selectedId?: string;
  readonly readOnly: boolean;
  readonly liveByCourt: Readonly<Record<string, string>>;
  readonly onSelect: (assetId: string) => void;
  readonly onPlaceCourt: (court: Court) => void;
}) {
  const placed = new Set(assets.flatMap((asset) => asset.courtId ?? []));
  const missing = courts.filter((court) => !placed.has(court.id));
  return (
    <div className="lay-list">
      {assets.length === 0 ? (
        <p className="lay-quiet">
          Nothing is on this layout yet.
          {readOnly ? "" : " Add a court or a space to begin."}
        </p>
      ) : (
        <ul aria-label="On this layout" className="lay-list__items">
          {assets.map((asset) => {
            const live = asset.courtId ? liveByCourt[asset.courtId] : undefined;
            return (
              <li key={asset.id}>
                <button
                  aria-pressed={asset.id === selectedId}
                  className="lay-list__row"
                  onClick={() => onSelect(asset.id)}
                  type="button"
                >
                  <span
                    aria-hidden="true"
                    className={`lay-swatch lay-swatch--${asset.appearance.palette}`}
                  />
                  <span className="lay-list__words">
                    <strong>{asset.label}</strong>
                    <span className="lay-quiet">{assetWords(asset)}</span>
                    {live ? (
                      <span className="lay-quiet">In play now: {live}</span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {missing.length > 0 ? (
        <section aria-label="Courts not on this layout" className="lay-missing">
          <h3 className="lay-sub">Not on the map yet</h3>
          <ul className="lay-list__items">
            {missing.map((court) => (
              <li className="lay-missing__row" key={court.id}>
                <span className="lay-list__words">
                  <strong>{court.name}</strong>
                  <span className="lay-quiet">
                    {surfaceLabel(court.surface)} court
                  </span>
                </span>
                {readOnly ? null : (
                  <Button
                    onClick={() => onPlaceCourt(court)}
                    size="sm"
                    variant="secondary"
                  >
                    Put {court.name} on the map
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

// ── The selected element ─────────────────────────────────────────────────────

/** The selected element's name, number, size, place, turn and rules. */
export function Inspector({
  asset,
  frame,
  venue,
  event,
  live,
  readOnly,
  onChange,
  onRemove,
}: {
  readonly asset: LayoutAsset;
  readonly frame: Frame;
  readonly venue: Venue;
  /** The event this layout is for, when it is an event's own map. */
  readonly event?: LayoutEvent;
  readonly live?: string;
  readonly readOnly: boolean;
  /**
   * `typing` names a text field being typed in: a run of keystrokes in one
   * field is one step to undo.
   */
  readonly onChange: (asset: LayoutAsset, typing?: string) => void;
  readonly onRemove: () => void;
}) {
  const fixed = readOnly || asset.locked;
  const geometry = asset.geometry;
  const at = frame.place(geometry);
  const court = asset.courtId
    ? venue.courts.find((item) => item.id === asset.courtId)
    : undefined;
  const size = (updates: Record<string, number>) =>
    onChange({
      ...asset,
      geometry: { ...geometry, ...updates } as typeof geometry,
    });
  const move = (dx: number, dy: number) =>
    onChange({ ...asset, geometry: frame.moveBy(geometry, dx, dy) });
  const turn = (angle: number) =>
    onChange({ ...asset, geometry: frame.turnTo(geometry, angle) });
  const number = (value: number | null, fallback: number) =>
    value !== null && Number.isFinite(value) && value > 0 ? value : fallback;
  return (
    <div className="lay-inspect">
      <header className="lay-inspect__head">
        <span
          aria-hidden="true"
          className={`lay-swatch lay-swatch--${asset.appearance.palette}`}
        />
        <div>
          <h3 className="lay-inspect__title">{asset.label}</h3>
          <p className="lay-quiet">{kindLabel(asset.kind)}</p>
        </div>
      </header>
      {live ? (
        <Notice tone="info" title="In play now">
          {live}
        </Notice>
      ) : null}
      {asset.locked && !readOnly ? (
        <p className="lay-quiet">
          Locked: unlock it below to move or change it.
        </p>
      ) : null}

      <fieldset className="lay-fields" disabled={fixed}>
        <legend className="lay-sub">Name and number</legend>
        <Field label="Name">
          <Input
            disabled={fixed}
            maxLength={120}
            onChange={(event) =>
              onChange({ ...asset, label: event.currentTarget.value }, "label")
            }
            value={asset.label}
          />
        </Field>
        <div className="lay-pair">
          <Field
            hint={
              asset.kind === "court" ? "Shown large on the map" : "A short code"
            }
            label="Number or code"
            optional
          >
            <Input
              disabled={fixed}
              maxLength={48}
              onChange={(event) =>
                onChange(
                  {
                    ...asset,
                    identifierCode: event.currentTarget.value || undefined,
                  },
                  "code",
                )
              }
              placeholder={asset.kind === "court" ? "3" : "VIP1"}
              value={asset.identifierCode ?? ""}
            />
          </Field>
          <Field label="Capacity" optional>
            <NumberInput
              disabled={fixed}
              min={1}
              onValueChange={(next) =>
                onChange({
                  ...asset,
                  capacity: next && next > 0 ? Math.round(next) : undefined,
                })
              }
              value={asset.capacity ?? null}
            />
          </Field>
        </div>
        {asset.kind !== "court" ? (
          <Switch
            checked={isTicketed(asset)}
            description="Its capacity is the suggested ticket limit."
            disabled={fixed}
            label="A ticketed space"
            onCheckedChange={(checked) =>
              onChange({
                ...asset,
                kind: checked ? "ticketed-space" : "shape",
                appearance: {
                  ...asset.appearance,
                  palette: checked ? "ticketed" : "neutral",
                },
              })
            }
          />
        ) : null}
        {isTicketed(asset) && event?.ticketTypes.length ? (
          <Field label="Ticket it is sold with">
            <Select
              disabled={fixed}
              onValueChange={(next) =>
                onChange({ ...asset, ticketTypeId: next || undefined })
              }
              options={[
                { value: "", label: "None: capacity is a suggestion" },
                ...event.ticketTypes.map((ticket) => ({
                  value: ticket.id,
                  label: `${ticket.name}${ticket.quantity ? ` · ${ticket.quantity} on sale` : ""}`,
                })),
              ]}
              value={asset.ticketTypeId ?? ""}
            />
          </Field>
        ) : null}
      </fieldset>

      {court ? (
        <div className="lay-fields">
          <h4 className="lay-sub">The court</h4>
          <p className="lay-facts">
            <Chip kind="taxonomy">{surfaceLabel(court.surface)}</Chip>
            <Chip kind="taxonomy">{court.lit ? "Lit" : "Not lit"}</Chip>
            <Chip kind="taxonomy">Holds {court.capacity}</Chip>
          </p>
          <Button
            href={hqHref("placeCourt", {
              venueId: venue.id,
              courtId: court.id,
            })}
            size="sm"
            variant="secondary"
          >
            Open the court&apos;s settings
          </Button>
          <p className="lay-quiet">
            Its surface, lights, hours and price are changed there.
          </p>
        </div>
      ) : null}

      <fieldset className="lay-fields" disabled={fixed}>
        <legend className="lay-sub">Size</legend>
        {geometry.coordinateSpace === "geo" ? (
          geometry.shape === "circle" ? (
            <Field label="Across, in metres">
              <NumberInput
                disabled={fixed}
                min={0.5}
                onValueChange={(next) => {
                  const across = number(next, geometry.widthMeters);
                  size({
                    widthMeters: across,
                    heightMeters: across,
                    radiusMeters: across / 2,
                  });
                }}
                step={0.1}
                value={(geometry.radiusMeters ?? geometry.widthMeters / 2) * 2}
              />
            </Field>
          ) : (
            <div className="lay-pair">
              <Field label="Width, in metres">
                <NumberInput
                  disabled={fixed || geometry.shape === "polygon"}
                  min={0.5}
                  onValueChange={(next) =>
                    size({ widthMeters: number(next, geometry.widthMeters) })
                  }
                  step={0.1}
                  value={geometry.widthMeters}
                />
              </Field>
              <Field label="Length, in metres">
                <NumberInput
                  disabled={fixed || geometry.shape === "polygon"}
                  min={0.5}
                  onValueChange={(next) =>
                    size({ heightMeters: number(next, geometry.heightMeters) })
                  }
                  step={0.1}
                  value={geometry.heightMeters}
                />
              </Field>
            </div>
          )
        ) : (
          <div className="lay-pair">
            <Field label="Width, % of the plan">
              <NumberInput
                disabled={fixed || geometry.shape === "polygon"}
                max={100}
                min={1}
                onValueChange={(next) => {
                  const width = number(next, geometry.width * 100) / 100;
                  size(
                    geometry.shape === "circle"
                      ? { width, radius: Math.min(0.5, width / 2) }
                      : { width },
                  );
                }}
                value={Math.round(geometry.width * 100)}
              />
            </Field>
            {geometry.shape === "circle" ? null : (
              <Field label="Length, % of the plan">
                <NumberInput
                  disabled={fixed || geometry.shape === "polygon"}
                  max={100}
                  min={1}
                  onValueChange={(next) =>
                    size({
                      height: number(next, geometry.height * 100) / 100,
                    })
                  }
                  value={Math.round(geometry.height * 100)}
                />
              </Field>
            )}
          </div>
        )}
        {geometry.coordinateSpace === "geo" ? (
          <Field
            hint="Clear ground kept around it, drawn as a lighter edge"
            label="Safety zone, in metres"
          >
            <NumberInput
              disabled={fixed}
              max={250}
              min={0}
              onValueChange={(next) =>
                size({ bufferMeters: Math.max(0, next ?? 0) })
              }
              step={0.5}
              value={geometry.bufferMeters}
            />
          </Field>
        ) : null}
      </fieldset>

      <fieldset className="lay-fields" disabled={fixed}>
        <legend className="lay-sub">Place and turn</legend>
        <p className="lay-quiet">
          Drag it on the map, or use these. On the map the arrow keys move it
          (Shift for bigger steps) and [ and ] turn it.
        </p>
        <div className="lay-move">
          <div aria-label="Move" className="lay-move__pad" role="group">
            <IconButton
              className="lay-move__up"
              disabled={fixed}
              label={`Move ${asset.label} up`}
              onClick={() => move(0, -frame.step.large)}
              variant="outline"
            >
              <Icon name="chevron-down" />
            </IconButton>
            <IconButton
              className="lay-move__left"
              disabled={fixed}
              label={`Move ${asset.label} left`}
              onClick={() => move(-frame.step.large, 0)}
              variant="outline"
            >
              <Icon name="chevron-left" />
            </IconButton>
            <IconButton
              className="lay-move__right"
              disabled={fixed}
              label={`Move ${asset.label} right`}
              onClick={() => move(frame.step.large, 0)}
              variant="outline"
            >
              <Icon name="chevron-right" />
            </IconButton>
            <IconButton
              className="lay-move__down"
              disabled={fixed}
              label={`Move ${asset.label} down`}
              onClick={() => move(0, frame.step.large)}
              variant="outline"
            >
              <Icon name="chevron-down" />
            </IconButton>
          </div>
          {canTurn(asset) ? (
            <div className="lay-turn">
              <Field hint="Clockwise, as drawn" label="Turned, in degrees">
                <NumberInput
                  disabled={fixed}
                  max={180}
                  min={-180}
                  onValueChange={(next) => turn(next ?? 0)}
                  step={1}
                  value={at.angle}
                />
              </Field>
              <div className="lay-turn__quick">
                <Button
                  disabled={fixed}
                  onClick={() => turn(at.angle - 15)}
                  size="sm"
                  variant="secondary"
                >
                  Turn left 15°
                </Button>
                <Button
                  disabled={fixed}
                  onClick={() => turn(at.angle + 15)}
                  size="sm"
                  variant="secondary"
                >
                  Turn right 15°
                </Button>
                <Button
                  disabled={fixed}
                  onClick={() => turn(at.angle + 90)}
                  size="sm"
                  variant="secondary"
                >
                  Quarter turn
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </fieldset>

      {asset.kind === "court" && event ? (
        <fieldset className="lay-fields" disabled={fixed}>
          <legend className="lay-sub">Which divisions play here first</legend>
          <p className="lay-quiet">
            A lower number gets this court first. “When free” lets another
            division use it once the first is done.
          </p>
          <ul className="lay-priorities">
            {event.divisions.map((division) => {
              const priority = asset.divisionPriorities.find(
                (item) => item.divisionId === division.id,
              );
              const others = asset.divisionPriorities.filter(
                (item) => item.divisionId !== division.id,
              );
              const patch = (
                updates: Partial<(typeof asset.divisionPriorities)[number]>,
              ) =>
                priority &&
                onChange({
                  ...asset,
                  divisionPriorities: [...others, { ...priority, ...updates }],
                });
              return (
                <li className="lay-priority" key={division.id}>
                  <Field
                    hint={
                      division.maximumTeams
                        ? `Up to ${division.maximumTeams} teams`
                        : undefined
                    }
                    label={`${division.name}: order`}
                    optional
                  >
                    <NumberInput
                      disabled={fixed}
                      max={100}
                      min={1}
                      onValueChange={(next) =>
                        onChange({
                          ...asset,
                          divisionPriorities:
                            next && next >= 1
                              ? [
                                  ...others,
                                  {
                                    divisionId: division.id,
                                    priority: Math.round(next),
                                    startsHere: priority?.startsHere ?? false,
                                    allowWhenFree:
                                      priority?.allowWhenFree ?? true,
                                  },
                                ]
                              : others,
                        })
                      }
                      value={priority?.priority ?? null}
                    />
                  </Field>
                  <Checkbox
                    checked={priority?.startsHere ?? false}
                    disabled={fixed || !priority}
                    label={`${division.name} starts here`}
                    onCheckedChange={(checked) =>
                      patch({ startsHere: Boolean(checked) })
                    }
                  />
                  <Checkbox
                    checked={priority?.allowWhenFree ?? false}
                    disabled={fixed || !priority}
                    label={`Others may use it when ${division.name} is done`}
                    onCheckedChange={(checked) =>
                      patch({ allowWhenFree: Boolean(checked) })
                    }
                  />
                </li>
              );
            })}
          </ul>
        </fieldset>
      ) : null}

      {readOnly ? null : (
        <div className="lay-fields">
          <Switch
            checked={asset.locked}
            description="A locked element can't be moved or changed by accident."
            label="Locked"
            onCheckedChange={(checked) =>
              onChange({ ...asset, locked: checked })
            }
          />
          <Button onClick={onRemove} variant="secondary">
            <Icon name="delete" /> Take {asset.label} off this draft
          </Button>
          <p className="lay-quiet">
            {asset.courtId
              ? "The court itself stays at the place; only its spot on this draft goes. Undo brings it back."
              : "Undo brings it back."}
          </p>
        </div>
      )}
    </div>
  );
}

// ── Adding ───────────────────────────────────────────────────────────────────

/** "Add to the layout": the place's own courts, a new court, or a space. */
export function AddDialog({
  open,
  onOpenChange,
  courts,
  assets,
  onPlaceCourt,
  onSelect,
  onNewCourt,
  onAddSpace,
  onAddTable,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly courts: readonly Court[];
  readonly assets: readonly LayoutAsset[];
  readonly onPlaceCourt: (court: Court) => void;
  readonly onSelect: (assetId: string) => void;
  readonly onNewCourt: (template: VenueLayoutTemplate) => void;
  readonly onAddSpace: (preset: (typeof SPACE_PRESETS)[number]) => void;
  readonly onAddTable: (template: VenueLayoutTemplate) => void;
}) {
  const placed = new Map(
    assets.flatMap((asset) =>
      asset.courtId ? ([[asset.courtId, asset.id]] as const) : [],
    ),
  );
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="lay-add"
        description="It lands in the middle of the map. Drag it into place, then save the draft."
        title="Add to the layout"
      >
        <section aria-labelledby="lay-add-courts" className="lay-add__group">
          <h3 className="lay-sub" id="lay-add-courts">
            Your courts
          </h3>
          {courts.length === 0 ? (
            <p className="lay-quiet">
              This place has no courts yet. Create one below.
            </p>
          ) : (
            <ul className="lay-add__list">
              {courts.map((court) => {
                const assetId = placed.get(court.id);
                return (
                  <li key={court.id}>
                    <button
                      className="lay-add__item"
                      onClick={() =>
                        assetId ? onSelect(assetId) : onPlaceCourt(court)
                      }
                      type="button"
                    >
                      <Icon name={assetId ? "check" : "court"} />
                      <span className="lay-list__words">
                        <strong>{court.name}</strong>
                        <span className="lay-quiet">
                          {assetId
                            ? "On the map: select it"
                            : `${surfaceLabel(court.surface)} court: put it on the map`}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section aria-labelledby="lay-add-new" className="lay-add__group">
          <h3 className="lay-sub" id="lay-add-new">
            A new court
          </h3>
          <p className="lay-quiet">
            Creates a real court at this place and puts it on the map.
          </p>
          <ul className="lay-add__list">
            {VENUE_LAYOUT_TEMPLATES.filter(
              (template) => template.category === "court",
            ).map((template) => (
              <li key={template.key}>
                <button
                  className="lay-add__item"
                  onClick={() => onNewCourt(template)}
                  type="button"
                >
                  <Icon name="plus" />
                  <span className="lay-list__words">
                    <strong>{template.label}</strong>
                    <span className="lay-quiet">{template.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="lay-add-spaces" className="lay-add__group">
          <h3 className="lay-sub" id="lay-add-spaces">
            Spaces and amenities
          </h3>
          <ul className="lay-add__list">
            {SPACE_PRESETS.map((preset) => (
              <li key={preset.key}>
                <button
                  className="lay-add__item"
                  onClick={() => onAddSpace(preset)}
                  type="button"
                >
                  <Icon name="plus" />
                  <span className="lay-list__words">
                    <strong>{preset.label}</strong>
                    <span className="lay-quiet">{preset.detail}</span>
                  </span>
                </button>
              </li>
            ))}
            {VENUE_LAYOUT_TEMPLATES.filter(
              (template) => template.category === "table",
            ).map((template) => (
              <li key={template.key}>
                <button
                  className="lay-add__item"
                  onClick={() => onAddTable(template)}
                  type="button"
                >
                  <Icon name="plus" />
                  <span className="lay-list__words">
                    <strong>{template.label}</strong>
                    <span className="lay-quiet">{template.detail}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <DialogActions>
          <DialogClose>Close</DialogClose>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}

// ── A new court from the layout ──────────────────────────────────────────────

export interface CourtDraft {
  readonly assetId: string;
  readonly template: VenueLayoutTemplate;
  readonly geometry: CourtFromLayoutInput["geometry"];
  readonly suggestedName?: string;
}

/**
 * Creates a real court at the place and puts it on the draft. The draft is
 * saved first when it has unsaved changes, so nothing on it is lost.
 */
export function CourtDialog({
  draft,
  layout,
  venue,
  membershipConfigured,
  unsaved,
  saveDraft,
  onClose,
  onCreated,
}: {
  readonly draft: CourtDraft | undefined;
  readonly layout: VenueLayout;
  readonly venue: Venue;
  readonly membershipConfigured: boolean;
  /** The draft has changes that are not saved yet. */
  readonly unsaved: boolean;
  /** Saves the draft; rejects with the failure when it could not. */
  readonly saveDraft: () => Promise<void>;
  readonly onClose: () => void;
  readonly onCreated: () => void;
}) {
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={draft !== undefined}
    >
      {draft ? (
        <CourtForm
          draft={draft}
          key={draft.assetId}
          layout={layout}
          membershipConfigured={membershipConfigured}
          onCreated={onCreated}
          saveDraft={saveDraft}
          unsaved={unsaved}
          venue={venue}
        />
      ) : null}
    </Dialog>
  );
}

function CourtForm({
  draft,
  layout,
  venue,
  membershipConfigured,
  unsaved,
  saveDraft,
  onCreated,
}: {
  readonly draft: CourtDraft;
  readonly layout: VenueLayout;
  readonly venue: Venue;
  readonly membershipConfigured: boolean;
  readonly unsaved: boolean;
  readonly saveDraft: () => Promise<void>;
  readonly onCreated: () => void;
}) {
  const [name, setName] = useState(
    draft.suggestedName ?? `Court ${venue.courts.length + 1}`,
  );
  const [code, setCode] = useState(String(venue.courts.length + 1));
  const [surface, setSurface] = useState<CourtSurface>("sand");
  const [capacity, setCapacity] = useState(12);
  const [policy, setPolicy] =
    useState<CourtFromLayoutInput["bookingPolicy"]>("public");
  const [tried, setTried] = useState(false);
  const create = useAction(
    async ({ idempotencyKey }) => {
      if (unsaved) await saveDraft();
      return unwrap(
        await createCourtFromLayoutAction(
          {
            layoutId: layout.id,
            assetId: draft.assetId,
            name: name.trim(),
            identifierCode: code.trim() || undefined,
            surface,
            capacity,
            bookingPolicy: policy,
            templateKey: draft.template.key,
            geometry: draft.geometry,
          },
          idempotencyKey,
        ),
      );
    },
    {
      messages: {
        success: `${name.trim()} is a court at ${venue.name} and on this draft`,
        error: "The court wasn't created. Your details are still here.",
      },
      report: (error) =>
        void report(error, { event: "hq.layout.court_create_failed" }),
      onSuccess: onCreated,
    },
  );
  const missing = !name.trim() || capacity < 1;
  return (
    <DialogContent
      description={`${draft.template.label}: ${draft.template.detail}. It is a real court at ${venue.name}; set its hours and price next, on the court.`}
      title="Create a court"
    >
      <form
        className="lay-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (!missing) void create.run();
        }}
      >
        <Field
          error={tried && !name.trim() ? "Give the court a name." : undefined}
          label="Name"
        >
          <Input
            maxLength={100}
            onChange={(event) => setName(event.currentTarget.value)}
            value={name}
          />
        </Field>
        <div className="lay-pair">
          <Field hint="Shown large on the map" label="Number" optional>
            <Input
              maxLength={48}
              onChange={(event) => setCode(event.currentTarget.value)}
              value={code}
            />
          </Field>
          <Field label="Surface">
            <Select
              onValueChange={(next) =>
                setSurface((next ?? "sand") as CourtSurface)
              }
              options={COURT_SURFACE_OPTIONS.map((option) => ({
                value: option.id,
                label: option.label,
              }))}
              value={surface}
            />
          </Field>
        </div>
        <div className="lay-pair">
          <Field hint="Players at once, comfortably" label="Capacity">
            <NumberInput
              min={1}
              onValueChange={(next) => setCapacity(Number(next ?? 1))}
              value={capacity}
            />
          </Field>
          <Field
            hint={
              membershipConfigured
                ? undefined
                : "Members-only booking needs a published membership."
            }
            label="Who can book it"
          >
            <Select
              onValueChange={(next) =>
                setPolicy(
                  (next ?? "public") as CourtFromLayoutInput["bookingPolicy"],
                )
              }
              options={bookingAudiences.map((audience) => ({
                value: audience.value,
                label: audience.label,
                disabled:
                  !membershipConfigured &&
                  (audience.value === "members" || audience.value === "tiers"),
              }))}
              value={policy}
            />
          </Field>
        </div>
        {unsaved ? (
          <Notice tone="info">
            Your unsaved changes to this draft are saved first.
          </Notice>
        ) : null}
        <DialogActions>
          <DialogClose>Not now</DialogClose>
          <Button loading={create.pending} type="submit" variant="primary">
            {unsaved
              ? "Save the draft and create the court"
              : "Create the court"}
          </Button>
        </DialogActions>
      </form>
    </DialogContent>
  );
}
