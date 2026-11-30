"use client";

import {
  buildDrawing,
  buildTimeline,
  type Drawing,
  prepareTrainingScene,
  SceneSvg,
} from "@duna/ui/tideline/training-scene";
import {
  type KeyboardEvent,
  type PointerEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  canvasScene,
  editorBounds,
  placeWords,
  type Point,
  type SceneDoc,
  sceneCourt,
  slotsOf,
  stepsOf,
  targetWords,
  thingsOf,
} from "./scene-draft";

/**
 * The drill editor's court (H-DRILL): the design system's own drawing (the
 * SVG the scene player animates, from the same timeline), with a layer of
 * real buttons over every person, piece of equipment and pinned path end.
 * Pointer: drag to place, click to pick. Keyboard: Tab to a mark, arrows to
 * move it (half a metre; Shift for 10 cm), Delete to remove it. Everything
 * here also exists as a list beside it.
 */

export type CourtTool =
  | { readonly kind: "select" }
  | {
      readonly kind: "add";
      readonly what: "player-A" | "player-B" | "coach" | NewThingKind;
    }
  | { readonly kind: "draw"; readonly verb: string };

type NewThingKind = "target" | "cone" | "box" | "cart";

export type CourtSelection =
  | { readonly kind: "item"; readonly id: string }
  | {
      readonly kind: "action";
      readonly step: number;
      readonly index: number;
    };

export interface DrillCourtProps {
  readonly doc: SceneDoc;
  /** The step being drawn; undefined is the setup (where everyone starts). */
  readonly step?: number;
  readonly tool: CourtTool;
  readonly selection?: CourtSelection;
  /** The person a path starts from, chosen but not yet aimed. */
  readonly pendingActor?: string;
  readonly label: string;
  readonly onSelect: (selection: CourtSelection | undefined) => void;
  readonly onPendingActor: (slot: string | undefined) => void;
  /** Adds what the tool holds at a point. */
  readonly onPlace: (point: Point) => void;
  /** Moves a person or a thing; `final` on release (one undo step). */
  readonly onMove: (id: string, point: Point, final: boolean) => void;
  readonly onNudge: (id: string, delta: Point) => void;
  readonly onRemove: (id: string) => void;
  /** Draws a path from `actor` to a person or a point. */
  readonly onDraw: (actor: string, to: unknown) => void;
  /** Moves the pinned end of an action in this step. */
  readonly onMoveTarget: (index: number, point: Point, final: boolean) => void;
}

/** Page units to metres (the inverse of the drawing's landscape projection). */
function toMetres(
  drawing: Drawing,
  rect: DOMRect,
  clientX: number,
  clientY: number,
): Point {
  const { projection } = drawing;
  const px = ((clientX - rect.left) / rect.width) * projection.width;
  const py = ((clientY - rect.top) / rect.height) * projection.height;
  return {
    x: py / projection.scale + projection.bounds.x0,
    y: px / projection.scale + projection.bounds.y0,
  };
}

const ARROWS: Record<string, Point> = {
  // Landscape: the net runs top to bottom; side B is to the right.
  ArrowRight: { x: 0, y: 1 },
  ArrowLeft: { x: 0, y: -1 },
  ArrowDown: { x: 1, y: 0 },
  ArrowUp: { x: -1, y: 0 },
};

export function arrowDelta(event: {
  readonly key: string;
  readonly shiftKey: boolean;
}): Point | undefined {
  const direction = ARROWS[event.key];
  if (!direction) return undefined;
  const size = event.shiftKey ? 0.1 : 0.5;
  return { x: direction.x * size, y: direction.y * size };
}

interface Handle {
  readonly key: string;
  readonly id: string;
  readonly kind: "person" | "thing" | "target";
  readonly at: { readonly x: number; readonly y: number };
  readonly name: string;
  readonly actionIndex?: number;
  readonly movable: boolean;
}

