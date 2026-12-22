"use client";

import type {
  VenueLayout,
  VenueLayoutCourtAssignmentPlan,
  VenueLayoutWorkspace,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  ErrorState,
  Field,
  Icon,
  Input,
  Notice,
  NumberInput,
  Select,
  Switch,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { upload } from "@vercel/blob/client";
import { useState, type ReactNode } from "react";
import type { FloorplanAnalysisProposal } from "@/lib/floorplan-analysis";
import { createVenueMediaPath, optimizeImageUpload } from "@/lib/media-storage";
import { SetupNeeded } from "@/components/shell/setup-needed";
import { unwrap } from "../setup-result";
import {
  applyCourtAssignmentsAction,
  createLayoutAction,
  deleteLayoutDraftAction,
  previewCourtAssignmentsAction,
  publishLayoutAction,
  saveLayoutEventSettingsAction,
  unpublishLayoutAction,
} from "./layout-actions";
import {
  changeLines,
  changesAgainst,
  countsOf,
  plural,
  publishBlocker,
  statusWords,
  visitorsSee,
  type LayoutDoc,
} from "./layout-model";

type Venue = VenueLayoutWorkspace["venue"];
type LayoutEvent = VenueLayoutWorkspace["events"][number];

const failed = (event: string) => (error: unknown) =>
  void report(error, { event });

// ── Review and publish ───────────────────────────────────────────────────────

/**
 * What visitors see now, what publishing changes, a look at the map as they
 * will see it, and the one deliberate step that publishes it. Taking a
 * version back and deleting a draft are here too, each behind its own
 * question.
 */
export function PublishDialog({
  open,
  onOpenChange,
  layout,
  doc,
  dirty,
  live,
  venue,
  event,
  preview,
  onAdd,
  onSave,
  saving,
  onDone,
  onDeleted,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly layout: VenueLayout;
  readonly doc: LayoutDoc;
  readonly dirty: boolean;
  /** The version visitors get today, if any. */
  readonly live?: VenueLayout;
  readonly venue: Venue;
  readonly event?: LayoutEvent;
  /** The map as visitors will see it. */
  readonly preview: ReactNode;
  readonly onAdd: () => void;
  readonly onSave: () => void;
  readonly saving: boolean;
  readonly onDone: () => void;
  readonly onDeleted: () => void;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const counts = countsOf(doc.assets);
  const blocker = publishBlocker(layout, doc, dirty);
  const isLive = live?.id === layout.id;
  const changes =
    live && !isLive ? changeLines(changesAgainst(live.assets, doc.assets)) : [];
  const where = event
    ? `the map for ${event.title}. ${venue.name}'s usual map stays as it is`
    : `${venue.name}'s page, its booking pages and the event-day court map`;

  const publish = (makePrimary: boolean) =>
    void inline
      .run({
        tier: "confirm",
        title:
          layout.status === "draft"
            ? "Publish this map for visitors?"
            : `Make version ${layout.version} the map visitors see?`,
        description: `Visitors see version ${layout.version}, ${doc.name} (${plural(counts.courts, "court")} and ${plural(counts.spaces, "other space")}), on ${where}.`,
        affected: `Nobody is sent a message. It shows at once${live && !isLive ? ` in place of version ${live.version}` : ""}. Prices, hours and bookings do not change. The published version can't be edited: later changes are made in a new draft.`,
        verb:
          layout.status === "draft" ? "Publish the map" : "Show this version",
        cancelLabel: "Not yet",
        agentConfirm: `Publishes layout version ${layout.version} of ${venue.name} for visitors`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await publishLayoutAction({
              layoutId: layout.id,
              makePrimary,
              idempotencyKey,
            }),
          ),
        success: `Version ${layout.version} is what visitors see`,
        report: failed("hq.layout.publish_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") onDone();
      });

  const unpublish = () =>
    void inline
      .run({
        tier: "strong",
        destructive: true,
        title: `Take version ${layout.version} back to a draft?`,
        description: `Visitors stop seeing version ${layout.version}, ${layout.name}.`,
        affected: layout.isPrimary
          ? "If another published version exists, the newest one becomes the map visitors see. Otherwise they see no court map until you publish one."
          : "The map visitors see today does not change.",
        consequence: "Nobody is sent a message. You can publish it again.",
        verb: "Take it back to a draft",
        cancelLabel: "Keep it published",
        agentConfirm: `Unpublishes layout version ${layout.version} of ${venue.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await unpublishLayoutAction({
              layoutId: layout.id,
              idempotencyKey,
            }),
          ),
        success: `Version ${layout.version} is a private draft again`,
        report: failed("hq.layout.unpublish_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") onDone();
      });

  const remove = () =>
    void inline
      .run({
        tier: "strong",
        destructive: true,
        title: `Delete draft version ${layout.version}?`,
        description: `The draft ${layout.name} and everything placed on it are deleted. The courts themselves stay at ${venue.name}.`,
        affected: "Visitors never saw this draft, so nothing changes for them.",
        consequence: "This cannot be undone.",
        verb: "Delete the draft",
        cancelLabel: "Keep the draft",
        agentConfirm: `Deletes the draft layout version ${layout.version} of ${venue.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await deleteLayoutDraftAction({
              layoutId: layout.id,
              idempotencyKey,
            }),
          ),
        success: "Draft deleted",
        report: failed("hq.layout.delete_draft_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") onDeleted();
      });

  return (
    <Dialog {...inline.hostProps} onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="lay-publish"
        description={`Version ${layout.version}, ${doc.name}.`}
        title={
          layout.status === "draft" ? "Review and publish" : "This version"
        }
      >
        <ConfirmSlot confirm={inline}>
          <div className="lay-publish__body">
            <section
              aria-labelledby="lay-pub-now"
              className="lay-publish__block"
            >
              <h3 className="lay-sub" id="lay-pub-now">
                Today
              </h3>
              <p>
                {visitorsSee({
                  live,
                  venueName: venue.name,
                  eventTitle: event?.title,
                  timeZone: venue.timezone,
                })}
              </p>
            </section>
            <section
              aria-labelledby="lay-pub-next"
              className="lay-publish__block"
            >
              <h3 className="lay-sub" id="lay-pub-next">
                {layout.status === "draft"
                  ? "After you publish"
                  : isLive
                    ? "What visitors see"
                    : "This published version"}
              </h3>
              <div className="lay-publish__preview">{preview}</div>
              <p className="lay-facts">
                <Chip kind="metric" value={counts.courts}>
                  {counts.courts === 1 ? "Court" : "Courts"}
                </Chip>
                <Chip kind="metric" value={counts.spaces}>
                  {counts.spaces === 1 ? "Other space" : "Other spaces"}
                </Chip>
                {counts.ticketedCapacity > 0 ? (
                  <Chip kind="metric" value={counts.ticketedCapacity}>
                    Ticketed places
                  </Chip>
                ) : null}
              </p>
              {layout.status === "draft" ? (
                changes.length > 0 ? (
                  <ul className="lay-publish__changes">
                    {changes.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="lay-quiet">
                    {live
                      ? "Nothing a visitor would notice differs from the published version."
                      : `It will show on ${where}.`}
                  </p>
                )
              ) : null}
            </section>

            {layout.status === "draft" ? (
              blocker ? (
                <Notice role="status" tone="attention">
                  {blocker}
                </Notice>
              ) : (
                <Notice role="status" tone="positive">
                  Saved and ready: what you publish is what you see here.
                </Notice>
              )
            ) : (
              <Notice role="status" tone="info">
                {isLive
                  ? `Visitors see this version${event ? ` for ${event.title}` : ""}.`
                  : "This version is published but is not the one visitors see."}{" "}
                Published versions can&apos;t be edited: make a draft from it to
                change the map.
              </Notice>
            )}

            <DialogActions>
              <DialogClose>Close</DialogClose>
              {layout.status === "draft" ? (
                <>
                  <Button onClick={remove} variant="ghost">
                    Delete this draft…
                  </Button>
                  {doc.assets.length === 0 ? (
                    <Button onClick={onAdd} variant="primary">
                      Add to the layout
                    </Button>
                  ) : dirty ? (
                    <Button loading={saving} onClick={onSave} variant="primary">
                      Save the draft
                    </Button>
                  ) : (
                    <Button onClick={() => publish(!event)} variant="primary">
                      Publish…
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button onClick={unpublish} variant="ghost">
                    Take it back to a draft…
                  </Button>
                  {!event && !layout.isPrimary ? (
                    <Button onClick={() => publish(true)} variant="primary">
                      Show this version to visitors…
                    </Button>
                  ) : null}
                </>
              )}
            </DialogActions>
          </div>
        </ConfirmSlot>
      </DialogContent>
    </Dialog>
  );
}

// ── Versions ─────────────────────────────────────────────────────────────────

/** Every version of the place's layout, and making a draft from one. */
export function Versions({
  layouts,
  events,
  current,
  venue,
  view,
  onOpen,
  onCreated,
}: {
  readonly layouts: readonly VenueLayout[];
  readonly events: readonly LayoutEvent[];
  readonly current: VenueLayout;
  readonly venue: Venue;
  readonly view: { latitude: number; longitude: number; zoom: number };
  readonly onOpen: (layoutId: string) => void;
  readonly onCreated: (layoutId: string) => void;
}) {
  const [name, setName] = useState(`${current.name} · revision`);
  const [eventId, setEventId] = useState(current.eventSessionId ?? "");
  const create = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await createLayoutAction(
          {
            venueId: venue.id,
            name: name.trim() || `${current.name} · revision`,
            sourceType: current.sourceType,
            duplicateFromLayoutId: current.id,
            eventSessionId: eventId || undefined,
            mapCenterLatitude: view.latitude,
            mapCenterLongitude: view.longitude,
            mapZoom: view.zoom,
          },
          idempotencyKey,
        ),
      ),
    {
      messages: {
        success: "A private draft is ready to edit",
        error: "The draft wasn't made. Nothing was changed.",
      },
      report: failed("hq.layout.version_create_failed"),
      onSuccess: (result) => onCreated(result.id),
    },
  );
  return (
    <div className="lay-versions">
      <ul aria-label="Versions" className="lay-list__items">
        {[...layouts]
          .sort((a, b) => b.version - a.version)
          .map((version) => {
            const status = statusWords(version);
            const audience = version.eventSessionId
              ? (events.find((item) => item.id === version.eventSessionId)
                  ?.title ?? "An event")
              : "The place's map";
            return (
              <li key={version.id}>
                <button
                  aria-current={version.id === current.id ? "true" : undefined}
                  className="lay-list__row"
                  onClick={() => onOpen(version.id)}
                  type="button"
                >
                  <span className="lay-list__words">
                    <strong>
                      Version {version.version}: {version.name}
                    </strong>
                    <span className="lay-quiet">{audience}</span>
                  </span>
                  <Chip tone={status.tone}>{status.label}</Chip>
                </button>
              </li>
            );
          })}
      </ul>
      <form
        className="lay-form"
        onSubmit={(event) => {
          event.preventDefault();
          void create.run();
        }}
      >
        <h3 className="lay-sub">A new draft from version {current.version}</h3>
        <p className="lay-quiet">
          A private copy to change. Visitors keep seeing what is published until
          you publish the draft.
        </p>
        <Field label="Name">
          <Input
            maxLength={120}
            onChange={(event) => setName(event.currentTarget.value)}
            value={name}
          />
        </Field>
        <Field label="Use it for">
          <Select
            onValueChange={(next) => setEventId(next ?? "")}
            options={[
              { value: "", label: "The place, every day" },
              ...events.map((item) => ({
                value: item.id,
                label: `Only ${item.title}`,
              })),
            ]}
            value={eventId}
          />
        </Field>
        <Button loading={create.pending} type="submit" variant="secondary">
          Make a draft
        </Button>
      </form>
    </div>
  );
}

// ── An event's courts ────────────────────────────────────────────────────────

const timeWords = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));

