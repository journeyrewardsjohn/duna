import type {
  VenueLayout,
  VenueLayoutAsset,
  VenueLayoutGeometry,
  VenueLayoutWorkspace,
} from "@duna/api";
import {
  moveGeoGeometry,
  type VenueLayoutMapView,
  type VenueLayoutTemplate,
} from "@/lib/venue-layout-geometry";

/**
 * The place layout studio's logic, with no React and no DOM: what a draft
 * holds, undo and redo, where an element is drawn and how a drag, a nudge or
 * a turn changes it, numbering courts, what changed against the published
 * map, and the sentences that say what visitors see.
 *
 * Two kinds of layout share it. A `satellite` layout stores real positions
 * (latitude, longitude, metres); a `floorplan` layout stores positions as
 * fractions of an uploaded schematic. `frameFor` hides the difference: the
 * canvas works in its own units and the frame converts.
 */

export type LayoutAsset = VenueLayoutAsset;
export type LayoutKind = LayoutAsset["kind"];
export type Palette = LayoutAsset["appearance"]["palette"];
type Venue = VenueLayoutWorkspace["venue"];

// ── What a draft holds ───────────────────────────────────────────────────────

/** Everything a person can change in a draft and undo. */
export interface LayoutDoc {
  readonly name: string;
  readonly assets: readonly LayoutAsset[];
  readonly floorplanImageUrl?: string;
  readonly floorplanAnalysis?: Record<string, unknown>;
}

const fallbackCentre = { latitude: 33.8847, longitude: -118.4109 };

export function docOf(layout: VenueLayout): LayoutDoc {
  return {
    name: layout.name,
    assets: layout.assets,
    floorplanImageUrl: layout.floorplanImageUrl,
    floorplanAnalysis: layout.floorplanAnalysis,
  };
}

export function viewOf(layout: VenueLayout, venue: Venue): VenueLayoutMapView {
  return {
    latitude:
      layout.mapCenterLatitude ?? venue.latitude ?? fallbackCentre.latitude,
    longitude:
      layout.mapCenterLongitude ?? venue.longitude ?? fallbackCentre.longitude,
    zoom: layout.mapZoom,
    bearing: layout.mapBearing,
    pitch: layout.mapPitch,
  };
}

/** The payload `saveVenueLayout` takes. */
export function savePayload(
  layout: VenueLayout,
  doc: LayoutDoc,
  view: VenueLayoutMapView,
) {
  return {
    layoutId: layout.id,
    name: doc.name.trim() || layout.name,
    floorplanImageUrl: doc.floorplanImageUrl,
    floorplanAnalysis: doc.floorplanAnalysis,
    mapCenterLatitude: view.latitude,
    mapCenterLongitude: view.longitude,
    mapZoom: view.zoom,
    mapBearing: view.bearing,
    mapPitch: view.pitch,
    assets: doc.assets.map((asset, index) => ({
      id: asset.id,
      kind: asset.kind,
      templateKey: asset.templateKey,
      courtId: asset.courtId,
      ticketTypeId: asset.ticketTypeId,
      label: asset.label.trim() || kindLabel(asset.kind),
      identifierCode: asset.identifierCode?.trim() || undefined,
      capacity: asset.capacity,
      geometry: asset.geometry,
      appearance: asset.appearance,
      sortOrder: index,
      locked: asset.locked,
      divisionPriorities: [...asset.divisionPriorities],
    })),
  };
}

// ── Undo and redo ────────────────────────────────────────────────────────────

export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}

const HISTORY_LIMIT = 100;

export const startHistory = <T>(present: T): History<T> => ({
  past: [],
  present,
  future: [],
});

/**
 * A change. `merge` folds it into the step before (one drag or a run of
 * arrow-key nudges is one undo, not hundreds).
 */
export function commit<T>(
  history: History<T>,
  next: T,
  merge = false,
): History<T> {
  if (next === history.present) return history;
  if (merge && history.past.length > 0) {
    return { past: history.past, present: next, future: [] };
  }
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
  };
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past.at(-1);
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  const [next, ...rest] = history.future;
  if (next === undefined) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: rest,
  };
}

