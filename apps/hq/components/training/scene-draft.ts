import {
  convertLegacyTrainingScene,
  TRAINING_SCENE_AREA_NAMES,
  TRAINING_SCENE_COURTS,
  TRAINING_SCENE_MAX_BYTES,
  TRAINING_SCENE_NET_PRESETS,
  TRAINING_SCENE_SCHEMA_ID,
  TRAINING_SCENE_SPOTS,
  TRAINING_SCENE_VERBS,
  type ResolvedTrainingScene,
  resolveTrainingScene,
  type TrainingSceneValidation,
  validateTrainingScene,
} from "@duna/core/training-scene";
import { placePhrase } from "@duna/ui/tideline/training-scene";

/**
 * The drill editor's model (H-DRILL). Pure: no DOM, no clock.
 *
 * The editor edits the stored `duna.drill/2` document itself, one immutable
 * operation at a time, so whatever it does not touch (rotation, cues, zones,
 * named spots, arcs) survives a save exactly. Every operation answers a new
 * document; the history keeps documents for undo and redo. The document is
 * data: it is validated by `@duna/core/training-scene`, never executed.
 */

export type SceneDoc = Readonly<Record<string, unknown>>;
type Rec = Record<string, unknown>;

export interface Point {
  readonly x: number;
  readonly y: number;
}

