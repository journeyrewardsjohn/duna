import type { VenueLayout, VenueLayoutAsset } from "@duna/api";
import { describe, expect, it } from "vitest";
import {
  changeLines,
  changesAgainst,
  clearOfOthers,
  commit,
  courtsInReadingOrder,
  frameFor,
  GEO_CANVAS,
  gridFor,
  liveVersionFor,
  metersPerUnit,
  newAsset,
  normalizeAngle,
  numberCourts,
  panView,
  publishBlocker,
  redo,
  savePayload,
  startHistory,
  undo,
  visitorsSee,
  zoomView,
} from "./layout-model";

const view = {
  latitude: 33.8847,
  longitude: -118.4109,
  zoom: 19,
  bearing: 0,
  pitch: 0,
};
const satellite = { sourceType: "satellite" } as const;
const floorplan = { sourceType: "floorplan" } as const;

let next = 0;
const id = () =>
  `00000000-0000-4000-8000-${String((next += 1)).padStart(12, "0")}`;

function geoCourt(
  label: string,
  east: number,
  north: number,
  over: Partial<VenueLayoutAsset> = {},
): VenueLayoutAsset {
  const frame = frameFor(satellite, view);
  const mpu = frame.metersPerUnit!;
  const base = newAsset({
    id: id(),
    layoutId: id(),
    kind: "court",
    label,
    geometry: {
      coordinateSpace: "geo",
      shape: "rectangle",
      center: { latitude: view.latitude, longitude: view.longitude },
      widthMeters: 8,
      heightMeters: 16,
      rotationDegrees: 0,
      bufferMeters: 3,
    },
    sortOrder: 0,
  });
  return {
    ...base,
    ...over,
    geometry: frame.moveBy(base.geometry, east / mpu, -north / mpu),
  };
}

const layout = (over: Partial<VenueLayout> = {}): VenueLayout => ({
  id: id(),
  venueId: id(),
  name: "Summer layout",
  version: 1,
  status: "draft",
  sourceType: "satellite",
  isPrimary: false,
  mapZoom: 19,
  mapBearing: 0,
  mapPitch: 0,
  updatedAt: "2026-11-30T10:00:00.000Z",
  assets: [],
  ...over,
});

describe("undo and redo", () => {
  it("steps back and forward through changes", () => {
    let history = startHistory("a");
    history = commit(history, "b");
    history = commit(history, "c");
    expect(undo(history).present).toBe("b");
    expect(undo(undo(history)).present).toBe("a");
    expect(undo(undo(undo(history))).present).toBe("a");
    expect(redo(undo(history)).present).toBe("c");
  });

  it("makes one drag one step, however many moves it has", () => {
    let history = commit(startHistory(0), 1);
    for (let move = 2; move <= 40; move += 1)
      history = commit(history, move, true);
    expect(history.present).toBe(40);
    expect(undo(history).present).toBe(0);
  });

  it("forgets what was undone once something new is done", () => {
    const history = commit(undo(commit(startHistory("a"), "b")), "c");
    expect(redo(history).present).toBe("c");
  });
});

