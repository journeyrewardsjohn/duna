import type { VenueLayoutGeoGeometry } from "@duna/api";

/**
 * A place layout's ready-made shapes and its map view, shared by the layout
 * studio (`components/setup/layout`).
 */

export interface VenueLayoutTemplate {
  readonly key: string;
  readonly label: string;
  readonly category: "court" | "table" | "space";
  readonly shape: "rectangle" | "circle";
  readonly widthMeters: number;
  readonly heightMeters: number;
  readonly radiusMeters?: number;
  readonly bufferMeters: number;
  readonly detail: string;
}

export interface VenueLayoutMapView {
  readonly latitude: number;
  readonly longitude: number;
  readonly zoom: number;
  readonly bearing: number;
  readonly pitch: number;
}

export const VENUE_LAYOUT_TEMPLATES = [
  {
    key: "fivb-short-court",
    label: "FIVB short court",
    category: "court",
    shape: "rectangle",
    widthMeters: 8,
    heightMeters: 16,
    bufferMeters: 6,
    detail: "16 × 8 m court · 28 × 20 m with safety zone",
  },
  {
    key: "duna-short-court",
    label: "Duna short court",
    category: "court",
    shape: "rectangle",
    widthMeters: 8,
    heightMeters: 16,
    bufferMeters: 3,
    detail: "16 × 8 m court · 22 × 14 m with safety zone",
  },
  {
    key: "duna-full-court",
    label: "Duna full court",
    category: "court",
    shape: "rectangle",
    widthMeters: 9,
    heightMeters: 18,
    bufferMeters: 3,
    detail: "18 × 9 m court · 24 × 15 m with safety zone",
  },
  {
    key: "vip-table-4ft",
    label: "VIP table · 4 ft",
    category: "table",
    shape: "circle",
    widthMeters: 1.22,
    heightMeters: 1.22,
    radiusMeters: 0.61,
    bufferMeters: 0.915,
    detail: "1.22 m table · 3.05 m hospitality footprint",
  },
  {
    key: "vip-table-6ft",
    label: "VIP table · 6 ft",
    category: "table",
    shape: "circle",
    widthMeters: 1.83,
    heightMeters: 1.83,
    radiusMeters: 0.915,
    bufferMeters: 1.065,
    detail: "1.83 m table · 3.96 m hospitality footprint",
  },
] as const satisfies readonly VenueLayoutTemplate[];

/** Moves a real-world shape to a new centre; a traced outline moves with it. */
export function moveGeoGeometry(
  geometry: VenueLayoutGeoGeometry,
  center: VenueLayoutGeoGeometry["center"],
): VenueLayoutGeoGeometry {
  if (geometry.shape !== "polygon" || !geometry.points?.length) {
    return { ...geometry, center };
  }
  const latitudeDelta = center.latitude - geometry.center.latitude;
  const longitudeDelta = center.longitude - geometry.center.longitude;
  return {
    ...geometry,
    center,
    points: geometry.points.map((item) => ({
      latitude: item.latitude + latitudeDelta,
      longitude: item.longitude + longitudeDelta,
    })),
  };
}