const isRecord = (value: unknown): value is Rec =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const records = (value: unknown): Rec[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const str = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** Metres to a tenth: what a coach can place, and what survives JSON. */
export const round = (value: number) => Math.round(value * 10) / 10;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/* ------------------------------------------------------------- courts */

export type CourtType = keyof typeof TRAINING_SCENE_COURTS;
export type NetPreset = keyof typeof TRAINING_SCENE_NET_PRESETS;

export const courtChoices: readonly { value: CourtType; label: string }[] = [
  { value: "beach", label: "Beach court" },
  { value: "beach-half", label: "Half a beach court" },
  { value: "indoor", label: "Indoor court" },
  { value: "indoor-half", label: "Half an indoor court" },
  { value: "none", label: "Open space, no court" },
];

export const netChoices: readonly { value: NetPreset; label: string }[] = (
  Object.keys(TRAINING_SCENE_NET_PRESETS) as NetPreset[]
).map((value) => ({
  value,
  label: `${TRAINING_SCENE_NET_PRESETS[value].label}, ${TRAINING_SCENE_NET_PRESETS[value].height.toFixed(2)} m`,
}));

export function courtTypeOf(doc: SceneDoc): CourtType {
  const type = isRecord(doc.court) ? doc.court.type : undefined;
  return typeof type === "string" && Object.hasOwn(TRAINING_SCENE_COURTS, type)
    ? (type as CourtType)
    : "beach";
}

/** The net: a preset, or a height in metres the coach typed. */
export function netOf(doc: SceneDoc): {
  readonly preset?: NetPreset;
  readonly height: number;
} {
  const court = isRecord(doc.court) ? doc.court : {};
  const height = num(court.netHeight);
  const preset =
    typeof court.net === "string" &&
    Object.hasOwn(TRAINING_SCENE_NET_PRESETS, court.net)
      ? (court.net as NetPreset)
      : undefined;
  if (height !== undefined) return { height };
  return {
    preset: preset ?? "women",
    height: TRAINING_SCENE_NET_PRESETS[preset ?? "women"].height,
  };
}

/** The resolved court for words ("the deep left of side A"). */
export function sceneCourt(doc: SceneDoc): ResolvedTrainingScene["court"] {
  const spec = TRAINING_SCENE_COURTS[courtTypeOf(doc)];
  return {
    type: spec.id,
    length: spec.length,
    width: spec.width,
    freeZone: spec.freeZone,
    netHeight: netOf(doc).height,
    netLength: spec.netLength,
    surface: spec.surface,
    half: spec.half === true,
    noCourt: spec.noCourt === true,
  };
}

/**
 * The floor the editor shows, fixed so the court never moves under a drag:
 * the court and its free zone (a half court keeps a strip past the net).
 */
export function editorBounds(doc: SceneDoc) {
  const court = sceneCourt(doc);
  const x = court.width / 2 + court.freeZone;
  const y = court.length / 2 + court.freeZone;
  return { x0: -x, x1: x, y0: -y, y1: court.half ? 2.4 : y };
}

/** Keeps a point inside what the editor shows, a little in from its edge. */
export function clampToFloor(doc: SceneDoc, point: Point): Point {
  const bounds = editorBounds(doc);
  const inset = 0.3;
  return {
    x: round(Math.min(Math.max(point.x, bounds.x0 + inset), bounds.x1 - inset)),
    y: round(Math.min(Math.max(point.y, bounds.y0 + inset), bounds.y1 - inset)),
  };
}

/* ------------------------------------------------------------ reading */

export type SlotSide = "A" | "B" | "neutral";

export interface DraftSlot {
  readonly id: string;
  readonly side: SlotSide;
  readonly kind: "player" | "coach";
  readonly role: string;
  readonly person?: string;
  readonly label: string;
  readonly waiting: boolean;
}

export type ThingCollection = "equipment" | "supply";

export interface DraftThing {
  readonly id: string;
  readonly collection: ThingCollection;
  readonly kind: string;
  readonly label: string;
}

export interface DraftAction {
  readonly actor: string;
  readonly verb: string;
  readonly ball?: string;
  readonly to?: unknown;
  readonly duration?: number;
}

export interface DraftStep {
  readonly id: string;
  readonly caption: string;
  readonly after: boolean;
  readonly gap?: number;
  readonly cue: string;
  readonly actions: readonly DraftAction[];
}

export function slotsOf(doc: SceneDoc): DraftSlot[] {
  const people = new Map(
    records(doc.people).map((person) => [
      str(person.id) ?? "",
      str(person.label) ?? "",
    ]),
  );
  return records(doc.slots).map((slot) => {
    const id = str(slot.id) ?? "";
    const person = str(slot.occupant);
    return {
      id,
      side: slot.side === "A" || slot.side === "B" ? slot.side : "neutral",
      kind: slot.kind === "coach" ? "coach" : "player",
      role: str(slot.role) ?? "",
      ...(person ? { person } : {}),
      label: (person && people.get(person)) || id,
      waiting: slot.waiting === true,
    };
  });
}

const thingWords: Record<string, string> = {
  target: "Target",
  cone: "Cone",
  box: "Box",
  cart: "Ball cart",
};

export function thingsOf(doc: SceneDoc): DraftThing[] {
  return (["equipment", "supply"] as const).flatMap((collection) =>
    records(doc[collection]).map((thing) => {
      const kind = str(thing.kind) ?? (collection === "supply" ? "cart" : "");
      return {
        id: str(thing.id) ?? "",
        collection,
        kind,
        label: str(thing.label) || thingWords[kind] || "Equipment",
      };
    }),
  );
}

function stepDocs(doc: SceneDoc): Rec[] {
  return isRecord(doc.rep) ? records(doc.rep.steps) : [];
}

function cuesOf(doc: SceneDoc): Rec[] {
  return isRecord(doc.teaching) ? records(doc.teaching.cues) : [];
}

export function stepsOf(doc: SceneDoc): DraftStep[] {
  const cues = cuesOf(doc);
  return stepDocs(doc).map((step) => {
    const id = str(step.id) ?? "";
    const gap = num(step.gap);
    return {
      id,
      caption: str(step.caption) ?? "",
      after: step.after === "previous",
      ...(gap === undefined ? {} : { gap }),
      cue: cues
        .filter((cue) => cue.step === id)
        .map((cue) => str(cue.text) ?? "")
        .join(" "),
      actions: records(step.actions).map((action) => {
        const duration = num(action.duration);
        return {
          actor: str(action.actor) ?? "",
          verb: str(action.verb) ?? "",
          ...(str(action.ball) ? { ball: str(action.ball)! } : {}),
          ...(action.to === undefined ? {} : { to: action.to }),
          ...(duration === undefined ? {} : { duration }),
        };
      }),
    };
  });
}

export function titleOf(doc: SceneDoc): string {
  return str(doc.title) ?? "";
}

/* -------------------------------------------------------- validation */

export function validate(doc: SceneDoc): TrainingSceneValidation {
  return validateTrainingScene(doc);
}

/** Positions in metres of every slot and thing, from the scene model. */
export function positionsOf(doc: SceneDoc): Map<string, Point> {
  const out = new Map<string, Point>();
  const resolved = resolveTrainingScene(canvasScene(doc)?.scene ?? doc);
  if (resolved) {
    for (const item of [
      ...resolved.slots,
      ...resolved.equipment,
      ...resolved.supply,
    ]) {
      out.set(item.id, { x: item.x, y: item.y });
    }
    return out;
  }
  // Nothing resolves: fall back to what is pinned.
  for (const item of [
    ...records(doc.slots),
    ...records(doc.equipment),
    ...records(doc.supply),
  ]) {
    const pos = isRecord(item.pos) ? item.pos : undefined;
    const x = num(pos?.x);
    const y = num(pos?.y);
    if (x !== undefined && y !== undefined)
      out.set(str(item.id) ?? "", { x, y });
  }
  return out;
}

/**
 * What the canvas draws. A scene that validates is drawn as it is. One that
 * only lacks its words (a new drill without a name or objective yet) is
 * drawn with stand-ins for them. One that doesn't validate yet (a step
 * still being drawn) is drawn as its layout alone (people and equipment,
 * one still step), so a coach always sees the court while fixing it.
 * `steps` says whether the steps are drawn. Undefined when even the layout
 * fails.
 */
export function canvasScene(
  doc: SceneDoc,
): { readonly scene: SceneDoc; readonly steps: boolean } | undefined {
  if (validateTrainingScene(doc).ok) return { scene: doc, steps: true };
  const teaching = isRecord(doc.teaching) ? doc.teaching : {};
  const objective = str(teaching.objective)?.trim();
  const worded: Rec = {
    ...doc,
    title: titleOf(doc).trim() || "New drill",
    teaching: { ...teaching, objective: objective || "Layout" },
  };
  if (validateTrainingScene(worded).ok) return { scene: worded, steps: true };
  const slots = slotsOf(doc).filter((slot) => slot.person);
  const first = slots[0];
  if (!first) return undefined;
  const layout: Rec = {
    ...worded,
    teaching: { ...teaching, objective: "Layout", cues: [] },
    balls: [],
    rep: {
      ...(isRecord(doc.rep) ? doc.rep : {}),
      steps: [
        {
          id: "layout",
          caption: "",
          actions: [{ actor: first.id, verb: "hold" }],
        },
      ],
    },
  };
  delete layout.rotation;
  return validateTrainingScene(layout).ok
    ? { scene: layout, steps: false }
    : undefined;
}

/* --------------------------------------------------------- operations */

function nextId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let index = 1;
  while (used.has(`${prefix}${index}`)) index += 1;
  return `${prefix}${index}`;
}