export function DrillCourt({
  doc,
  step,
  tool,
  selection,
  pendingActor,
  label,
  onSelect,
  onPendingActor,
  onPlace,
  onMove,
  onNudge,
  onRemove,
  onDraw,
  onMoveTarget,
}: DrillCourtProps) {
  const id = useId().replaceAll(":", "");
  const layer = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{
    readonly handle: Handle;
    readonly startX: number;
    readonly startY: number;
    readonly moved: boolean;
  }>();

  const view = useMemo(() => {
    const canvas = canvasScene(doc);
    if (!canvas) return undefined;
    const prepared = prepareTrainingScene(canvas.scene);
    if (!prepared.ok) return undefined;
    const timeline = buildTimeline(prepared.scene);
    const drawsSteps = canvas.steps;
    const item =
      step === undefined || !drawsSteps
        ? undefined
        : timeline.items.findIndex(
            (entry) =>
              entry.kind === "step" &&
              entry.rep === 0 &&
              entry.stepIndex === step,
          );
    const drawing = buildDrawing(timeline, {
      orientation: "landscape",
      bounds: editorBounds(doc),
      ...(item !== undefined && item >= 0 ? { item } : {}),
    });
    return { drawing, resolved: prepared.scene.resolved, drawsSteps };
  }, [doc, step]);

  const handles = useMemo((): Handle[] => {
    if (!view) return [];
    const { drawing } = view;
    const slots = new Map(slotsOf(doc).map((slot) => [slot.id, slot]));
    const things = new Map(thingsOf(doc).map((thing) => [thing.id, thing]));
    const setup = step === undefined;
    const people = drawing.people.flatMap((person): Handle[] => {
      const slot = slots.get(person.slot);
      if (!slot) return [];
      const side = slot.side === "neutral" ? "off court" : `side ${slot.side}`;
      return [
        {
          key: `person-${person.slot}`,
          id: person.slot,
          kind: "person",
          at: person.at,
          movable: setup,
          name: `${slot.label}${slot.role && slot.role !== slot.label ? `, ${slot.role}` : ""}, ${slot.kind === "coach" ? "coach, " : ""}${side}, at ${placeWords(doc, slot.id)}`,
        },
      ];
    });
    const equipment = [...drawing.equipment, ...drawing.supply].flatMap(
      (thing): Handle[] => {
        const entry = things.get(thing.id);
        if (!entry) return [];
        return [
          {
            key: `thing-${thing.id}`,
            id: thing.id,
            kind: "thing",
            at: thing.at,
            movable: setup,
            name: `${entry.label}, at ${placeWords(doc, thing.id)}`,
          },
        ];
      },
    );
    const targets: Handle[] = [];
    if (step !== undefined && view.drawsSteps) {
      const authored = stepsOf(doc)[step]?.actions ?? [];
      const resolved = view.resolved.steps[step]?.actions ?? [];
      authored.forEach((action, index) => {
        const to = action.to;
        const point = resolved[index]?.to;
        if (
          !point ||
          to === undefined ||
          (typeof to === "object" && to !== null && "slot" in to)
        ) {
          return;
        }
        targets.push({
          key: `target-${index}`,
          id: `target-${index}`,
          kind: "target",
          actionIndex: index,
          at: drawing.projection.at(point),
          movable: true,
          name: `End of path ${index + 1}: ${targetWords(doc, to)}`,
        });
      });
    }
    return [...equipment, ...people, ...targets];
  }, [doc, step, view]);

  if (!view) {
    return (
      <div className="de-court de-court--empty" role="status">
        <p className="tr-quiet">
          The court can't be drawn until the problems below are fixed.
        </p>
      </div>
    );
  }

  const { drawing } = view;
  const percent = (at: { readonly x: number; readonly y: number }) => ({
    left: `${(at.x / drawing.projection.width) * 100}%`,
    top: `${(at.y / drawing.projection.height) * 100}%`,
  });
  const metresAt = (event: { clientX: number; clientY: number }) => {
    const rect = layer.current?.getBoundingClientRect();
    return rect
      ? toMetres(drawing, rect, event.clientX, event.clientY)
      : undefined;
  };

  const pick = (handle: Handle) => {
    if (tool.kind === "draw" && step !== undefined) {
      if (handle.kind === "target") return;
      if (!pendingActor) {
        if (handle.kind === "person") onPendingActor(handle.id);
        return;
      }
      if (handle.kind === "person") {
        if (handle.id !== pendingActor)
          onDraw(pendingActor, { slot: handle.id });
        return;
      }
      const at = view.resolved.equipment
        .concat(view.resolved.supply)
        .find((thing) => thing.id === handle.id);
      if (at) onDraw(pendingActor, { x: at.x, y: at.y });
      return;
    }
    if (
      handle.kind === "target" &&
      handle.actionIndex !== undefined &&
      step !== undefined
    ) {
      onSelect({ kind: "action", step, index: handle.actionIndex });
      return;
    }
    onSelect({ kind: "item", id: handle.id });
  };

  const onLayerPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const point = metresAt(event);
    if (!point) return;
    if (tool.kind === "add" && step === undefined) {
      onPlace(point);
      return;
    }
    if (tool.kind === "draw" && step !== undefined && pendingActor) {
      onDraw(pendingActor, { x: point.x, y: point.y });
      return;
    }
    onSelect(undefined);
  };

  const onHandlePointerDown = (
    event: PointerEvent<HTMLButtonElement>,
    handle: Handle,
  ) => {
    if (event.button !== 0 || !handle.movable || tool.kind === "draw") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      handle,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    });
  };

  const onHandlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const far =
      Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4;
    if (!drag.moved && !far) return;
    const point = metresAt(event);
    if (!point) return;
    if (!drag.moved) setDrag({ ...drag, moved: true });
    if (drag.handle.kind === "target") {
      onMoveTarget(drag.handle.actionIndex!, point, false);
    } else {
      onMove(drag.handle.id, point, false);
    }
  };

  const onHandlePointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const point = metresAt(event);
    if (drag.moved && point) {
      if (drag.handle.kind === "target") {
        onMoveTarget(drag.handle.actionIndex!, point, true);
      } else {
        onMove(drag.handle.id, point, true);
      }
    }
    setDrag(undefined);
  };

  const onHandleKey = (
    event: KeyboardEvent<HTMLButtonElement>,
    handle: Handle,
  ) => {
    const delta = arrowDelta(event);
    if (delta && handle.movable) {
      event.preventDefault();
      if (handle.kind === "target" && handle.actionIndex !== undefined) {
        const point =
          view.resolved.steps[step!]?.actions[handle.actionIndex]?.to;
        if (point) {
          onMoveTarget(
            handle.actionIndex,
            { x: point.x + delta.x, y: point.y + delta.y },
            true,
          );
        }
      } else {
        onNudge(handle.id, delta);
      }
      return;
    }
    if (
      (event.key === "Delete" || event.key === "Backspace") &&
      handle.kind !== "target" &&
      step === undefined
    ) {
      event.preventDefault();
      onRemove(handle.id);
    }
  };

  const help =
    step === undefined
      ? tool.kind === "add"
        ? "Click the court where it goes, or press Enter on the Add button to place it beside the others."
        : "Drag people and equipment, or Tab to one and use the arrow keys (Shift for 10 cm). Delete removes it."
      : tool.kind === "draw"
        ? pendingActor
          ? "Now click who or where the ball or the run goes. Escape stops drawing."
          : "Click who starts this action."
        : "Pick a step's action on the court or in the list. Drag a path's end to move it.";

  return (
    <div className="td-scene de-court" data-tool={tool.kind}>
      <div
        className="td-scene__canvas de-court__canvas"
        style={{
          aspectRatio: `${drawing.projection.width} / ${drawing.projection.height}`,
        }}
      >
        <SceneSvg
          className="td-scene__svg"
          drawing={drawing}
          idPrefix={`${id}-court`}
        />
        <div
          aria-describedby={`${id}-help`}
          aria-label={label}
          className="de-court__layer"
          onPointerDown={onLayerPointerDown}
          ref={layer}
          role="group"
        >
          {handles.map((handle) => {
            const selected =
              (selection?.kind === "item" && selection.id === handle.id) ||
              (selection?.kind === "action" &&
                handle.kind === "target" &&
                selection.index === handle.actionIndex);
            return (
              <button
                aria-describedby={`${id}-help`}
                aria-label={handle.name}
                aria-pressed={selected}
                className="de-court__handle"
                data-kind={handle.kind}
                data-pending={pendingActor === handle.id || undefined}
                data-dragging={drag?.handle.key === handle.key || undefined}
                key={handle.key}
                onClick={() => {
                  if (drag?.moved) return;
                  pick(handle);
                }}
                onKeyDown={(event) => onHandleKey(event, handle)}
                onPointerCancel={() => setDrag(undefined)}
                onPointerDown={(event) => onHandlePointerDown(event, handle)}
                onPointerMove={onHandlePointerMove}
                onPointerUp={onHandlePointerUp}
                style={percent(handle.at)}
                type="button"
              />
            );
          })}
        </div>
      </div>
      <p className="tr-quiet de-court__help" id={`${id}-help`}>
        {help}
      </p>
      <span className="td-sr">{`${sceneCourt(doc).noCourt ? "Open space" : "Court"}: side A on the left, side B on the right.`}</span>
    </div>
  );
}