// ── Kinds ────────────────────────────────────────────────────────────────────

const kindLabels: Record<LayoutKind, string> = {
  court: "Court",
  shape: "Labelled area",
  "ticketed-space": "Ticketed space",
  table: "Table",
  amenity: "Amenity",
  "bookable-block": "Bookable space",
};

export const kindLabel = (kind: LayoutKind): string => kindLabels[kind];

export function paletteForKind(kind: LayoutKind): Palette {
  if (kind === "court") return "sand";
  if (kind === "ticketed-space" || kind === "table") return "ticketed";
  if (kind === "amenity") return "amenity";
  if (kind === "bookable-block") return "service";
  return "neutral";
}

export const isTicketed = (asset: LayoutAsset): boolean =>
  asset.kind === "ticketed-space" || asset.kind === "table";

// ── New elements ─────────────────────────────────────────────────────────────

interface Dimensions {
  readonly shape?: "rectangle" | "circle";
  readonly widthMeters?: number;
  readonly heightMeters?: number;
  readonly radiusMeters?: number;
  readonly bufferMeters?: number;
  readonly width?: number;
  readonly height?: number;
  readonly radius?: number;
  readonly buffer?: number;
}

/** A new element's shape, in the middle of what the person is looking at. */
export function defaultGeometry(
  layout: Pick<VenueLayout, "sourceType">,
  view: VenueLayoutMapView,
  dimensions: Dimensions = {},
): VenueLayoutGeometry {
  if (layout.sourceType === "floorplan") {
    return {
      coordinateSpace: "floorplan",
      shape: dimensions.shape ?? "rectangle",
      center: { x: 0.5, y: 0.5 },
      width: dimensions.width ?? 0.18,
      height: dimensions.height ?? 0.14,
      ...(dimensions.radius ? { radius: dimensions.radius } : {}),
      rotationDegrees: 0,
      buffer: dimensions.buffer ?? 0.01,
    };
  }
  return {
    coordinateSpace: "geo",
    shape: dimensions.shape ?? "rectangle",
    center: { latitude: view.latitude, longitude: view.longitude },
    widthMeters: dimensions.widthMeters ?? 10,
    heightMeters: dimensions.heightMeters ?? 7,
    ...(dimensions.radiusMeters
      ? { radiusMeters: dimensions.radiusMeters }
      : {}),
    rotationDegrees: 0,
    bufferMeters: dimensions.bufferMeters ?? 0,
  };
}

export function geometryForTemplate(
  layout: Pick<VenueLayout, "sourceType">,
  view: VenueLayoutMapView,
  template: VenueLayoutTemplate,
): VenueLayoutGeometry {
  if (layout.sourceType === "floorplan") {
    const aspect = template.heightMeters / template.widthMeters;
    const width = template.category === "table" ? 0.08 : 0.11;
    return defaultGeometry(layout, view, {
      shape: template.shape,
      width,
      height: Math.min(0.34, width * aspect),
      radius: template.shape === "circle" ? width / 2 : undefined,
      buffer:
        template.bufferMeters /
        Math.max(template.widthMeters, template.heightMeters) /
        10,
    });
  }
  return defaultGeometry(layout, view, {
    shape: template.shape,
    widthMeters: template.widthMeters,
    heightMeters: template.heightMeters,
    radiusMeters: template.radiusMeters,
    bufferMeters: template.bufferMeters,
  });
}

/**
 * Moves a new element off the ones already at its spot, so two added in a
 * row do not sit exactly on top of each other.
 */
export function clearOfOthers(
  geometry: VenueLayoutGeometry,
  assets: readonly LayoutAsset[],
  frame: Frame,
): VenueLayoutGeometry {
  let placed = geometry;
  for (let tries = 0; tries < 12; tries += 1) {
    const here = frame.place(placed);
    const taken = assets.some((asset) => {
      const other = frame.place(asset.geometry);
      return Math.hypot(other.cx - here.cx, other.cy - here.cy) < 12;
    });
    if (!taken) return placed;
    placed = frame.moveBy(placed, 28, 28);
  }
  return placed;
}