function allIds(doc: SceneDoc): string[] {
  return [
    ...records(doc.slots),
    ...records(doc.equipment),
    ...records(doc.supply),
    ...records(doc.zones),
  ].map((item) => str(item.id) ?? "");
}

/** A first drawing: two players on side A, one pass, ready to change. */
export function newScene(court: CourtType = "beach"): SceneDoc {
  return {
    schema: TRAINING_SCENE_SCHEMA_ID,
    title: "",
    court: { type: court, net: "women" },
    meta: {},
    teaching: { objective: "", successCriteria: [], cues: [] },
    people: [
      { id: "p1", label: "P1" },
      { id: "p2", label: "P2" },
    ],
    slots: [
      {
        id: "a1",
        side: "A",
        role: "Passer",
        pos: { x: -1.8, y: -5.2 },
        occupant: "p1",
      },
      {
        id: "a2",
        side: "A",
        role: "Setter",
        pos: { x: 1, y: -1.2 },
        occupant: "p2",
      },
    ],
    balls: [{ id: "b1", start: { slot: "a1" } }],
    rep: {
      ballsBetweenReps: "supply",
      restSeconds: 5,
      steps: [
        {
          id: "s1",
          caption: "",
          actions: [
            { actor: "a1", verb: "pass", ball: "b1", to: { slot: "a2" } },
          ],
        },
      ],
    },
  };
}

/** A free place for something new: near `near`, at least 1.2 m from others. */
export function freePlace(doc: SceneDoc, near: Point): Point {
  const taken = [...positionsOf(doc).values()];
  const offsets = [
    [0, 0],
    [1.5, 0],
    [-1.5, 0],
    [0, 1.5],
    [0, -1.5],
    [1.5, 1.5],
    [-1.5, 1.5],
    [1.5, -1.5],
    [-1.5, -1.5],
    [3, 0],
    [-3, 0],
  ] as const;
  for (const [dx, dy] of offsets) {
    const candidate = clampToFloor(doc, { x: near.x + dx, y: near.y + dy });
    if (
      taken.every(
        (point) =>
          Math.hypot(point.x - candidate.x, point.y - candidate.y) >= 1.2,
      )
    ) {
      return candidate;
    }
  }
  return clampToFloor(doc, near);
}

export type NewPerson = "player-A" | "player-B" | "coach";

/** Adds a player (on side A or B) or a coach; answers the new slot's id. */
export function addPerson(
  doc: SceneDoc,
  what: NewPerson,
  at?: Point,
): { readonly doc: SceneDoc; readonly id: string } {
  const next = clone(doc) as Rec;
  const people = records(next.people);
  const slots = records(next.slots);
  const coach = what === "coach";
  const side: SlotSide = what === "player-B" ? "B" : coach ? "B" : "A";
  const personId = nextId(
    "p",
    people.map((person) => str(person.id) ?? ""),
  );
  const labels = new Set(people.map((person) => str(person.label)));
  let label = coach ? "C" : `P${people.length + 1}`;
  let count = 2;
  while (labels.has(label)) {
    label = coach ? `C${count}` : `P${people.length + count}`;
    count += 1;
  }
  const id = nextId(coach ? "c" : side === "B" ? "b" : "a", allIds(doc));
  const place =
    at ??
    freePlace(
      doc,
      coach
        ? { x: 2.5, y: 1.5 }
        : side === "B"
          ? { x: 0, y: 4.5 }
          : { x: 0, y: -4.5 },
    );
  const point = clampToFloor(doc, place);
  next.people = [...people, { id: personId, label }];
  next.slots = [
    ...slots,
    {
      id,
      side,
      ...(coach ? { kind: "coach" } : {}),
      role: coach ? "Coach" : "Player",
      pos: point,
      occupant: personId,
    },
  ];
  return { doc: next, id };
}

export type NewThing = "target" | "cone" | "box" | "cart";

/** Adds a target, cone, box (equipment) or ball cart (supply). */
export function addThing(
  doc: SceneDoc,
  kind: NewThing,
  at?: Point,
): { readonly doc: SceneDoc; readonly id: string } {
  const next = clone(doc) as Rec;
  const collection: ThingCollection = kind === "cart" ? "supply" : "equipment";
  const id = nextId(kind, allIds(doc));
  const point = clampToFloor(
    doc,
    at ?? freePlace(doc, kind === "cart" ? { x: -5, y: 5 } : { x: 0, y: -2 }),
  );
  next[collection] = [
    ...records(next[collection]),
    {
      id,
      kind,
      side: point.y > 0 ? "B" : "A",
      pos: point,
      label: thingWords[kind],
    },
  ];
  return { doc: next, id };
}

