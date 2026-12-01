"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  assetWords,
  canTurn,
  gridFor,
  normalizeAngle,
  type Frame,
  type LayoutAsset,
  type Placed,
} from "./layout-model";

/** What is behind the elements. */
export type CanvasBackground =
  | { readonly kind: "grid" }
  | { readonly kind: "image"; readonly url: string; readonly alt: string };

export interface LayoutCanvasProps {
  readonly frame: Frame;
  readonly assets: readonly LayoutAsset[];
  readonly selectedId?: string;
  /** Nothing can be moved, turned or removed (a published version, a preview). */
  readonly readOnly: boolean;
  readonly background: CanvasBackground;
  /** Names the canvas: "Draft layout of Sunset Courts". */
  readonly label: string;
  /** What is happening on a court now, by court id: "A vs B · 1–0". */
  readonly liveByCourt?: Readonly<Record<string, string>>;
  readonly onSelect: (assetId: string | undefined) => void;
  /** `merge` folds the change into the one before (a drag, held arrow keys). */
  readonly onChange?: (asset: LayoutAsset, merge: boolean) => void;
  readonly onRemove?: (assetId: string) => void;
  /** Moves the map under the canvas by canvas units (satellite layouts). */
  readonly onPan?: (dx: number, dy: number) => void;
  readonly onZoom?: (by: number) => void;
  readonly onBackgroundError?: () => void;
}

type Drag =
  | {
      readonly mode: "move";
      readonly assetId: string;
      x: number;
      y: number;
      moved: boolean;
    }
  | { readonly mode: "turn"; readonly assetId: string; moved: boolean }
  | { readonly mode: "pan"; readonly startX: number; readonly startY: number };

const points = (corners: readonly (readonly [number, number])[]) =>
  corners.map(([x, y]) => `${x},${y}`).join(" ");

function Shape({
  at,
  extra,
  className,
}: {
  readonly at: Placed;
  readonly extra: boolean;
  readonly className: string;
}) {
  const bx = extra ? at.bufferX : 0;
  const by = extra ? at.bufferY : 0;
  if (at.shape === "polygon" && at.points) {
    return extra ? null : (
      <polygon className={className} points={points(at.points)} />
    );
  }
  if (at.shape === "circle") {
    return (
      <circle className={className} cx={at.cx} cy={at.cy} r={at.radius + by} />
    );
  }
  return (
    <rect
      className={className}
      height={at.height + by * 2}
      width={at.width + bx * 2}
      x={at.cx - at.width / 2 - bx}
      y={at.cy - at.height / 2 - by}
    />
  );
}

/**
 * The layout as a drawing a person can work on with a mouse, a finger or
 * the keyboard. Every element is a button: Tab reaches it, Enter selects
 * it, the arrow keys move it (Shift for bigger steps), [ and ] turn it, and
 * Delete takes it off the draft. Dragging moves it; the round handle on the
 * selected element turns it. With nothing selected, dragging the background
 * moves the map (satellite layouts).
 */