/**
 * How an event's matches are given courts: the settings, a plan to read,
 * and applying the plan once a person has read it and said yes.
 */
export function EventCourts({
  layout,
  event,
  venue,
  readOnly,
  onApplied,
}: {
  readonly layout: VenueLayout;
  readonly event: LayoutEvent;
  readonly venue: Venue;
  readonly readOnly: boolean;
  readonly onApplied: () => void;
}) {
  const confirm = useConfirm();
  const [enabled, setEnabled] = useState(
    event.settings?.aiCourtAssignmentEnabled ?? false,
  );
  const [savedEnabled, setSavedEnabled] = useState(enabled);
  const [minutes, setMinutes] = useState(
    event.settings?.averageMatchMinutes ?? 45,
  );
  const [release, setRelease] = useState(
    event.settings?.releaseCourtWhenFree ?? true,
  );
  const [plan, setPlan] = useState<VenueLayoutCourtAssignmentPlan>();
  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveLayoutEventSettingsAction(
          {
            sessionId: event.id,
            layoutId: layout.id,
            aiCourtAssignmentEnabled: enabled,
            averageMatchMinutes: minutes,
            releaseCourtWhenFree: release,
          },
          idempotencyKey,
        ),
      ),
    {
      messages: {
        success: "Court settings saved",
        error: "The settings weren't saved. They are still here.",
      },
      report: failed("hq.layout.event_settings_failed"),
      onSuccess: () => setSavedEnabled(enabled),
    },
  );
  // Asking for a plan is asking Duna to suggest courts: the settings on
  // screen are saved (with suggestions on) first, so the plan always uses
  // what the person sees and Apply is never a dead end.
  const preview = useAction(
    async ({ idempotencyKey }) => {
      if (!readOnly) {
        unwrap(
          await saveLayoutEventSettingsAction(
            {
              sessionId: event.id,
              layoutId: layout.id,
              aiCourtAssignmentEnabled: true,
              averageMatchMinutes: minutes,
              releaseCourtWhenFree: release,
            },
            idempotencyKey,
          ),
        );
        setEnabled(true);
        setSavedEnabled(true);
      }
      return unwrap(
        await previewCourtAssignmentsAction({ sessionId: event.id }),
      );
    },
    {
      messages: { error: "The plan couldn't be worked out. Nothing changed." },
      report: failed("hq.layout.assignment_plan_failed"),
      onSuccess: setPlan,
    },
  );
  const apply = () =>
    plan &&
    void confirm
      .run({
        tier: "confirm",
        title: `Give ${plural(plan.assignments.length, "match", "matches")} a court?`,
        description: `Each match in the plan gets the court shown for it in ${event.title}.`,
        affected:
          "Players see their court on the event's schedule. Nobody is sent a message. You can change any court on the event afterwards.",
        verb: `Apply to ${plural(plan.assignments.length, "match", "matches")}`,
        cancelLabel: "Not yet",
        agentConfirm: `Applies the court plan to ${plan.assignments.length} matches of ${event.title}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await applyCourtAssignmentsAction({
              sessionId: event.id,
              idempotencyKey,
            }),
          ),
        success: "Courts given to the matches",
        report: failed("hq.layout.assignment_apply_failed"),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setPlan(undefined);
        onApplied();
      });
  return (
    <section aria-labelledby="lay-event-title" className="lay-event">
      {confirm.dialog}
      <h3 className="lay-sub" id="lay-event-title">
        Courts for {event.title}
      </h3>
      <p className="lay-quiet">
        {plural(event.divisions.length, "division")}. Duna can suggest a court
        for each scheduled match from each court&apos;s division order, the
        format and how long matches run. You read the plan before anything
        changes.
      </p>
      <div className="lay-form">
        <Switch
          checked={enabled}
          description="Uses each court's division order and frees a court when its match ends."
          disabled={readOnly}
          label="Suggest courts for scheduled matches"
          onCheckedChange={setEnabled}
        />
        <div className="lay-pair">
          <Field label="A match usually takes, in minutes">
            <NumberInput
              disabled={readOnly}
              max={240}
              min={10}
              onValueChange={(next) => setMinutes(Math.round(next ?? 45))}
              value={minutes}
            />
          </Field>
          <Switch
            checked={release}
            description="The next division in order may use a court that is free."
            disabled={readOnly}
            label="Free a court when its match ends"
            onCheckedChange={setRelease}
          />
        </div>
        <div className="lay-row">
          {readOnly ? null : (
            <Button {...save.buttonProps} variant="secondary">
              Save court settings
            </Button>
          )}
          <Button {...preview.buttonProps} variant="secondary">
            Work out a plan
          </Button>
        </div>
      </div>
      {plan ? (
        <div className="lay-plan">
          {plan.assignments.length === 0 ? (
            <p className="lay-quiet">
              No scheduled match is waiting for a court right now.
            </p>
          ) : (
            <ul aria-label="Planned courts" className="lay-list__items">
              {plan.assignments.map((assignment) => (
                <li className="lay-plan__row" key={assignment.matchId}>
                  <span className="lay-list__words">
                    <strong>{assignment.divisionName}</strong>
                    <span className="lay-quiet">
                      {timeWords(assignment.scheduledAt, venue.timezone)} ·
                      about {assignment.estimatedMinutes} min
                    </span>
                  </span>
                  <span className="lay-list__words">
                    <strong>{assignment.courtName}</strong>
                    <span className="lay-quiet">{assignment.reason}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {plan.unassignedMatchIds.length > 0 ? (
            <p className="lay-quiet">
              {plural(plan.unassignedMatchIds.length, "match", "matches")} could
              not be given a court.
            </p>
          ) : null}
          {plan.assumptions.length > 0 ? (
            <ul className="lay-publish__changes">
              {plan.assumptions.map((assumption) => (
                <li key={assumption}>{assumption}</li>
              ))}
            </ul>
          ) : null}
          {plan.assignments.length > 0 && !readOnly ? (
            savedEnabled ? (
              <Button onClick={apply} variant="primary">
                Apply this plan…
              </Button>
            ) : (
              <p className="lay-quiet">
                Turn on “Suggest courts for scheduled matches” and save the
                settings to apply a plan.
              </p>
            )
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// ── An indoor place's floor plan ─────────────────────────────────────────────

type ReadState =
  | { readonly status: "idle" }
  | { readonly status: "working"; readonly words: string }
  | { readonly status: "done"; readonly words: string }
  | {
      readonly status: "not-configured";
    }
  | { readonly status: "failed"; readonly words: string };

/**
 * Upload a floor plan to draw on, and let Duna suggest the spaces it can
 * see. Suggestions are only added when a person presses the button, and
 * every one can be moved, renamed or removed afterwards.
 */
export function FloorplanSetup({
  venueId,
  organizationId,
  imageUrl,
  proposal,
  onImage,
  onProposal,
  onApply,
}: {
  readonly venueId: string;
  readonly organizationId: string;
  readonly imageUrl?: string;
  readonly proposal?: FloorplanAnalysisProposal;
  readonly onImage: (url: string) => void;
  readonly onProposal: (proposal: FloorplanAnalysisProposal) => void;
  readonly onApply: (proposal: FloorplanAnalysisProposal) => void;
}) {
  const [state, setState] = useState<ReadState>({ status: "idle" });
  const busy = state.status === "working";

  async function read(file: File | undefined) {
    if (!file) return;
    setState({ status: "working", words: "Preparing the picture…" });
    try {
      const prepared = await optimizeImageUpload(file);
      const stored = await upload(
        createVenueMediaPath(organizationId, prepared.type),
        prepared,
        {
          access: "public",
          clientPayload: JSON.stringify({
            organizationId,
            fileName: prepared.name,
            contentType: prepared.type,
            size: prepared.size,
            purpose: "venue",
          }),
          contentType: prepared.type,
          handleUploadUrl: "/api/media/upload",
          onUploadProgress: ({ percentage }) =>
            setState({
              status: "working",
              words: `Uploading… ${Math.round(percentage)}%`,
            }),
        },
      );
      if (!stored.url) throw new Error("No address came back for the picture.");
      onImage(stored.url);
      setState({
        status: "working",
        words: "Looking for courts and spaces on the plan…",
      });
      const response = await fetch("/api/venue-layout/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId, imageUrl: stored.url }),
      });
      const answer = (await response.json().catch(() => ({}))) as
        | (FloorplanAnalysisProposal & { readonly state?: string })
        | { readonly state?: string; readonly assets?: undefined };
      if (answer.state === "provider-not-configured") {
        setState({ status: "not-configured" });
        return;
      }
      if (!response.ok || !answer.assets) {
        setState({
          status: "failed",
          words:
            "The plan is on the canvas, but Duna couldn't read it. You can still draw every space yourself.",
        });
        return;
      }
      onProposal(answer);
      setState({
        status: "done",
        words:
          answer.status === "manual" || answer.assets.length === 0
            ? "The plan is on the canvas. Duna found nothing to suggest: add each space yourself."
            : `Duna suggests ${plural(answer.assets.length, "space")}. Look them over below.`,
      });
    } catch (error) {
      void report(error, { event: "hq.layout.floorplan_upload_failed" });
      setState({
        status: "failed",
        words: "The picture wasn't uploaded. Nothing was changed; try again.",
      });
    }
  }

  return (
    <section aria-label="Floor plan" className="lay-floorplan">
      <div className="lay-row">
        <label className="lay-upload">
          <input
            accept="image/jpeg,image/png,image/webp"
            className="lay-upload__input"
            disabled={busy}
            onChange={(event) => {
              void read(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
            type="file"
          />
          <span className="td-btn td-btn--secondary">
            <Icon name="upload" />
            {imageUrl ? "Replace the floor plan" : "Upload a floor plan"}
          </span>
        </label>
        <span className="lay-quiet">
          PNG, JPG or WebP. Duna suggests the spaces it sees; you decide what is
          added.
        </span>
      </div>
      {state.status === "working" || state.status === "done" ? (
        <p aria-live="polite" className="lay-quiet" role="status">
          {state.words}
        </p>
      ) : null}
      {state.status === "failed" ? (
        <ErrorState compact message={state.words} title="That didn't work" />
      ) : null}
      {state.status === "not-configured" ? (
        <SetupNeeded
          compact
          feature="Reading a floor plan"
          needs="Duna's AI service"
        />
      ) : null}
      {proposal && proposal.assets.length > 0 ? (
        <div className="lay-proposal">
          <h3 className="lay-sub">Duna&apos;s suggestion</h3>
          <p>{proposal.summary}</p>
          <ul className="lay-facts">
            {proposal.assets.map((asset, index) => (
              <li key={`${asset.label}-${index}`}>
                <Chip kind="taxonomy">
                  {asset.label} · {Math.round(asset.confidence * 100)}% sure
                </Chip>
              </li>
            ))}
          </ul>
          <Button onClick={() => onApply(proposal)} variant="secondary">
            Add these {plural(proposal.assets.length, "space")} to the draft
          </Button>
        </div>
      ) : null}
    </section>
  );
}