/** Moves a slot or a thing to a point in metres (pinning it there). */
export function moveItem(doc: SceneDoc, id: string, to: Point): SceneDoc {
  const point = clampToFloor(doc, to);
  const next = clone(doc) as Rec;
  let moved = false;
  next.slots = records(next.slots).map((slot) => {
    if (slot.id !== id) return slot;
    moved = true;
    const updated: Rec = { ...slot, pos: point };
    delete updated.spot;
    // A player who crosses the net plays for the other side.
    if (slot.kind !== "coach" && slot.side !== "neutral") {
      updated.side = point.y > 0 ? "B" : "A";
    }
    return updated;
  });
  for (const collection of ["equipment", "supply"] as const) {
    if (moved) break;
    next[collection] = records(next[collection]).map((thing) => {
      if (thing.id !== id) return thing;
      moved = true;
      const updated: Rec = { ...thing, pos: point };
      delete updated.spot;
      delete updated.area;
      updated.side = point.y > 0 ? "B" : "A";
      return updated;
    });
  }
  return moved ? next : doc;
}

/** Moves by a step in metres (keyboard placement). */
export function nudgeItem(doc: SceneDoc, id: string, delta: Point): SceneDoc {
  const at = positionsOf(doc).get(id);
  if (!at) return doc;
  return moveItem(doc, id, { x: at.x + delta.x, y: at.y + delta.y });
}

/**
 * Removes a slot or a thing and everything that would dangle: a person's
 * actions, balls that started with them (they move to someone else),
 * rotation entries, empty steps and their cues. A path that ended at a
 * removed person now ends where they stood.
 */
export function removeItem(doc: SceneDoc, id: string): SceneDoc {
  const positions = positionsOf(doc);
  const next = clone(doc) as Rec;
  const slots = records(next.slots);
  const removedSlot = slots.find((slot) => slot.id === id);
  if (removedSlot) {
    next.slots = slots.filter((slot) => slot.id !== id);
    const occupant = str(removedSlot.occupant);
    if (
      occupant &&
      !records(next.slots).some((slot) => slot.occupant === occupant)
    ) {
      next.people = records(next.people).filter(
        (person) => person.id !== occupant,
      );
    }
    const stood = positions.get(id);
    const rep = isRecord(next.rep) ? next.rep : {};
    rep.steps = records(rep.steps).map((step) => ({
      ...step,
      actions: records(step.actions)
        .filter((action) => action.actor !== id)
        .map((action) =>
          isRecord(action.to) && action.to.slot === id
            ? { ...action, to: stood ? { x: stood.x, y: stood.y } : undefined }
            : action,
        ),
    }));
    next.rep = rep;
    if (isRecord(next.rotation)) {
      const rotation = next.rotation;
      const map = isRecord(rotation.map) ? rotation.map : {};
      const kept = Object.fromEntries(
        Object.entries(map).filter(([from, to]) => from !== id && to !== id),
      );
      if (Object.keys(kept).length === 0) delete next.rotation;
      else next.rotation = { ...rotation, map: kept };
    }
    const firstSlot = str(records(next.slots)[0]?.id);
    next.balls = records(next.balls).flatMap((ball) => {
      if (!isRecord(ball.start) || ball.start.slot !== id) return [ball];
      return firstSlot ? [{ ...ball, start: { slot: firstSlot } }] : [];
    });
  } else {
    let supplyRemoved = false;
    for (const collection of ["equipment", "supply"] as const) {
      const list = records(next[collection]);
      if (list.some((thing) => thing.id === id)) {
        next[collection] = list.filter((thing) => thing.id !== id);
        supplyRemoved = collection === "supply";
      }
    }
    if (supplyRemoved) {
      const firstSlot = str(records(next.slots)[0]?.id);
      next.balls = records(next.balls).flatMap((ball) => {
        if (!isRecord(ball.start) || ball.start.supply !== id) return [ball];
        return firstSlot ? [{ ...ball, start: { slot: firstSlot } }] : [];
      });
    }
  }
  return pruneSteps(next);
}

/** Drops steps left with no actions (and their cues); keeps at least one. */
function pruneSteps(doc: Rec): Rec {
  const rep = isRecord(doc.rep) ? doc.rep : {};
  const steps = records(rep.steps);
  const kept = steps.filter((step) => records(step.actions).length > 0);
  if (kept.length === steps.length) return doc;
  const first = str(records(doc.slots)[0]?.id);
  const finalSteps =
    kept.length > 0
      ? kept
      : first
        ? [
            {
              id: str(steps[0]?.id) ?? "s1",
              caption: "",
              actions: [{ actor: first, verb: "hold" }],
            },
          ]
        : [];
  const ids = new Set(finalSteps.map((step) => str(step.id)));
  doc.rep = { ...rep, steps: finalSteps };
  if (isRecord(doc.teaching)) {
    doc.teaching = {
      ...doc.teaching,
      cues: cuesOf(doc).filter((cue) => ids.has(str(cue.step))),
    };
  }
  return doc;
}

export interface SlotPatch {
  readonly label?: string;
  readonly role?: string;
  readonly side?: SlotSide;
  readonly kind?: "player" | "coach";
  readonly waiting?: boolean;
}