export function newAsset(input: {
  readonly id: string;
  readonly layoutId: string;
  readonly kind: LayoutKind;
  readonly label: string;
  readonly geometry: VenueLayoutGeometry;
  readonly identifierCode?: string;
  readonly capacity?: number;
  readonly icon?: string;
  readonly courtId?: string;
  readonly templateKey?: string;
  readonly sortOrder: number;
}): LayoutAsset {
  return {
    id: input.id,
    layoutId: input.layoutId,
    kind: input.kind,
    templateKey: input.templateKey,
    courtId: input.courtId,
    label: input.label,
    identifierCode: input.identifierCode,
    capacity: input.capacity,
    geometry: input.geometry,
    appearance: { palette: paletteForKind(input.kind), icon: input.icon },
    sortOrder: input.sortOrder,
    locked: false,
    divisionPriorities: [],
  };
}

/** The ready-made spaces the "Add" dialog offers. */
export const SPACE_PRESETS = [
  {
    key: "vip-seating",
    kind: "ticketed-space",
    label: "VIP seating",
    detail: "A ticketed area with a capacity",
    capacity: 32,
  },
  {
    key: "restrooms",
    kind: "amenity",
    label: "Restrooms",
    detail: "For players and guests",
    icon: "restrooms",
  },
  {
    key: "spectators",
    kind: "shape",
    label: "Spectator seating",
    detail: "A labelled guest area",
    capacity: 50,
  },
  {
    key: "food",
    kind: "amenity",
    label: "Restaurant or cafe",
    detail: "Food and drink",
    icon: "restaurant",
  },
  {
    key: "parking",
    kind: "amenity",
    label: "Parking",
    detail: "Where people arrive",
    icon: "parking",
  },
  {
    key: "bookable",
    kind: "bookable-block",
    label: "Bookable space",
    detail: "A space people reserve that is not a court",
    capacity: 20,
  },
  {
    key: "custom",
    kind: "shape",
    label: "Custom area",
    detail: "Size it, turn it and name it",
  },
] as const satisfies readonly {
  key: string;
  kind: LayoutKind;
  label: string;
  detail: string;
  capacity?: number;
  icon?: string;
}[];

// ── Where things are drawn ───────────────────────────────────────────────────

/** An element as the canvas draws it: canvas units, turned clockwise. */
export interface Placed {
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
  readonly shape: "rectangle" | "circle" | "polygon";
  readonly radius: number;
  readonly bufferX: number;
  readonly bufferY: number;
  /** Degrees clockwise on screen. */
  readonly angle: number;
  /** A polygon's corners, already in canvas units (not turned again). */
  readonly points?: readonly (readonly [number, number])[];
}

export interface Frame {
  readonly space: "geo" | "floorplan";
  readonly width: number;
  readonly height: number;
  /** One canvas unit in metres (`geo`), for the grid and the scale bar. */
  readonly metersPerUnit?: number;
  readonly place: (geometry: VenueLayoutGeometry) => Placed;
  readonly moveBy: (
    geometry: VenueLayoutGeometry,
    dx: number,
    dy: number,
  ) => VenueLayoutGeometry;
  /** Turns it to an angle on screen (degrees clockwise). */
  readonly turnTo: (
    geometry: VenueLayoutGeometry,
    angle: number,
  ) => VenueLayoutGeometry;
  /** The small and large arrow-key steps, in canvas units. */
  readonly step: { readonly small: number; readonly large: number };
}

const EARTH_METERS_PER_DEGREE = 111_319.490_793;
/** Web Mercator at 512-pixel tiles: metres per pixel at the equator, zoom 0. */
const METERS_PER_PIXEL_Z0 = 78_271.516_964;