describe("a satellite layout is drawn to scale", () => {
  const frame = frameFor(satellite, view);

  it("puts the middle of the view in the middle of the canvas", () => {
    const at = frame.place(geoCourt("Court 1", 0, 0).geometry);
    expect(at.cx).toBeCloseTo(GEO_CANVAS.width / 2, 3);
    expect(at.cy).toBeCloseTo(GEO_CANVAS.height / 2, 3);
  });

  it("keeps a court's size in metres whatever the zoom", () => {
    for (const zoom of [17, 19, 21]) {
      const zoomed = frameFor(satellite, { ...view, zoom });
      const at = zoomed.place(geoCourt("Court 1", 0, 0).geometry);
      expect(at.width * zoomed.metersPerUnit!).toBeCloseTo(8, 6);
      expect(at.height * zoomed.metersPerUnit!).toBeCloseTo(16, 6);
      expect(at.bufferX * zoomed.metersPerUnit!).toBeCloseTo(3, 6);
    }
  });

  it("moves east to the right and north up, by the metres asked", () => {
    const at = frame.place(geoCourt("Court 2", 20, 10).geometry);
    expect((at.cx - 500) * frame.metersPerUnit!).toBeCloseTo(20, 3);
    expect((320 - at.cy) * frame.metersPerUnit!).toBeCloseTo(10, 3);
  });

  it("turns to the angle asked and reads it back, on a turned map too", () => {
    for (const bearing of [0, 30, -75]) {
      const turned = frameFor(satellite, { ...view, bearing });
      const court = geoCourt("Court 3", 5, 5);
      const geometry = turned.turnTo(court.geometry, 40);
      expect(turned.place(geometry).angle).toBeCloseTo(40, 6);
    }
  });

  it("does not turn a circle", () => {
    const table = geoCourt("Table", 0, 0);
    const circle = { ...table.geometry, shape: "circle" as const };
    expect(frame.turnTo(circle, 30)).toBe(circle);
  });

  it("moving the map by the canvas moves every element the other way", () => {
    const court = geoCourt("Court 1", 0, 0);
    const moved = frameFor(satellite, panView(view, 100, 50));
    const at = moved.place(court.geometry);
    expect(at.cx).toBeCloseTo(400, 1);
    expect(at.cy).toBeCloseTo(270, 1);
  });

  it("keeps zoom inside what the satellite picture supports", () => {
    expect(zoomView(view, 10).zoom).toBe(21);
    expect(zoomView(view, -10).zoom).toBe(15);
  });

  it("draws a grid with a round spacing", () => {
    expect(gridFor(metersPerUnit(view)).meters).toBe(10);
    expect(gridFor(metersPerUnit({ ...view, zoom: 21 })).meters).toBe(5);
  });
});

describe("a floor plan layout stays on the plan", () => {
  const frame = frameFor(floorplan, view);
  const space = newAsset({
    id: id(),
    layoutId: id(),
    kind: "shape",
    label: "Lobby",
    geometry: {
      coordinateSpace: "floorplan",
      shape: "rectangle",
      center: { x: 0.5, y: 0.5 },
      width: 0.2,
      height: 0.1,
      rotationDegrees: 0,
      buffer: 0.01,
    },
    sortOrder: 0,
  });

  it("draws fractions of the plan", () => {
    const at = frame.place(space.geometry);
    expect([at.cx, at.cy, at.width, at.height]).toEqual([500, 350, 200, 70]);
  });

  it("cannot be dragged off the plan", () => {
    const moved = frame.moveBy(space.geometry, 9000, -9000);
    expect(moved.coordinateSpace === "floorplan" && moved.center).toEqual({
      x: 1,
      y: 0,
    });
  });
});

describe("angles", () => {
  it("stay between -180 and 180", () => {
    expect(normalizeAngle(190)).toBe(-170);
    expect(normalizeAngle(-190)).toBe(170);
    expect(normalizeAngle(360)).toBe(0);
    expect(normalizeAngle(180)).toBe(180);
  });
});

describe("adding and numbering", () => {
  const frame = frameFor(satellite, view);

  it("does not drop a new element exactly on another", () => {
    const first = geoCourt("Court 1", 0, 0);
    const placed = clearOfOthers(first.geometry, [first], frame);
    const a = frame.place(first.geometry);
    const b = frame.place(placed);
    expect(Math.hypot(a.cx - b.cx, a.cy - b.cy)).toBeGreaterThan(12);
  });

  it("numbers courts row by row from the top left, and leaves spaces alone", () => {
    const courts = [
      geoCourt("South east", 30, -40),
      geoCourt("North west", -30, 40),
      geoCourt("North east", 30, 41),
      geoCourt("South west", -30, -39),
    ];
    const vip = { ...geoCourt("VIP", 0, 0), kind: "ticketed-space" as const };
    expect(
      courtsInReadingOrder([...courts, vip], frame).map((c) => c.label),
    ).toEqual(["North west", "North east", "South west", "South east"]);
    const numbered = numberCourts(
      { name: "x", assets: [...courts, { ...vip, identifierCode: "VIP1" }] },
      frame,
    );
    expect(
      Object.fromEntries(
        numbered.assets.map((asset) => [asset.label, asset.identifierCode]),
      ),
    ).toEqual({
      "North west": "1",
      "North east": "2",
      "South west": "3",
      "South east": "4",
      VIP: "VIP1",
    });
  });
});