export function updateSlot(
  doc: SceneDoc,
  id: string,
  patch: SlotPatch,
): SceneDoc {
  const next = clone(doc) as Rec;
  const slot = records(next.slots).find((entry) => entry.id === id);
  if (!slot) return doc;
  next.slots = records(next.slots).map((entry) => {
    if (entry.id !== id) return entry;
    const updated: Rec = { ...entry };
    if (patch.role !== undefined) updated.role = patch.role.slice(0, 80);
    if (patch.side !== undefined) updated.side = patch.side;
    if (patch.kind !== undefined) {
      if (patch.kind === "coach") updated.kind = "coach";
      else delete updated.kind;
    }
    if (patch.waiting !== undefined) {
      if (patch.waiting) updated.waiting = true;
      else delete updated.waiting;
    }
    return updated;
  });
  if (patch.label !== undefined && str(slot.occupant)) {
    next.people = records(next.people).map((person) =>
      person.id === slot.occupant
        ? { ...person, label: patch.label!.slice(0, 12) }
        : person,
    );
  }
  return next;
}

export function updateThing(
  doc: SceneDoc,
  id: string,
  patch: { readonly label?: string },
): SceneDoc {
  const next = clone(doc) as Rec;
  for (const collection of ["equipment", "supply"] as const) {
    next[collection] = records(next[collection]).map((thing) =>
      thing.id === id && patch.label !== undefined
        ? { ...thing, label: patch.label.slice(0, 40) }
        : thing,
    );
  }
  return next;
}

/* -------------------------------------------------------------- steps */

function withSteps(doc: SceneDoc, steps: Rec[]): Rec {
  const next = clone(doc) as Rec;
  next.rep = { ...(isRecord(next.rep) ? next.rep : {}), steps };
  return startBallsWithFirstContact(next);
}

/**
 * A ball starts in the hands of whoever touches it first (a ball from a
 * cart stays in the cart): a contact always starts where its ball is, so a
 * serve drawn by the server starts with the server.
 */
function startBallsWithFirstContact(doc: Rec): Rec {
  const steps = stepDocs(doc);
  doc.balls = records(doc.balls).map((ball) => {
    if (!isRecord(ball.start) || typeof ball.start.slot !== "string") {
      return ball;
    }
    const first = steps
      .flatMap((step) => records(step.actions))
      .find(
        (action) =>
          action.ball === ball.id && isContact(str(action.verb) ?? ""),
      );
    const actor = str(first?.actor);
    return actor && actor !== ball.start.slot
      ? { ...ball, start: { slot: actor } }
      : ball;
  });
  return doc;
}

/** Adds an empty step after `after` (the end by default); answers its index. */
export function addStep(
  doc: SceneDoc,
  after?: number,
): { readonly doc: SceneDoc; readonly index: number } {
  const steps = clone(stepDocs(doc));
  const id = nextId(
    "s",
    steps.map((step) => str(step.id) ?? ""),
  );
  const index = Math.min(
    after === undefined ? steps.length : after + 1,
    steps.length,
  );
  steps.splice(index, 0, { id, caption: "", actions: [] });
  return { doc: withSteps(doc, steps), index };
}

export function removeStep(doc: SceneDoc, index: number): SceneDoc {
  const steps = clone(stepDocs(doc));
  if (index < 0 || index >= steps.length) return doc;
  const [removed] = steps.splice(index, 1);
  const next = withSteps(doc, steps);
  if (isRecord(next.teaching)) {
    next.teaching = {
      ...next.teaching,
      cues: cuesOf(next).filter((cue) => cue.step !== removed?.id),
    };
  }
  return next;
}

export function moveStep(
  doc: SceneDoc,
  index: number,
  delta: -1 | 1,
): SceneDoc {
  const steps = clone(stepDocs(doc));
  const target = index + delta;
  if (index < 0 || target < 0 || target >= steps.length) return doc;
  const [step] = steps.splice(index, 1);
  steps.splice(target, 0, step!);
  return withSteps(doc, steps);
}

export interface StepPatch {
  readonly caption?: string;
  readonly cue?: string;
  /** Wait for everything before it to end. */
  readonly after?: boolean;
  /** Seconds after the previous step ends (with `after`). */
  readonly gap?: number;
}

export function updateStep(
  doc: SceneDoc,
  index: number,
  patch: StepPatch,
): SceneDoc {
  const steps = clone(stepDocs(doc));
  const step = steps[index];
  if (!step) return doc;
  if (patch.caption !== undefined) step.caption = patch.caption.slice(0, 500);
  if (patch.after !== undefined) {
    if (patch.after) step.after = "previous";
    else {
      delete step.after;
      delete step.gap;
    }
  }
  if (patch.gap !== undefined) {
    step.gap = Math.min(Math.max(round(patch.gap), 0), 10);
    step.after = "previous";
  }
  const next = withSteps(doc, steps);
  if (patch.cue !== undefined) {
    const teaching = isRecord(next.teaching) ? next.teaching : {};
    const others = cuesOf(next).filter((cue) => cue.step !== step.id);
    const text = patch.cue.slice(0, 240);
    next.teaching = {
      ...teaching,
      cues: text.trim() ? [...others, { step: step.id, text }] : others,
    };
  }
  return next;
}

export const contactVerbs = Object.keys(TRAINING_SCENE_VERBS).filter(
  (verb) => TRAINING_SCENE_VERBS[verb]!.group === "contact",
);
export const playerVerbs = Object.keys(TRAINING_SCENE_VERBS).filter(
  (verb) => TRAINING_SCENE_VERBS[verb]!.group === "player",
);