export const GEO_CANVAS = { width: 1000, height: 640 } as const;
export const FLOORPLAN_CANVAS = { width: 1000, height: 700 } as const;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Keeps an angle in (-180, 180], to a tenth of a degree. */
export function normalizeAngle(degrees: number): number {
  const wrapped = ((((degrees + 180) % 360) + 360) % 360) - 180;
  const rounded = Math.round(wrapped * 10) / 10;
  return rounded === -180 ? 180 : rounded;
}

export function metersPerUnit(view: VenueLayoutMapView): number {
  return (
    (METERS_PER_PIXEL_Z0 * Math.cos(radians(view.latitude))) / 2 ** view.zoom
  );
}

function geoFrame(view: VenueLayoutMapView): Frame {
  const mpu = metersPerUnit(view);
  const bearing = radians(view.bearing);
  const cosLatitude = Math.cos(radians(view.latitude));
  const toCanvas = (latitude: number, longitude: number) => {
    const east =
      (longitude - view.longitude) * EARTH_METERS_PER_DEGREE * cosLatitude;
    const north = (latitude - view.latitude) * EARTH_METERS_PER_DEGREE;
    const x = east * Math.cos(bearing) - north * Math.sin(bearing);
    const up = east * Math.sin(bearing) + north * Math.cos(bearing);
    return [
      GEO_CANVAS.width / 2 + x / mpu,
      GEO_CANVAS.height / 2 - up / mpu,
    ] as const;
  };
  return {
    space: "geo",
    ...GEO_CANVAS,
    metersPerUnit: mpu,
    step: { small: 0.25 / mpu, large: 1 / mpu },
    place: (geometry) => {
      if (geometry.coordinateSpace !== "geo") return offCanvas;
      const [cx, cy] = toCanvas(
        geometry.center.latitude,
        geometry.center.longitude,
      );
      const buffer = geometry.bufferMeters / mpu;
      return {
        cx,
        cy,
        width: geometry.widthMeters / mpu,
        height: geometry.heightMeters / mpu,
        shape: geometry.shape,
        radius: (geometry.radiusMeters ?? geometry.widthMeters / 2) / mpu,
        bufferX: buffer,
        bufferY: buffer,
        // Stored counter-clockwise from north; the map may itself be turned.
        angle: normalizeAngle(-(geometry.rotationDegrees + view.bearing)),
        points:
          geometry.shape === "polygon" && geometry.points?.length
            ? geometry.points.map((point) =>
                toCanvas(point.latitude, point.longitude),
              )
            : undefined,
      };
    },
    moveBy: (geometry, dx, dy) => {
      if (geometry.coordinateSpace !== "geo") return geometry;
      const x = dx * mpu;
      const up = -dy * mpu;
      const east = x * Math.cos(bearing) + up * Math.sin(bearing);
      const north = -x * Math.sin(bearing) + up * Math.cos(bearing);
      return moveGeoGeometry(geometry, {
        latitude: Math.max(
          -90,
          Math.min(
            90,
            geometry.center.latitude + north / EARTH_METERS_PER_DEGREE,
          ),
        ),
        longitude:
          geometry.center.longitude +
          east / (EARTH_METERS_PER_DEGREE * cosLatitude),
      });
    },
    turnTo: (geometry, angle) =>
      geometry.coordinateSpace === "geo" && geometry.shape === "rectangle"
        ? {
            ...geometry,
            rotationDegrees: normalizeAngle(-angle - view.bearing),
          }
        : geometry,
  };
}

const offCanvas: Placed = {
  cx: -9999,
  cy: -9999,
  width: 0,
  height: 0,
  shape: "rectangle",
  radius: 0,
  bufferX: 0,
  bufferY: 0,
  angle: 0,
};

const unit = (value: number) => Math.max(0, Math.min(1, value));