describe("what visitors see", () => {
  it("says there is no map before anything is published", () => {
    expect(visitorsSee({ venueName: "Sunset Courts" })).toBe(
      "Visitors to Sunset Courts see no court map yet.",
    );
  });

  it("names the published version, its date and what is on it", () => {
    const live = layout({
      status: "published",
      isPrimary: true,
      version: 3,
      publishedAt: "2026-11-12T18:00:00.000Z",
      assets: [geoCourt("Court 1", 0, 0), geoCourt("Court 2", 20, 0)],
    });
    expect(
      visitorsSee({ live, venueName: "Sunset Courts", timeZone: "UTC" }),
    ).toBe(
      "Visitors to Sunset Courts see version 3, Summer layout, published Nov 12, 2026: 2 courts.",
    );
  });

  it("finds the version visitors get: the primary for the place, the newest for an event", () => {
    const event = "11111111-1111-4111-8111-111111111111";
    const place = layout({ status: "published", isPrimary: true, version: 2 });
    const older = layout({ status: "published", version: 1 });
    const eventOld = layout({
      status: "published",
      eventSessionId: event,
      version: 3,
    });
    const eventNew = layout({
      status: "published",
      eventSessionId: event,
      version: 5,
    });
    const all = [older, place, eventOld, eventNew, layout({ version: 6 })];
    expect(liveVersionFor(all, {})).toBe(place);
    expect(liveVersionFor(all, { eventSessionId: event })).toBe(eventNew);
    expect(liveVersionFor([older], {})).toBeUndefined();
  });

  it("lists what publishing changes for visitors", () => {
    const court1 = geoCourt("Court 1", 0, 0, {
      courtId: "22222222-2222-4222-8222-222222222222",
    });
    const court2 = geoCourt("Court 2", 20, 0);
    const moved = { ...geoCourt("Court 1", 5, 0), courtId: court1.courtId };
    const lines = changeLines(
      changesAgainst(
        [court1, court2],
        [{ ...moved, identifierCode: "1" }, geoCourt("Court 3", 40, 0)],
      ),
    );
    expect(lines).toEqual([
      "New: Court 3",
      "No longer shown: Court 2",
      "Moved or resized: Court 1",
      "Renamed or renumbered: Court 1",
    ]);
    expect(changeLines(changesAgainst([court1], [court1]))).toEqual([]);
  });
});

describe("publishing", () => {
  const draft = layout();
  const court = geoCourt("Court 1", 0, 0);

  it("needs something on the layout, and needs it saved", () => {
    expect(publishBlocker(draft, { name: "x", assets: [] }, false)).toMatch(
      /Add a court or a space first/,
    );
    expect(publishBlocker(draft, { name: "x", assets: [court] }, true)).toMatch(
      /Save the draft first/,
    );
    expect(
      publishBlocker(draft, { name: "x", assets: [court] }, false),
    ).toBeUndefined();
  });

  it("saves elements in the order shown, with names never empty", () => {
    const payload = savePayload(
      draft,
      {
        name: "  ",
        assets: [
          { ...court, label: " ", sortOrder: 9 },
          { ...geoCourt("Court 2", 10, 0), identifierCode: " " },
        ],
      },
      view,
    );
    expect(payload.name).toBe("Summer layout");
    expect(payload.assets.map((asset) => asset.sortOrder)).toEqual([0, 1]);
    expect(payload.assets[0]!.label).toBe("Court");
    expect(payload.assets[1]!.identifierCode).toBeUndefined();
    expect(payload.mapCenterLatitude).toBe(view.latitude);
  });
});