export function isContact(verb: string): boolean {
  return contactVerbs.includes(verb);
}

export function verbLabel(verb: string): string {
  return TRAINING_SCENE_VERBS[verb]?.label ?? verb;
}

/** Adds an action to a step; a contact gets a ball (one is made if needed). */
export function addAction(
  doc: SceneDoc,
  stepIndex: number,
  action: DraftAction,
): SceneDoc {
  const steps = clone(stepDocs(doc));
  const step = steps[stepIndex];
  if (!step) return doc;
  const next = clone(doc) as Rec;
  const entry: Rec = { actor: action.actor, verb: action.verb };
  if (isContact(action.verb)) {
    let ball = action.ball ?? str(records(next.balls)[0]?.id);
    if (!ball) {
      ball = "b1";
      next.balls = [{ id: ball, start: { slot: action.actor } }];
    }
    entry.ball = ball;
  }
  if (action.to !== undefined && action.verb !== "hold") entry.to = action.to;
  if (action.duration !== undefined) entry.duration = action.duration;
  step.actions = [...records(step.actions), entry].slice(0, 12);
  next.rep = { ...(isRecord(next.rep) ? next.rep : {}), steps };
  return startBallsWithFirstContact(next);
}

export function updateAction(
  doc: SceneDoc,
  stepIndex: number,
  actionIndex: number,
  patch: Partial<DraftAction>,
): SceneDoc {
  const steps = clone(stepDocs(doc));
  const actions = records(steps[stepIndex]?.actions);
  const action = actions[actionIndex];
  if (!action) return doc;
  const updated: Rec = { ...action };
  if (patch.actor !== undefined) updated.actor = patch.actor;
  if (patch.verb !== undefined) {
    updated.verb = patch.verb;
    if (!isContact(patch.verb)) delete updated.ball;
    if (patch.verb === "hold") delete updated.to;
  }
  if ("to" in patch) {
    if (patch.to === undefined) delete updated.to;
    else updated.to = patch.to;
  }
  if ("duration" in patch) {
    if (patch.duration === undefined) delete updated.duration;
    else updated.duration = Math.min(Math.max(round(patch.duration), 0.1), 20);
  }
  actions[actionIndex] = updated;
  steps[stepIndex]!.actions = actions;
  let next = withSteps(doc, steps);
  if (isContact(str(updated.verb) ?? "") && !updated.ball) {
    next = addBall(next, stepIndex, actionIndex);
  }
  return startBallsWithFirstContact(next);
}

function addBall(doc: Rec, stepIndex: number, actionIndex: number): Rec {
  const ball = str(records(doc.balls)[0]?.id);
  const steps = stepDocs(doc);
  const action = records(steps[stepIndex]?.actions)[actionIndex];
  if (!action) return doc;
  if (ball) {
    action.ball = ball;
    return doc;
  }
  action.ball = "b1";
  doc.balls = [{ id: "b1", start: { slot: action.actor } }];
  return doc;
}

export function removeAction(
  doc: SceneDoc,
  stepIndex: number,
  actionIndex: number,
): SceneDoc {
  const steps = clone(stepDocs(doc));
  const step = steps[stepIndex];
  if (!step) return doc;
  step.actions = records(step.actions).filter(
    (_, index) => index !== actionIndex,
  );
  return withSteps(doc, steps);
}

/* ------------------------------------------------- court and teaching */

export function setCourt(doc: SceneDoc, type: CourtType): SceneDoc {
  const next = clone(doc) as Rec;
  next.court = { ...(isRecord(next.court) ? next.court : {}), type };
  return next;
}

export function setNet(
  doc: SceneDoc,
  net: { readonly preset: NetPreset } | { readonly height: number },
): SceneDoc {
  const next = clone(doc) as Rec;
  const court: Rec = { ...(isRecord(next.court) ? next.court : {}) };
  if ("preset" in net) {
    court.net = net.preset;
    delete court.netHeight;
  } else {
    court.netHeight = Math.round(net.height * 100) / 100;
  }
  next.court = court;
  return next;
}

/** The drill's words the scene carries, kept in step with the details form. */
export interface SceneMeta {
  readonly title?: string;
  readonly objective?: string;
  readonly successCriteria?: readonly string[];
  readonly durationMinutes?: number;
  readonly intensity?: number;
  readonly level?: string;
  readonly focus?: string;
  readonly players?: {
    readonly min: number;
    readonly max: number;
    readonly recommended: number;
  };
  readonly tags?: readonly string[];
}