const floorplanFrame: Frame = {
  space: "floorplan",
  ...FLOORPLAN_CANVAS,
  step: { small: 2, large: 10 },
  place: (geometry) => {
    if (geometry.coordinateSpace !== "floorplan") return offCanvas;
    const { width: w, height: h } = FLOORPLAN_CANVAS;
    return {
      cx: geometry.center.x * w,
      cy: geometry.center.y * h,
      width: geometry.width * w,
      height: geometry.height * h,
      shape: geometry.shape,
      radius: (geometry.radius ?? geometry.width / 2) * h,
      bufferX: geometry.buffer * w,
      bufferY: geometry.buffer * h,
      angle: geometry.rotationDegrees,
      points:
        geometry.shape === "polygon" && geometry.points?.length
          ? geometry.points.map((point) => [point.x * w, point.y * h] as const)
          : undefined,
    };
  },
  moveBy: (geometry, dx, dy) => {
    if (geometry.coordinateSpace !== "floorplan") return geometry;
    const x = unit(geometry.center.x + dx / FLOORPLAN_CANVAS.width);
    const y = unit(geometry.center.y + dy / FLOORPLAN_CANVAS.height);
    const shiftX = x - geometry.center.x;
    const shiftY = y - geometry.center.y;
    return {
      ...geometry,
      center: { x, y },
      ...(geometry.points
        ? {
            points: geometry.points.map((point) => ({
              x: unit(point.x + shiftX),
              y: unit(point.y + shiftY),
            })),
          }
        : {}),
    };
  },
  turnTo: (geometry, angle) =>
    geometry.coordinateSpace === "floorplan" && geometry.shape === "rectangle"
      ? { ...geometry, rotationDegrees: normalizeAngle(angle) }
      : geometry,
};

export function frameFor(
  layout: Pick<VenueLayout, "sourceType">,
  view: VenueLayoutMapView,
): Frame {
  return layout.sourceType === "floorplan" ? floorplanFrame : geoFrame(view);
}

/** Whether an element can be turned (a circle looks the same; a traced outline keeps its corners). */
export const canTurn = (asset: LayoutAsset): boolean =>
  asset.geometry.shape === "rectangle";

/** The view after moving the map under the canvas by canvas units. */
export function panView(
  view: VenueLayoutMapView,
  dx: number,
  dy: number,
): VenueLayoutMapView {
  const mpu = metersPerUnit(view);
  const bearing = radians(view.bearing);
  const x = dx * mpu;
  const up = -dy * mpu;
  const east = x * Math.cos(bearing) + up * Math.sin(bearing);
  const north = -x * Math.sin(bearing) + up * Math.cos(bearing);
  return {
    ...view,
    latitude: Math.max(
      -85,
      Math.min(85, view.latitude + north / EARTH_METERS_PER_DEGREE),
    ),
    longitude:
      view.longitude +
      east / (EARTH_METERS_PER_DEGREE * Math.cos(radians(view.latitude))),
  };
}

export const MIN_ZOOM = 15;
export const MAX_ZOOM = 21;

export const zoomView = (
  view: VenueLayoutMapView,
  by: number,
): VenueLayoutMapView => ({
  ...view,
  zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom + by)),
});

/** The grid's spacing in metres and a round scale-bar length for a view. */
export function gridFor(mpu: number): {
  readonly meters: number;
  readonly units: number;
} {
  const target = 80 * mpu; // about 80 canvas units between lines
  const meters = [1, 2, 5, 10, 20, 50, 100, 200, 500].find(
    (step) => step >= target,
  );
  const chosen = meters ?? 1000;
  return { meters: chosen, units: chosen / mpu };
}

// ── Changing elements ────────────────────────────────────────────────────────

export const replaceAsset = (
  doc: LayoutDoc,
  asset: LayoutAsset,
): LayoutDoc => ({
  ...doc,
  assets: doc.assets.map((item) => (item.id === asset.id ? asset : item)),
});

export const removeAsset = (doc: LayoutDoc, assetId: string): LayoutDoc => ({
  ...doc,
  assets: doc.assets.filter((item) => item.id !== assetId),
});

