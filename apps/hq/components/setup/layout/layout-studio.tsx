"use client";

import type { VenueLayout, VenueLayoutWorkspace } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  EmptyFirstUse,
  Field,
  Icon,
  Input,
  Kbd,
  Notice,
  Segmented,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  useAction,
  useLeaveGuard,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FloorplanAnalysisProposal } from "@/lib/floorplan-analysis";
import {
  VENUE_LAYOUT_TEMPLATES,
  type VenueLayoutMapView,
  type VenueLayoutTemplate,
} from "@/lib/venue-layout-geometry";
import { useShell } from "@/components/shell/shell-context";
import { SetupNeeded } from "@/components/shell/setup-needed";
import { SetupActionError, unwrap } from "../setup-result";
import { createLayoutAction, saveLayoutAction } from "./layout-actions";
import { LayoutCanvas, type CanvasBackground } from "./layout-canvas";
import {
  addAssets,
  clearOfOthers,
  commit,
  countsWords,
  docOf,
  frameFor,
  GEO_CANVAS,
  geometryForTemplate,
  defaultGeometry,
  liveVersionFor,
  MAX_ZOOM,
  MIN_ZOOM,
  newAsset,
  numberCourts,
  panView,
  redo,
  removeAsset,
  replaceAsset,
  savePayload,
  startHistory,
  statusWords,
  undo,
  viewOf,
  visitorsSee,
  zoomView,
  type History,
  type LayoutAsset,
  type LayoutDoc,
  type SPACE_PRESETS,
} from "./layout-model";
import {
  AddDialog,
  CourtDialog,
  ElementList,
  Inspector,
  type CourtDraft,
} from "./layout-parts";
import {
  EventCourts,
  FloorplanSetup,
  PublishDialog,
  Versions,
} from "./layout-publish";

type Venue = VenueLayoutWorkspace["venue"];
type Court = Venue["courts"][number];

/** The map service's answer for the satellite picture behind a layout. */
type MapKey =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly token: string }
  | { readonly state: "not-configured" }
  | { readonly state: "failed" };