export function setMeta(doc: SceneDoc, patch: SceneMeta): SceneDoc {
  const next = clone(doc) as Rec;
  if (patch.title !== undefined) next.title = patch.title.slice(0, 160);
  const teaching: Rec = isRecord(next.teaching) ? { ...next.teaching } : {};
  if (patch.objective !== undefined)
    teaching.objective = patch.objective.slice(0, 400);
  if (patch.successCriteria !== undefined)
    teaching.successCriteria = patch.successCriteria
      .map((line) => line.slice(0, 200))
      .slice(0, 12);
  next.teaching = teaching;
  const meta: Rec = isRecord(next.meta) ? { ...next.meta } : {};
  for (const key of [
    "durationMinutes",
    "intensity",
    "level",
    "focus",
    "players",
  ] as const) {
    if (patch[key] !== undefined) meta[key] = patch[key];
  }
  if (patch.tags !== undefined)
    meta.tags = patch.tags
      .map((tag) => tag.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
  delete meta.converted;
  next.meta = meta;
  return next;
}

export function tagsOf(doc: SceneDoc): string[] {
  const meta = isRecord(doc.meta) ? doc.meta : {};
  return Array.isArray(meta.tags)
    ? meta.tags.filter((tag): tag is string => typeof tag === "string")
    : [];
}

export function intensityOf(doc: SceneDoc): number | undefined {
  const meta = isRecord(doc.meta) ? doc.meta : {};
  return num(meta.intensity);
}

/* -------------------------------------------------------------- words */

const VERB_READS = Object.fromEntries(
  Object.entries(TRAINING_SCENE_VERBS).map(([verb, spec]) => [verb, spec.read]),
);

function humanize(name: string): string {
  return name.replaceAll("-", " ").replace(/^zone(\d)$/, "zone $1");
}

const spotHelp = (court: CourtType, spot: string): string | undefined => {
  const family = court.startsWith("indoor") ? "indoor" : "beach";
  return TRAINING_SCENE_SPOTS[family][spot]?.help;
};

/** Who: "P2 (Setter)". */
export function slotWords(doc: SceneDoc, id: string): string {
  const slot = slotsOf(doc).find((entry) => entry.id === id);
  if (!slot) return "someone no longer in the drill";
  return slot.role && slot.role !== slot.label
    ? `${slot.label} (${slot.role})`
    : slot.label;
}

/** Where an action goes, in words. */
export function targetWords(doc: SceneDoc, to: unknown): string {
  if (to === undefined) return "where they are";
  if (typeof to === "string") return `the ${humanize(to)} spot`;
  if (!isRecord(to)) return "a place on the court";
  if (typeof to.slot === "string") return slotWords(doc, to.slot);
  const side =
    to.side === "B" ? " on side B" : to.side === "A" ? " on side A" : "";
  if (typeof to.spot === "string") {
    const help = spotHelp(courtTypeOf(doc), to.spot);
    return help
      ? `${help.toLowerCase()}${side}`
      : `${humanize(to.spot)}${side}`;
  }
  if (typeof to.area === "string")
    return `the ${humanize(to.area)} area${side}`;
  const x = num(to.x);
  const y = num(to.y);
  if (x === undefined || y === undefined) return "a place on the court";
  const positions = positionsOf(doc);
  const near = thingsOf(doc).find((thing) => {
    const at = positions.get(thing.id);
    return at && Math.hypot(at.x - x, at.y - y) < 0.35;
  });
  if (near) return `the ${near.label.toLowerCase()}`;
  return placePhrase(sceneCourt(doc), { x, y });
}

/** "P2 (Setter) sets to P1 (Passer)". */
export function actionWords(doc: SceneDoc, action: DraftAction): string {
  const who = slotWords(doc, action.actor);
  const does = VERB_READS[action.verb] ?? action.verb;
  if (action.verb === "hold") return `${who} ${does}`;
  return `${who} ${does} to ${targetWords(doc, action.to)}`;
}

function fillCaption(doc: SceneDoc, caption: string): string {
  return caption.replaceAll(/\{([^}]{1,64})\}/g, (_, id: string) =>
    slotWords(doc, id),
  );
}

/** "Step 2: P2 (Setter) sets to P1 (Passer)". The list equivalent of the canvas. */
export function stepWords(doc: SceneDoc, index: number): string {
  const step = stepsOf(doc)[index];
  if (!step) return "";
  const body = step.caption.trim()
    ? fillCaption(doc, step.caption.trim())
    : step.actions.length > 0
      ? step.actions.map((action) => actionWords(doc, action)).join("; ")
      : "nothing happens yet";
  return `Step ${index + 1}: ${body.replace(/\.$/, "")}`;
}

/** Where something stands, in words: "the deep left of side A". */
export function placeWords(doc: SceneDoc, id: string): string {
  const at = positionsOf(doc).get(id);
  return at ? placePhrase(sceneCourt(doc), at) : "not placed";
}

/* ------------------------------------------------------ "to" choices */

export interface TargetChoice {
  readonly value: string;
  readonly label: string;
  readonly to: unknown;
}

/**
 * Every place an action can go, for the keyboard and the phone: people,
 * equipment, named spots and areas on each side, and a point to place.
 */
export function targetChoices(
  doc: SceneDoc,
  actor: string,
  at?: Point,
): TargetChoice[] {
  const court = courtTypeOf(doc);
  const family = court.startsWith("indoor") ? "indoor" : "beach";
  const positions = positionsOf(doc);
  const people = slotsOf(doc)
    .filter((slot) => slot.id !== actor)
    .map((slot) => ({
      value: `slot:${slot.id}`,
      label: slotWords(doc, slot.id),
      to: { slot: slot.id },
    }));
  const things = thingsOf(doc).flatMap((thing) => {
    const point = positions.get(thing.id);
    return point
      ? [
          {
            value: `thing:${thing.id}`,
            label: thing.label,
            to: { x: round(point.x), y: round(point.y) },
          },
        ]
      : [];
  });
  const sides =
    court.endsWith("-half") || court === "none" ? ["A"] : ["A", "B"];
  const spots = sides.flatMap((side) =>
    Object.entries(TRAINING_SCENE_SPOTS[family]).map(([name, spec]) => ({
      value: `spot:${side}:${name}`,
      label: `${spec.help}, side ${side}`,
      to: { spot: name, side },
    })),
  );
  const areas = sides.flatMap((side) =>
    TRAINING_SCENE_AREA_NAMES.filter(
      (name) => family === "indoor" || !name.startsWith("zone"),
    ).map((name) => ({
      value: `area:${side}:${name}`,
      label: `The ${humanize(name)} area, side ${side}`,
      to: { area: name, side },
    })),
  );
  const point = at ?? { x: 0, y: -3 };
  return [
    ...people,
    ...things,
    {
      value: "point",
      label: "A point I place on the court",
      to: { x: round(point.x), y: round(point.y) },
    },
    ...spots,
    ...areas,
  ];
}