export const addAssets = (
  doc: LayoutDoc,
  assets: readonly LayoutAsset[],
): LayoutDoc => ({ ...doc, assets: [...doc.assets, ...assets] });

/** Courts in reading order: rows from the top, each from the left. */
export function courtsInReadingOrder(
  assets: readonly LayoutAsset[],
  frame: Frame,
): LayoutAsset[] {
  const courts = assets
    .filter((asset) => asset.kind === "court")
    .map((asset) => ({ asset, at: frame.place(asset.geometry) }));
  const rowHeight =
    courts.reduce(
      (smallest, court) =>
        Math.min(smallest, Math.max(court.at.height, court.at.width)),
      Number.POSITIVE_INFINITY,
    ) / 2 || 1;
  return courts
    .sort((a, b) =>
      Math.abs(a.at.cy - b.at.cy) > rowHeight
        ? a.at.cy - b.at.cy
        : a.at.cx - b.at.cx,
    )
    .map((court) => court.asset);
}

/** Numbers every court 1, 2, 3… in reading order (its code, not its name). */
export function numberCourts(doc: LayoutDoc, frame: Frame): LayoutDoc {
  const order = new Map(
    courtsInReadingOrder(doc.assets, frame).map(
      (asset, index) => [asset.id, String(index + 1)] as const,
    ),
  );
  return {
    ...doc,
    assets: doc.assets.map((asset) =>
      order.has(asset.id)
        ? { ...asset, identifierCode: order.get(asset.id) }
        : asset,
    ),
  };
}

// ── Saying what there is ─────────────────────────────────────────────────────

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

export function countsOf(assets: readonly LayoutAsset[]) {
  const courts = assets.filter((asset) => asset.kind === "court").length;
  return {
    courts,
    spaces: assets.length - courts,
    ticketedCapacity: assets
      .filter(isTicketed)
      .reduce((total, asset) => total + (asset.capacity ?? 0), 0),
  };
}

export function countsWords(assets: readonly LayoutAsset[]): string {
  const counts = countsOf(assets);
  if (assets.length === 0) return "nothing yet";
  return [
    counts.courts ? plural(counts.courts, "court") : undefined,
    counts.spaces ? plural(counts.spaces, "other space") : undefined,
  ]
    .filter(Boolean)
    .join(" and ");
}

const round = (value: number) => Math.round(value * 10) / 10;