function useMapKey(wanted: boolean): MapKey {
  const [key, setKey] = useState<MapKey>({ state: "loading" });
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    fetch("/api/mapbox/token")
      .then(async (response) => {
        const answer = (await response.json()) as {
          readonly token?: string;
          readonly state?: string;
        };
        if (cancelled) return;
        if (answer.token) setKey({ state: "ready", token: answer.token });
        else if (answer.state === "provider-not-configured")
          setKey({ state: "not-configured" });
        else setKey({ state: "failed" });
      })
      .catch(() => {
        if (!cancelled) setKey({ state: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [wanted]);
  return key;
}

/** A value that follows another after it has been still for a moment. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

const satelliteUrl = (view: VenueLayoutMapView, token: string) =>
  `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/static/${view.longitude.toFixed(6)},${view.latitude.toFixed(6)},${view.zoom.toFixed(2)},${view.bearing.toFixed(1)},0/${GEO_CANVAS.width}x${GEO_CANVAS.height}@2x?access_token=${token}`;

// ── A place with no layout yet ───────────────────────────────────────────────

function FirstLayout({ venue }: { readonly venue: Venue }) {
  const router = useRouter();
  const [name, setName] = useState(`${venue.name} layout`);
  const indoor = venue.environment === "indoor";
  const create = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await createLayoutAction(
          {
            venueId: venue.id,
            name: name.trim() || `${venue.name} layout`,
            sourceType: indoor ? "floorplan" : "satellite",
            mapCenterLatitude: venue.latitude ?? undefined,
            mapCenterLongitude: venue.longitude ?? undefined,
            mapZoom: 19,
          },
          idempotencyKey,
        ),
      ),
    {
      messages: {
        success: "A private draft is ready",
        error: "The layout wasn't started. Nothing was changed.",
      },
      report: (error) =>
        void report(error, { event: "hq.layout.first_create_failed" }),
      onSuccess: (result) => {
        router.replace(
          `${hqHref("placeLayout", { venueId: venue.id })}?layout=${result.id}`,
        );
        router.refresh();
      },
    },
  );
  return (
    <div className="hqs-section">
      <EmptyFirstUse
        action={
          <form
            className="lay-form lay-form--narrow"
            onSubmit={(event) => {
              event.preventDefault();
              void create.run();
            }}
          >
            <Field label="Name of the layout">
              <Input
                maxLength={120}
                onChange={(event) => setName(event.currentTarget.value)}
                value={name}
              />
            </Field>
            <Button loading={create.pending} type="submit" variant="primary">
              Start the layout
            </Button>
          </form>
        }
        description={
          indoor
            ? "Upload a floor plan, place each court and space on it, and publish it when it is right. It starts as a private draft."
            : "Place each court and space where it really is, to scale, and publish it when it is right. It starts as a private draft."
        }
        icon="layout"
        title={`Show visitors where each court is at ${venue.name}`}
      />
    </div>
  );
}

// ── The studio ───────────────────────────────────────────────────────────────

/**
 * The place layout studio: a place's courts and spaces drawn to scale,
 * edited as a private draft and published on purpose. Everything the mouse
 * does the keyboard and a finger do too. What is published, and what
 * visitors see, is always said at the top.
 */
export function LayoutStudio({
  workspace,
  organizationId,
  initialLayoutId,
}: {
  readonly workspace: VenueLayoutWorkspace;
  readonly organizationId: string;
  readonly initialLayoutId?: string;
}) {
  const { venue, layouts } = workspace;
  const initial =
    layouts.find((layout) => layout.id === initialLayoutId) ??
    layouts.find((layout) => layout.status === "draft") ??
    layouts.find((layout) => layout.isPrimary) ??
    layouts[0];
  if (!initial) return <FirstLayout venue={venue} />;
  return (
    <Studio
      initial={initial}
      organizationId={organizationId}
      workspace={workspace}
    />
  );
}

function Studio({
  workspace,
  organizationId,
  initial,
}: {
  readonly workspace: VenueLayoutWorkspace;
  readonly organizationId: string;
  readonly initial: VenueLayout;
}) {
  const router = useRouter();
  const shell = useShell();
  const online = useOnline();
  const { venue, layouts, events } = workspace;
  const [layoutId, setLayoutId] = useState(initial.id);
  const layout = layouts.find((item) => item.id === layoutId) ?? initial;
  const [history, setHistory] = useState<History<LayoutDoc>>(() =>
    startHistory(docOf(layout)),
  );
  const [view, setView] = useState(() => viewOf(layout, venue));
  const [baseline, setBaseline] = useState(() =>
    JSON.stringify(savePayload(layout, docOf(layout), viewOf(layout, venue))),
  );
  const [selectedId, setSelectedId] = useState<string>();
  const [panel, setPanel] = useState("selected");
  const [visitorView, setVisitorView] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [courtDraft, setCourtDraft] = useState<CourtDraft>();
  const [look, setLook] = useState<"satellite" | "grid">("satellite");
  const [pictureFailed, setPictureFailed] = useState(false);
  const [said, setSaid] = useState("");
  const typing = useRef<string | undefined>(undefined);

  // A different version, or the server's copy after a save: start from it.
  useEffect(() => {
    setHistory(startHistory(docOf(layout)));
    setView(viewOf(layout, venue));
    setBaseline(
      JSON.stringify(savePayload(layout, docOf(layout), viewOf(layout, venue))),
    );
    setSelectedId(undefined);
    typing.current = undefined;
    // The layout object is new on every render; its id and save time say
    // when it really changed.
  }, [layout.id, layout.updatedAt]);

  const doc = history.present;
  const satellite = layout.sourceType === "satellite";
  const frame = useMemo(
    () => frameFor(layout, view),
    [layout.sourceType, view],
  );
  const draft = layout.status === "draft";
  const readOnly = !draft || visitorView;
  const payload = useMemo(
    () => savePayload(layout, doc, view),
    [layout, doc, view],
  );
  const dirty = draft && JSON.stringify(payload) !== baseline;
  const leave = useLeaveGuard(dirty);
  const event = events.find((item) => item.id === layout.eventSessionId);
  const live = liveVersionFor(layouts, layout);
  const status = statusWords(layout);
  const selected = doc.assets.find((asset) => asset.id === selectedId);
  const otherDraft = layouts
    .filter(
      (item) =>
        item.status === "draft" &&
        item.id !== layout.id &&
        (item.eventSessionId ?? null) === (layout.eventSessionId ?? null),
    )
    .sort((a, b) => b.version - a.version)[0];
  const liveByCourt = useMemo(
    () =>
      Object.fromEntries(
        workspace.liveMatches.map((match) => [
          match.courtId,
          `${match.teamAName} vs ${match.teamBName}${
            match.score
              ? ` · ${match.score.setsA}–${match.score.setsB} (${match.score.pointsA}–${match.score.pointsB})`
              : ""
          }`,
        ]),
      ),
    [workspace.liveMatches],
  );

  // ── The picture behind ─────────────────────────────────────────────────────
  const mapKey = useMapKey(satellite);
  const settledView = useSettled(view, 350);
  useEffect(() => setPictureFailed(false), [settledView, look]);
  const background: CanvasBackground = satellite
    ? mapKey.state === "ready" && look === "satellite" && !pictureFailed
      ? {
          kind: "image",
          url: satelliteUrl(settledView, mapKey.token),
          alt: `Satellite picture of ${venue.name}`,
        }
      : { kind: "grid" }
    : doc.floorplanImageUrl
      ? {
          kind: "image",
          url: doc.floorplanImageUrl,
          alt: `Floor plan of ${venue.name}`,
        }
      : { kind: "grid" };

  // ── Changing the draft ─────────────────────────────────────────────────────
  const change = (next: LayoutDoc, merge = false) =>
    setHistory((current) => commit(current, next, merge));
  const changeAsset = (asset: LayoutAsset, merge = false) => {
    typing.current = undefined;
    change(replaceAsset(doc, asset), merge);
  };
  const typeInto = (asset: LayoutAsset, field?: string) => {
    const key = field ? `${asset.id}:${field}` : undefined;
    const merge = key !== undefined && typing.current === key;
    typing.current = key;
    change(replaceAsset(doc, asset), merge);
  };
  const select = (assetId: string | undefined) => {
    setSelectedId(assetId);
    if (assetId) setPanel("selected");
  };
  const add = (asset: LayoutAsset) => {
    typing.current = undefined;
    change(addAssets(doc, [asset]));
    setAddOpen(false);
    select(asset.id);
    setSaid(`${asset.label} added in the middle of the map.`);
  };
  const remove = (assetId: string) => {
    const asset = doc.assets.find((item) => item.id === assetId);
    if (!asset) return;
    typing.current = undefined;
    change(removeAsset(doc, assetId));
    setSelectedId(undefined);
    setSaid(`${asset.label} taken off the draft. Undo brings it back.`);
  };
  const place = (geometry: LayoutAsset["geometry"]) =>
    clearOfOthers(geometry, doc.assets, frame);
  const placeCourt = (court: Court) =>
    add(
      newAsset({
        id: crypto.randomUUID(),
        layoutId: layout.id,
        kind: "court",
        label: court.name,
        capacity: court.capacity,
        courtId: court.id,
        templateKey: VENUE_LAYOUT_TEMPLATES[1].key,
        geometry: place(
          geometryForTemplate(layout, view, VENUE_LAYOUT_TEMPLATES[1]),
        ),
        sortOrder: doc.assets.length,
      }),
    );
  const addSpace = (preset: (typeof SPACE_PRESETS)[number]) =>
    add(
      newAsset({
        id: crypto.randomUUID(),
        layoutId: layout.id,
        kind: preset.kind,
        label: preset.label,
        capacity: "capacity" in preset ? preset.capacity : undefined,
        icon: "icon" in preset ? preset.icon : undefined,
        geometry: place(defaultGeometry(layout, view)),
        sortOrder: doc.assets.length,
      }),
    );
  const addTable = (template: VenueLayoutTemplate) =>
    add(
      newAsset({
        id: crypto.randomUUID(),
        layoutId: layout.id,
        kind: "table",
        label: template.label,
        capacity: template.key.includes("4ft") ? 6 : 8,
        icon: "table",
        templateKey: template.key,
        geometry: place(geometryForTemplate(layout, view, template)),
        sortOrder: doc.assets.length,
      }),
    );
  const newCourt = (template: VenueLayoutTemplate, suggestedName?: string) => {
    setAddOpen(false);
    setCourtDraft({
      assetId: crypto.randomUUID(),
      template,
      suggestedName,
      geometry: place(geometryForTemplate(layout, view, template)),
    });
  };
  const applyProposal = (proposal: FloorplanAnalysisProposal) => {
    const spaces = proposal.assets.filter((item) => item.kind !== "court");
    const additions = spaces.map((item, index) =>
      newAsset({
        id: crypto.randomUUID(),
        layoutId: layout.id,
        kind: item.kind,
        label: item.label,
        capacity: item.capacity,
        geometry: {
          coordinateSpace: "floorplan",
          shape: item.shape,
          center: item.center,
          width: item.width,
          height: item.height,
          ...(item.shape === "circle" ? { radius: item.width / 2 } : {}),
          rotationDegrees: item.rotationDegrees,
          buffer: 0.005,
        },
        sortOrder: doc.assets.length + index,
      }),
    );
    typing.current = undefined;
    if (additions.length > 0) change(addAssets(doc, additions));
    const court = proposal.assets.find((item) => item.kind === "court");
    setSaid(
      `${additions.length} suggested ${additions.length === 1 ? "space" : "spaces"} added to the draft.${court ? " A court was found too: create it next." : ""}`,
    );
    // A court is a real thing at the place: a person creates it by name.
    if (court) {
      setCourtDraft({
        assetId: crypto.randomUUID(),
        template: VENUE_LAYOUT_TEMPLATES[1],
        suggestedName: court.label,
        geometry: {
          coordinateSpace: "floorplan",
          shape: court.shape,
          center: court.center,
          width: court.width,
          height: court.height,
          rotationDegrees: court.rotationDegrees,
          buffer: 0.01,
        },
      });
    }
  };

  // ── Saving ─────────────────────────────────────────────────────────────────
  const saveNow = async (idempotencyKey: string) => {
    const saved = JSON.stringify(payload);
    unwrap(await saveLayoutAction(payload, idempotencyKey));
    setBaseline(saved);
    router.refresh();
  };
  const save = useAction(({ idempotencyKey }) => saveNow(idempotencyKey), {
    messages: {
      success: "Draft saved. Visitors see nothing new until you publish.",
      error: "The draft wasn't saved. Your changes are still here.",
    },
    report: (error) => void report(error, { event: "hq.layout.save_failed" }),
  });
  const saveBeforeCourt = async () => {
    const outcome = await save.run();
    if (outcome.status !== "success")
      throw new SetupActionError(
        "The draft wasn't saved, so the court wasn't created. Your changes are still here.",
        "failed",
      );
  };

  const openVersion = (nextId: string) =>
    void leave.guard(() => {
      setLayoutId(nextId);
      setVisitorView(false);
      setPanel("selected");
      router.replace(
        `${hqHref("placeLayout", { venueId: venue.id })}?layout=${nextId}`,
      );
    });
  const draftFromThis = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await createLayoutAction(
          {
            venueId: venue.id,
            name: `${layout.name} · revision`,
            sourceType: layout.sourceType,
            duplicateFromLayoutId: layout.id,
            eventSessionId: layout.eventSessionId,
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
      report: (error) =>
        void report(error, { event: "hq.layout.version_create_failed" }),
      onSuccess: (result) => {
        setLayoutId(result.id);
        router.replace(
          `${hqHref("placeLayout", { venueId: venue.id })}?layout=${result.id}`,
        );
        router.refresh();
      },
    },
  );

  // Undo and redo from the keyboard, anywhere outside a text field.
  useEffect(() => {
    if (readOnly) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select, [contenteditable='true']") ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "z"
      )
        return;
      event.preventDefault();
      typing.current = undefined;
      setHistory((current) => (event.shiftKey ? redo(current) : undo(current)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readOnly]);

  const canvas = (options: { readonly readOnly: boolean; label: string }) => (
    <LayoutCanvas
      assets={doc.assets}
      background={background}
      frame={frame}
      label={options.label}
      liveByCourt={liveByCourt}
      onBackgroundError={() => setPictureFailed(true)}
      onChange={options.readOnly ? undefined : changeAsset}
      onPan={
        satellite
          ? (dx, dy) => setView((current) => panView(current, dx, dy))
          : undefined
      }
      onRemove={options.readOnly ? undefined : remove}
      onSelect={options.readOnly ? () => undefined : select}
      onZoom={
        satellite
          ? (by) => setView((current) => zoomView(current, by))
          : undefined
      }
      readOnly={options.readOnly}
      selectedId={options.readOnly ? undefined : selectedId}
    />
  );

  const version = `Version ${layout.version}, ${doc.name}`;
  return (
    <div className="lay" data-visitor-view={visitorView || undefined}>
      <p aria-live="polite" className="td-sr" role="status">
        {said}
      </p>

      {/* What is published, and what the person is looking at. */}
      <section aria-label="What visitors see" className="lay-status">
        <p className="lay-status__line">
          <Icon name="eye" />
          <span>
            {visitorsSee({
              live,
              venueName: venue.name,
              eventTitle: event?.title,
              timeZone: venue.timezone,
            })}
          </span>
        </p>
        <p className="lay-status__line">
          <Icon name="layout" />
          <span>
            You are looking at <strong>{version}</strong>
            {event ? `, the map for ${event.title}` : ""}:{" "}
            {draft
              ? "a private draft. Nobody outside the club sees it until you publish it."
              : live?.id === layout.id
                ? "the version visitors see. It can't be edited."
                : "a published version that visitors do not see now. It can't be edited."}
          </span>
          <Chip tone={status.tone}>{status.label}</Chip>
          {dirty ? <Chip tone="attention">Unsaved changes</Chip> : null}
        </p>
        <div className="lay-row">
          {live && live.id !== layout.id ? (
            <Button
              onClick={() => openVersion(live.id)}
              size="sm"
              variant="secondary"
            >
              Open the version visitors see
            </Button>
          ) : null}
          {draft ? (
            <Button
              aria-pressed={visitorView}
              onClick={() => {
                setVisitorView((current) => !current);
                setSelectedId(undefined);
              }}
              size="sm"
              variant="secondary"
            >
              {visitorView ? "Back to editing" : "Look at it as a visitor"}
            </Button>
          ) : null}
          <Button
            onClick={() =>
              shell.openAsk(
                `Help me lay out the courts at ${venue.name}. What should visitors be able to find on the map?`,
              )
            }
            size="sm"
            variant="secondary"
          >
            Ask Duna about this layout
          </Button>
        </div>
      </section>

      {!online ? (
        <Notice role="status" tone="attention">
          You are offline. Keep working: changes stay on this page, and saving
          and publishing work again when you are back online.
        </Notice>
      ) : null}

      {visitorView ? (
        <Notice role="status" tone="info">
          This is the draft as a visitor would see it: nothing can be moved
          here.
        </Notice>
      ) : draft ? (
        <div aria-label="Layout tools" className="lay-tools" role="toolbar">
          <Button onClick={() => setAddOpen(true)} variant="secondary">
            <Icon name="plus" /> Add
          </Button>
          <Button
            disabled={history.past.length === 0}
            onClick={() => {
              typing.current = undefined;
              setHistory(undo);
              setSaid("Undone.");
            }}
            variant="secondary"
          >
            <Icon name="undo" /> Undo
          </Button>
          <Button
            disabled={history.future.length === 0}
            onClick={() => {
              typing.current = undefined;
              setHistory(redo);
              setSaid("Redone.");
            }}
            variant="secondary"
          >
            Redo
          </Button>
          <Button
            disabled={!doc.assets.some((asset) => asset.kind === "court")}
            onClick={() => {
              typing.current = undefined;
              change(numberCourts(doc, frame));
              setSaid(
                "Courts numbered from the top left, row by row. Undo puts the old numbers back.",
              );
            }}
            variant="secondary"
          >
            Number the courts
          </Button>
          <Field className="lay-tools__name" label="Layout name">
            <Input
              maxLength={120}
              onChange={(event) => {
                const merge = typing.current === "name";
                typing.current = "name";
                change({ ...doc, name: event.currentTarget.value }, merge);
              }}
              value={doc.name}
            />
          </Field>
          <span className="lay-tools__end">
            <Button
              {...save.buttonProps}
              disabled={!dirty || !online}
              variant={dirty ? "primary" : "secondary"}
            >
              {dirty ? "Save draft" : "Saved"}
            </Button>
            <Button
              onClick={() => setPublishOpen(true)}
              variant={dirty ? "secondary" : "primary"}
            >
              Review and publish
            </Button>
          </span>
        </div>
      ) : (
        <Notice
          role="status"
          title="This version is published and can't be edited"
          tone="info"
        >
          <p>
            {otherDraft
              ? `Draft version ${otherDraft.version} is where the next changes go. Visitors keep seeing what is published until you publish that draft.`
              : "Make a private draft from it to change the map. Visitors keep seeing what is published until you publish the draft."}
          </p>
          <div className="lay-row">
            {otherDraft ? (
              <Button
                onClick={() => openVersion(otherDraft.id)}
                variant="primary"
              >
                Open draft version {otherDraft.version}
              </Button>
            ) : (
              <Button {...draftFromThis.buttonProps} variant="primary">
                Make a draft from this version
              </Button>
            )}
            <Button onClick={() => setPublishOpen(true)} variant="secondary">
              This version&apos;s publishing
            </Button>
          </div>
        </Notice>
      )}

      <div className="lay-body">
        <div className="lay-stage">
          {!satellite && draft && !visitorView ? (
            <FloorplanSetup
              imageUrl={doc.floorplanImageUrl}
              onApply={applyProposal}
              onImage={(url) => {
                typing.current = undefined;
                change({ ...doc, floorplanImageUrl: url });
              }}
              onProposal={(proposal) => {
                typing.current = undefined;
                change(
                  {
                    ...doc,
                    floorplanAnalysis: proposal as unknown as Record<
                      string,
                      unknown
                    >,
                  },
                  true,
                );
              }}
              organizationId={organizationId}
              proposal={
                doc.floorplanAnalysis as unknown as
                  FloorplanAnalysisProposal | undefined
              }
              venueId={venue.id}
            />
          ) : null}

          {canvas({
            readOnly,
            label: `${draft ? "Draft layout" : "Published layout"} of ${venue.name}: ${countsWords(doc.assets)}`,
          })}

          <div className="lay-under">
            <p className="lay-quiet">
              {countsWords(doc.assets) === "nothing yet"
                ? "Nothing on the layout yet."
                : `On the layout: ${countsWords(doc.assets)}.`}{" "}
              {satellite
                ? "Drawn to scale; north is up unless the map was turned."
                : "Drawn on the floor plan; sizes are a share of the plan."}
            </p>
            {satellite ? (
              <div className="lay-row">
                <Button
                  disabled={view.zoom >= MAX_ZOOM}
                  onClick={() => setView((current) => zoomView(current, 0.5))}
                  size="sm"
                  variant="secondary"
                >
                  <Icon name="plus" /> Zoom in
                </Button>
                <Button
                  disabled={view.zoom <= MIN_ZOOM}
                  onClick={() => setView((current) => zoomView(current, -0.5))}
                  size="sm"
                  variant="secondary"
                >
                  <Icon name="minus" /> Zoom out
                </Button>
                {venue.latitude != null && venue.longitude != null ? (
                  <Button
                    onClick={() =>
                      setView((current) => ({
                        ...current,
                        latitude: venue.latitude ?? current.latitude,
                        longitude: venue.longitude ?? current.longitude,
                      }))
                    }
                    size="sm"
                    variant="secondary"
                  >
                    <Icon name="locate" /> Centre on {venue.name}
                  </Button>
                ) : null}
                {mapKey.state === "ready" ? (
                  <Segmented
                    aria-label="What is behind the layout"
                    onValueChange={(next) =>
                      setLook(next === "grid" ? "grid" : "satellite")
                    }
                    options={[
                      { value: "satellite", label: "Satellite" },
                      { value: "grid", label: "Plain grid" },
                    ]}
                    value={look}
                  />
                ) : null}
              </div>
            ) : null}
          </div>

          {satellite && mapKey.state === "not-configured" ? (
            <div className="lay-nomap">
              <SetupNeeded
                compact
                feature="The satellite picture behind the layout"
                needs="the map service"
              />
              <p className="lay-quiet">
                The studio works without it: everything is drawn to scale on a
                plain grid, and what you publish is the same.
              </p>
            </div>
          ) : null}
          {satellite &&
          (mapKey.state === "failed" ||
            (pictureFailed && look === "satellite")) ? (
            <Notice role="status" tone="attention">
              The satellite picture didn&apos;t load, so the layout is on a
              plain grid. Everything else works.{" "}
              <button
                className="lay-link"
                onClick={() => setPictureFailed(false)}
                type="button"
              >
                Try the picture again
              </button>
            </Notice>
          ) : null}

          {draft && !visitorView ? (
            <p className="lay-keys">
              <span>
                <Kbd>Tab</Kbd> to an element
              </span>
              <span>
                <Kbd>←</Kbd>
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <Kbd>→</Kbd> move it (<Kbd>Shift</Kbd> for bigger steps)
              </span>
              <span>
                <Kbd>[</Kbd>
                <Kbd>]</Kbd> turn it
              </span>
              <span>
                <Kbd>Delete</Kbd> takes it off
              </span>
              <span>
                <Kbd>Ctrl</Kbd>/<Kbd>⌘</Kbd> <Kbd>Z</Kbd> undo
              </span>
            </p>
          ) : null}

          {workspace.liveMatches.length > 0 ? (
            <section aria-label="On court now" className="lay-live">
              <h3 className="lay-sub">On court now</h3>
              <ul className="lay-list__items">
                {workspace.liveMatches.map((match) => {
                  const court = venue.courts.find(
                    (item) => item.id === match.courtId,
                  );
                  const asset = doc.assets.find(
                    (item) => item.courtId === match.courtId,
                  );
                  return (
                    <li key={match.id}>
                      <button
                        className="lay-list__row"
                        disabled={!asset || visitorView}
                        onClick={() => asset && select(asset.id)}
                        type="button"
                      >
                        <span className="lay-list__words">
                          <strong>{court?.name ?? "A court"}</strong>
                          <span className="lay-quiet">
                            {match.divisionName ?? match.status}
                          </span>
                        </span>
                        <span className="lay-list__words">
                          <strong>
                            {match.teamAName} vs {match.teamBName}
                          </strong>
                          {match.score ? (
                            <span className="lay-score">
                              {match.score.setsA}–{match.score.setsB} (
                              {match.score.pointsA}–{match.score.pointsB})
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>

        {visitorView ? null : (
          <aside aria-label="Layout details" className="lay-side">
            <Tabs
              onValueChange={(next) => setPanel(next ?? "selected")}
              value={panel}
            >
              <TabList aria-label="Layout details">
                <Tab value="selected">Selected</Tab>
                <Tab count={doc.assets.length} value="all">
                  All
                </Tab>
                <Tab count={layouts.length} value="versions">
                  Versions
                </Tab>
                {event ? <Tab value="event">Event</Tab> : null}
              </TabList>
              <TabPanel value="selected">
                {selected ? (
                  <Inspector
                    asset={selected}
                    event={event}
                    frame={frame}
                    key={selected.id}
                    live={
                      selected.courtId
                        ? liveByCourt[selected.courtId]
                        : undefined
                    }
                    onChange={typeInto}
                    onRemove={() => remove(selected.id)}
                    readOnly={readOnly}
                    venue={venue}
                  />
                ) : (
                  <div className="lay-inspect">
                    <p>
                      {doc.assets.length === 0
                        ? "Nothing is on this layout yet."
                        : "Choose a court or a space on the map, or in All, to see its name, number, size and place."}
                    </p>
                    {draft && doc.assets.length === 0 ? (
                      <Button
                        onClick={() => setAddOpen(true)}
                        variant="primary"
                      >
                        Add the first court or space
                      </Button>
                    ) : null}
                  </div>
                )}
              </TabPanel>
              <TabPanel value="all">
                <ElementList
                  assets={doc.assets}
                  courts={venue.courts}
                  liveByCourt={liveByCourt}
                  onPlaceCourt={placeCourt}
                  onSelect={select}
                  readOnly={readOnly}
                  selectedId={selectedId}
                />
              </TabPanel>
              <TabPanel value="versions">
                <Versions
                  current={layout}
                  events={events}
                  layouts={layouts}
                  onCreated={(id) => {
                    setLayoutId(id);
                    router.replace(
                      `${hqHref("placeLayout", { venueId: venue.id })}?layout=${id}`,
                    );
                    router.refresh();
                  }}
                  onOpen={openVersion}
                  venue={venue}
                  view={view}
                />
              </TabPanel>
              {event ? (
                <TabPanel value="event">
                  <EventCourts
                    event={event}
                    key={event.id}
                    layout={layout}
                    onApplied={() => router.refresh()}
                    // Court settings belong to the event, not the drawing:
                    // they stay editable once the layout is published.
                    readOnly={visitorView}
                    venue={venue}
                  />
                </TabPanel>
              ) : null}
            </Tabs>
          </aside>
        )}
      </div>

      <AddDialog
        assets={doc.assets}
        courts={venue.courts}
        onAddSpace={addSpace}
        onAddTable={addTable}
        onNewCourt={newCourt}
        onOpenChange={setAddOpen}
        onPlaceCourt={placeCourt}
        onSelect={(assetId) => {
          setAddOpen(false);
          select(assetId);
        }}
        open={addOpen}
      />
      <CourtDialog
        draft={courtDraft}
        layout={layout}
        membershipConfigured={workspace.membershipConfigured}
        onClose={() => setCourtDraft(undefined)}
        onCreated={() => {
          setCourtDraft(undefined);
          router.refresh();
        }}
        saveDraft={saveBeforeCourt}
        unsaved={dirty}
        venue={venue}
      />
      <PublishDialog
        dirty={dirty}
        doc={doc}
        event={event}
        layout={layout}
        live={live}
        onAdd={() => {
          setPublishOpen(false);
          setAddOpen(true);
        }}
        onDeleted={() => {
          setPublishOpen(false);
          const next = layouts.find((item) => item.id !== layout.id);
          if (next) setLayoutId(next.id);
          router.replace(
            next
              ? `${hqHref("placeLayout", { venueId: venue.id })}?layout=${next.id}`
              : hqHref("placeLayout", { venueId: venue.id }),
          );
          router.refresh();
        }}
        onDone={() => {
          setPublishOpen(false);
          router.refresh();
        }}
        onOpenChange={setPublishOpen}
        onSave={() => void save.run()}
        open={publishOpen}
        preview={
          publishOpen
            ? canvas({
                readOnly: true,
                label: `${venue.name} as visitors will see it: ${countsWords(doc.assets)}`,
              })
            : null
        }
        saving={save.pending}
        venue={venue}
      />
    </div>
  );
}