export function LayoutCanvas({
  frame,
  assets,
  selectedId,
  readOnly,
  background,
  label,
  liveByCourt = {},
  onSelect,
  onChange,
  onRemove,
  onPan,
  onZoom,
  onBackgroundError,
}: LayoutCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  // Canvas units per screen pixel: handles and labels keep a readable,
  // touchable size however small the canvas is drawn.
  const [unitsPerPixel, setUnitsPerPixel] = useState(1);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const width = svg.getBoundingClientRect().width;
      if (width > 0) setUnitsPerPixel(frame.width / width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [frame.width]);

  const editable = !readOnly && Boolean(onChange);
  const px = (pixels: number) => pixels * unitsPerPixel;

  function canvasPoint(event: { clientX: number; clientY: number }) {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return undefined;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix.inverse(),
    );
    return { x: point.x, y: point.y };
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current) return;
    const point = canvasPoint(event);
    if (!point) return;
    if (current.mode === "pan") {
      setPanOffset({
        x: point.x - current.startX,
        y: point.y - current.startY,
      });
      return;
    }
    const asset = assets.find((item) => item.id === current.assetId);
    if (!asset || !onChange) return;
    if (current.mode === "move") {
      const dx = point.x - current.x;
      const dy = point.y - current.y;
      if (!current.moved && Math.hypot(dx, dy) < px(3)) return;
      onChange(
        { ...asset, geometry: frame.moveBy(asset.geometry, dx, dy) },
        current.moved,
      );
      current.x = point.x;
      current.y = point.y;
      current.moved = true;
      return;
    }
    const at = frame.place(asset.geometry);
    const pointer =
      (Math.atan2(point.y - at.cy, point.x - at.cx) * 180) / Math.PI;
    // The handle sits on the top right corner of the unturned shape.
    const corner = (Math.atan2(-at.height / 2, at.width / 2) * 180) / Math.PI;
    // Snaps to whole degrees; within 3° of a quarter turn it snaps to it.
    const raw = normalizeAngle(pointer - corner);
    const quarter = Math.round(raw / 90) * 90;
    const angle = Math.abs(raw - quarter) < 3 ? quarter : Math.round(raw);
    onChange(
      { ...asset, geometry: frame.turnTo(asset.geometry, angle) },
      current.moved,
    );
    current.moved = true;
  }

  function endDrag() {
    const current = drag.current;
    drag.current = undefined;
    if (current?.mode !== "pan") return;
    const { x, y } = panOffset;
    setPanOffset({ x: 0, y: 0 });
    if (Math.hypot(x, y) >= px(3)) onPan?.(-x, -y);
    else onSelect(undefined);
  }

  function onAssetKey(
    event: ReactKeyboardEvent<SVGGElement>,
    asset: LayoutAsset,
  ) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(asset.id);
      return;
    }
    if (event.key === "Escape") {
      onSelect(undefined);
      return;
    }
    if (!editable || !onChange || asset.locked) return;
    const step = event.shiftKey ? frame.step.large : frame.step.small;
    const move: Record<string, readonly [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const by = move[event.key];
    if (by) {
      event.preventDefault();
      onSelect(asset.id);
      onChange(
        { ...asset, geometry: frame.moveBy(asset.geometry, by[0], by[1]) },
        event.repeat,
      );
      return;
    }
    if ((event.key === "[" || event.key === "]") && canTurn(asset)) {
      event.preventDefault();
      const turn = (event.shiftKey ? 15 : 5) * (event.key === "[" ? -1 : 1);
      const at = frame.place(asset.geometry);
      onSelect(asset.id);
      onChange(
        {
          ...asset,
          geometry: frame.turnTo(asset.geometry, at.angle + turn),
        },
        event.repeat,
      );
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && onRemove) {
      event.preventDefault();
      onRemove(asset.id);
    }
  }

  const grid = frame.metersPerUnit ? gridFor(frame.metersPerUnit) : undefined;
  const gridUnits = grid?.units ?? 50;
  const patternId = `lay-grid-${frame.space}`;
  // The selected element is drawn last so its handle is never covered.
  const ordered = [...assets].sort(
    (a, b) => Number(a.id === selectedId) - Number(b.id === selectedId),
  );

  return (
    <div
      aria-label={
        onPan
          ? `${label}. With the map itself in focus, the arrow keys move the view and plus and minus zoom.`
          : label
      }
      className="lay-canvas"
      data-readonly={readOnly || undefined}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || !onPan) return;
        const step = 60;
        const move: Record<string, readonly [number, number]> = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, -step],
          ArrowDown: [0, step],
        };
        const by = move[event.key];
        if (by) {
          event.preventDefault();
          onPan(by[0], by[1]);
        } else if (event.key === "+" || event.key === "=") {
          event.preventDefault();
          onZoom?.(0.5);
        } else if (event.key === "-") {
          event.preventDefault();
          onZoom?.(-0.5);
        }
      }}
      role="group"
      tabIndex={onPan ? 0 : undefined}
    >
      <svg
        aria-label="Courts and spaces"
        className="lay-canvas__svg"
        role="group"
        onPointerCancel={endDrag}
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget && drag.current) return;
          const point = canvasPoint(event);
          if (!point) return;
          if (!onPan) {
            onSelect(undefined);
            return;
          }
          drag.current = { mode: "pan", startX: point.x, startY: point.y };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        preserveAspectRatio="xMidYMid meet"
        ref={svgRef}
        viewBox={`0 0 ${frame.width} ${frame.height}`}
      >
        <defs>
          <pattern
            height={gridUnits}
            id={patternId}
            patternUnits="userSpaceOnUse"
            width={gridUnits}
            x={frame.width / 2}
            y={frame.height / 2}
          >
            <path
              className="lay-canvas__gridline"
              d={`M ${gridUnits} 0 L 0 0 0 ${gridUnits}`}
            />
          </pattern>
        </defs>
        <g
          pointerEvents="none"
          transform={`translate(${panOffset.x} ${panOffset.y})`}
        >
          <rect
            className="lay-canvas__ground"
            height={frame.height}
            width={frame.width}
          />
          {background.kind === "image" ? (
            <image
              aria-label={background.alt}
              height={frame.height}
              href={background.url}
              onError={onBackgroundError}
              preserveAspectRatio={
                frame.space === "geo" ? "xMidYMid slice" : "xMidYMid meet"
              }
              width={frame.width}
            />
          ) : (
            <rect
              fill={`url(#${patternId})`}
              height={frame.height * 3}
              width={frame.width * 3}
              x={-frame.width}
              y={-frame.height}
            />
          )}
        </g>
        <g transform={`translate(${panOffset.x} ${panOffset.y})`}>
          {ordered.map((asset) => {
            const at = frame.place(asset.geometry);
            const selected = asset.id === selectedId;
            const live = asset.courtId ? liveByCourt[asset.courtId] : undefined;
            const movable = editable && !asset.locked;
            const code = asset.identifierCode;
            const roomy = Math.min(at.width, at.height) > px(44);
            return (
              <g
                aria-label={`${asset.label}: ${assetWords(asset)}${live ? `. In play now: ${live}` : ""}`}
                aria-pressed={selected}
                className={`lay-asset lay-asset--${asset.appearance.palette}`}
                data-live={live ? "" : undefined}
                data-locked={asset.locked || undefined}
                data-movable={movable || undefined}
                data-selected={selected || undefined}
                key={asset.id}
                onKeyDown={(event) => onAssetKey(event, asset)}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  onSelect(asset.id);
                  if (!movable) return;
                  const point = canvasPoint(event);
                  if (!point) return;
                  drag.current = {
                    mode: "move",
                    assetId: asset.id,
                    x: point.x,
                    y: point.y,
                    moved: false,
                  };
                  svgRef.current?.setPointerCapture(event.pointerId);
                }}
                role="button"
                tabIndex={0}
              >
                <g transform={`rotate(${at.angle} ${at.cx} ${at.cy})`}>
                  <Shape at={at} className="lay-asset__buffer" extra />
                  <Shape at={at} className="lay-asset__core" extra={false} />
                  {selected && movable && canTurn(asset) ? (
                    <g
                      aria-hidden="true"
                      className="lay-asset__turn"
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        drag.current = {
                          mode: "turn",
                          assetId: asset.id,
                          moved: false,
                        };
                        svgRef.current?.setPointerCapture(event.pointerId);
                      }}
                    >
                      {/* A 48 px target around a 24 px handle. */}
                      <circle
                        className="lay-asset__turn-target"
                        cx={at.cx + at.width / 2}
                        cy={at.cy - at.height / 2}
                        r={px(24)}
                      />
                      <circle
                        className="lay-asset__turn-handle"
                        cx={at.cx + at.width / 2}
                        cy={at.cy - at.height / 2}
                        r={px(11)}
                      />
                    </g>
                  ) : null}
                </g>
                <text
                  className="lay-asset__label"
                  fontSize={px(code && roomy ? 16 : 12)}
                  textAnchor="middle"
                  x={at.cx}
                  y={at.cy + px(code && roomy ? 2 : 4)}
                >
                  {code ?? (roomy ? asset.label : "")}
                </text>
                {code && roomy ? (
                  <text
                    className="lay-asset__name"
                    fontSize={px(12)}
                    textAnchor="middle"
                    x={at.cx}
                    y={at.cy + px(18)}
                  >
                    {asset.label.length > 18
                      ? `${asset.label.slice(0, 17)}…`
                      : asset.label}
                  </text>
                ) : null}
                <title>{`${asset.label}${code ? ` (${code})` : ""}${live ? `. In play now: ${live}` : ""}`}</title>
              </g>
            );
          })}
        </g>
        {grid ? (
          <g aria-hidden="true" className="lay-canvas__scale">
            <rect
              height={px(26)}
              rx={px(6)}
              width={grid.units + px(20)}
              x={px(10)}
              y={frame.height - px(36)}
            />
            <path
              d={`M ${px(20)} ${frame.height - px(16)} h ${grid.units}`}
              strokeWidth={px(2)}
            />
            <text
              fontSize={px(12)}
              x={px(20)}
              y={frame.height - px(21)}
            >{`${grid.meters} m`}</text>
          </g>
        ) : null}
      </svg>
    </div>
  );
}