/** One element as a sentence, for the list and for screen readers. */
export function assetWords(asset: LayoutAsset): string {
  const geometry = asset.geometry;
  const size =
    geometry.coordinateSpace === "geo"
      ? geometry.shape === "circle"
        ? `${round((geometry.radiusMeters ?? geometry.widthMeters / 2) * 2)} m across`
        : `${round(geometry.widthMeters)} by ${round(geometry.heightMeters)} m`
      : `${Math.round(geometry.width * 100)}% by ${Math.round(geometry.height * 100)}% of the plan`;
  const turned =
    geometry.shape === "rectangle" && Math.abs(geometry.rotationDegrees) >= 0.5
      ? `, turned ${Math.abs(round(geometry.rotationDegrees))}°`
      : "";
  return [
    kindLabel(asset.kind),
    asset.identifierCode ? `number ${asset.identifierCode}` : undefined,
    `${size}${turned}`,
    asset.capacity ? `holds ${asset.capacity}` : undefined,
    asset.locked ? "locked" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A layout's state as a person would say it. */
export function statusWords(layout: VenueLayout): {
  readonly label: string;
  readonly tone: "positive" | "attention" | "neutral";
} {
  if (layout.status === "draft") return { label: "Draft", tone: "attention" };
  if (layout.status === "archived")
    return { label: "Archived", tone: "neutral" };
  return layout.isPrimary
    ? { label: "Visitors see this", tone: "positive" }
    : { label: "Published", tone: "neutral" };
}

/** The version visitors get for this layout's audience (the place, or one event). */
export function liveVersionFor(
  layouts: readonly VenueLayout[],
  layout: Pick<VenueLayout, "eventSessionId">,
): VenueLayout | undefined {
  const same = layouts.filter(
    (item) =>
      item.status === "published" &&
      (item.eventSessionId ?? null) === (layout.eventSessionId ?? null),
  );
  if (layout.eventSessionId) {
    return same.sort((a, b) => b.version - a.version)[0];
  }
  return same.find((item) => item.isPrimary);
}

const dateWords = (iso: string | undefined, timeZone?: string) =>
  iso
    ? new Intl.DateTimeFormat("en", {
        dateStyle: "medium",
        ...(timeZone ? { timeZone } : {}),
      }).format(new Date(iso))
    : undefined;

/** What visitors see today, in one sentence. */
export function visitorsSee(input: {
  readonly live?: VenueLayout;
  readonly venueName: string;
  readonly eventTitle?: string;
  readonly timeZone?: string;
}): string {
  const { live, venueName, eventTitle } = input;
  const where = eventTitle
    ? `For ${eventTitle}, visitors`
    : `Visitors to ${venueName}`;
  if (!live) {
    return eventTitle
      ? `${where} see the place's usual map: this event has no map of its own yet.`
      : `${where} see no court map yet.`;
  }
  const published = dateWords(live.publishedAt, input.timeZone);
  return `${where} see version ${live.version}, ${live.name}${published ? `, published ${published}` : ""}: ${countsWords(live.assets)}.`;
}

export interface LayoutChanges {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly moved: readonly string[];
  readonly renamed: readonly string[];
}

const sameGeometry = (a: VenueLayoutGeometry, b: VenueLayoutGeometry) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Elements are the same thing across versions when they are the same court, or share a name and kind. */
const identity = (asset: LayoutAsset) =>
  asset.courtId ? `court:${asset.courtId}` : `${asset.kind}:${asset.label}`;

/** What publishing a draft changes for visitors, against the version they see now. */
export function changesAgainst(
  live: readonly LayoutAsset[],
  draft: readonly LayoutAsset[],
): LayoutChanges {
  const before = new Map(live.map((asset) => [identity(asset), asset]));
  const after = new Map(draft.map((asset) => [identity(asset), asset]));
  const added: string[] = [];
  const moved: string[] = [];
  const renamed: string[] = [];
  for (const [key, asset] of after) {
    const was = before.get(key);
    if (!was) {
      added.push(asset.label);
      continue;
    }
    if (!sameGeometry(was.geometry, asset.geometry)) moved.push(asset.label);
    if (
      was.label !== asset.label ||
      (was.identifierCode ?? "") !== (asset.identifierCode ?? "")
    )
      renamed.push(asset.label);
  }
  const removed = [...before]
    .filter(([key]) => !after.has(key))
    .map(([, asset]) => asset.label);
  return { added, removed, moved, renamed };
}

const listWords = (items: readonly string[]) =>
  items.length <= 3
    ? items.join(", ")
    : `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`;

/** The changes as short lines; empty when nothing a visitor would notice changed. */
export function changeLines(changes: LayoutChanges): string[] {
  return [
    changes.added.length ? `New: ${listWords(changes.added)}` : undefined,
    changes.removed.length
      ? `No longer shown: ${listWords(changes.removed)}`
      : undefined,
    changes.moved.length
      ? `Moved or resized: ${listWords(changes.moved)}`
      : undefined,
    changes.renamed.length
      ? `Renamed or renumbered: ${listWords(changes.renamed)}`
      : undefined,
  ].filter((line): line is string => Boolean(line));
}

/** What stops a draft from being published, or nothing. */
export function publishBlocker(
  layout: VenueLayout,
  doc: LayoutDoc,
  dirty: boolean,
): string | undefined {
  if (layout.status !== "draft") return "This version is already published.";
  if (doc.assets.length === 0)
    return "Add a court or a space first: visitors need at least one named place.";
  if (dirty)
    return "Save the draft first, so what is published is what you see.";
  return undefined;
}