/** Which choice an action's `to` is, for a select's value. */
export function choiceValueOf(doc: SceneDoc, to: unknown): string {
  if (!isRecord(to)) return "point";
  if (typeof to.slot === "string") return `slot:${to.slot}`;
  const side = to.side === "B" ? "B" : "A";
  if (typeof to.spot === "string") return `spot:${side}:${to.spot}`;
  if (typeof to.area === "string") return `area:${side}:${to.area}`;
  const x = num(to.x);
  const y = num(to.y);
  if (x !== undefined && y !== undefined) {
    const positions = positionsOf(doc);
    const thing = thingsOf(doc).find((entry) => {
      const at = positions.get(entry.id);
      return at && Math.hypot(at.x - x, at.y - y) < 0.35;
    });
    if (thing) return `thing:${thing.id}`;
  }
  return "point";
}

/* ----------------------------------------------------- import, convert */

export type SceneImport =
  | {
      readonly ok: true;
      readonly doc: SceneDoc;
      /** What changed on the way in (older drills), in sentences. */
      readonly notes: readonly string[];
    }
  | { readonly ok: false; readonly message: string };

/** What converting an older drill did, said plainly. */
export function conversionNotes(doc: SceneDoc): string[] {
  const court = courtChoices.find(
    (choice) => choice.value === courtTypeOf(doc),
  );
  const people = slotsOf(doc).length;
  const steps = stepsOf(doc).length;
  return [
    `Drawn in Duna's earlier drill format and converted: ${people} ${people === 1 ? "person" : "people"} pinned where they stood, on a ${(court?.label ?? "beach court").toLowerCase()}.`,
    `Each earlier movement became one step (${steps} in all): a ball movement became a pass, or a toss when a coach feeds; a player movement became a move.`,
    "Phase timing, rotations and notes from the earlier format did not come across. Check each step and write the objective before you save.",
  ];
}

/** True when the scene came from the converter and hasn't been saved since. */
export function isConverted(doc: SceneDoc): boolean {
  return isRecord(doc.meta) && doc.meta.converted === true;
}

/**
 * Reads pasted or uploaded text: a v2 scene as it is; an older drill (its
 * scene, or the whole drill the earlier studio saved) through the
 * converter. JSON only, never executed, at most 64 KB.
 */
export function importScene(text: string): SceneImport {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, message: "Paste a drill first." };
  if (trimmed.length > TRAINING_SCENE_MAX_BYTES) {
    return { ok: false, message: "That is larger than 64 KB." };
  }
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      message: "That isn't a Duna drill. Check for a missing comma or quote.",
    };
  }
  if (!isRecord(value)) {
    return { ok: false, message: "A drill is a JSON object ({ … })." };
  }
  if (value.schema === TRAINING_SCENE_SCHEMA_ID) {
    return { ok: true, doc: value, notes: [] };
  }
  const older = isRecord(value.scene) ? value.scene : value;
  const converted = convertLegacyTrainingScene(older, {
    ...(typeof value.title === "string" ? { title: value.title } : {}),
    ...(typeof value.purpose === "string" ? { objective: value.purpose } : {}),
    ...(typeof value.durationMinutes === "number"
      ? { durationMinutes: value.durationMinutes }
      : {}),
  });
  if (!converted) {
    return {
      ok: false,
      message:
        "Duna can't read that drill: it has neither a scene nor the earlier drawing's positions.",
    };
  }
  return { ok: true, doc: converted, notes: conversionNotes(converted) };
}

/* ------------------------------------------------------------ history */

export interface History<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
  /** The last change's coalescing key: typing into one field is one undo. */
  readonly key?: string;
}

export const HISTORY_LIMIT = 100;

export function historyOf<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Records a change. With `key`, a change right after another with the same
 * key replaces it (typing a caption is one step to undo, not one per key).
 */
export function commit<T>(
  history: History<T>,
  next: T,
  key?: string,
): History<T> {
  if (same(history.present, next)) return history;
  if (key !== undefined && history.key === key) {
    return { ...history, present: next, future: [] };
  }
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    ...(key === undefined ? {} : { key }),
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
  const [following, ...rest] = history.future;
  if (following === undefined) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: following,
    future: rest,
  };
}

/** Ctrl or Cmd, so the shortcuts work on Linux and Windows as on a Mac. */
export function historyShortcut(event: {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}): "undo" | "redo" | undefined {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return undefined;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && !event.shiftKey) return "redo";
  return undefined;
}
