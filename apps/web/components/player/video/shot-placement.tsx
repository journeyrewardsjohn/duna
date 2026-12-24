"use client";

/**
 * The shot placement map: one side of the court from above, a dot for every
 * ball, filled when it landed in and hollow when it landed out. The shares
 * across and deep or short follow whatever the filters leave on the court.
 * Nothing is drawn that the report did not return.
 */
import {
  type CourtHalf,
  landingsInHalf,
  OUT_MARGIN_METERS,
  PLACEMENT_SHOT_LABELS,
  type PlacementCall,
  type PlacementShot,
  placementShares,
  placementSummary,
  type ShotLanding,
} from "@duna/core/shot-placement";
import { Segmented, Surface } from "@duna/ui/tideline";
import { useMemo, useState } from "react";

const SHOTS = Object.keys(PLACEMENT_SHOT_LABELS) as readonly PlacementShot[];
const CALLS: readonly PlacementCall[] = ["in", "out"];
const CALL_LABELS = { in: "In", out: "Out" } as const;

/** Drawing units per metre, and the room kept around the lines. */
const UNIT = 50;
const SIDE = OUT_MARGIN_METERS * UNIT * 0.62;

function toggled<T>(set: ReadonlySet<T>, value: T): ReadonlySet<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export function ShotPlacement({
  landings,
  court,
}: {
  readonly landings: readonly ShotLanding[];
  readonly court: {
    readonly widthMeters: number;
    readonly lengthMeters: number;
  };
}) {
  const [half, setHalf] = useState<CourtHalf>(() =>
    landings.length > 0 && landingsInHalf(landings, court, "far").length === 0
      ? "near"
      : "far",
  );
  const [hiddenShots, setHiddenShots] = useState<ReadonlySet<PlacementShot>>(
    new Set(),
  );
  const [hiddenCalls, setHiddenCalls] = useState<ReadonlySet<PlacementCall>>(
    new Set(),
  );
  const shown = useMemo(
    () =>
      landingsInHalf(landings, court, half).filter(
        (landing) =>
          !hiddenShots.has(landing.shot) && !hiddenCalls.has(landing.call),
      ),
    [landings, court, half, hiddenShots, hiddenCalls],
  );
  const shares = placementShares(shown, court, half);
  const summary = placementSummary(shares);
  const shots = SHOTS.filter((shot) =>
    landings.some((landing) => landing.shot === shot),
  );
  const verified = shown.filter(
    (landing) => landing.confidence === "verified",
  ).length;

  const width = court.widthMeters * UNIT;
  const depth = (court.lengthMeters / 2) * UNIT;
  const top = SIDE;
  const left = SIDE;
  const boxWidth = width + SIDE * 2;
  const boxHeight = depth + SIDE + 40;
  // The far side keeps the net at the bottom of the picture; the near side is
  // turned round so the net is at the bottom there too.
  const place = (landing: ShotLanding) => {
    const x = left + landing.xMeters * UNIT;
    const y = landing.yMeters * UNIT;
    return half === "far"
      ? { x, y: top + y }
      : { x: left + width - landing.xMeters * UNIT, y: top + depth * 2 - y };
  };
  const clamp = (value: number, high: number) =>
    Math.max(12, Math.min(high - 12, value));

  return (
    <Surface className="td vd-shots" data-theme="dark" variant="night-court">
      <div className="vd-shots__head">
        <h3 className="pp-h3">Shot placement</h3>
        <Segmented
          aria-label="Side of the court"
          onValueChange={(value) => setHalf(value as CourtHalf)}
          options={[
            { value: "far", label: "Opponent’s side" },
            { value: "near", label: "Your side" },
          ]}
          value={half}
        />
      </div>
      <svg
        aria-label={summary}
        className="vd-shots__court"
        role="img"
        viewBox={`-64 -34 ${boxWidth + 64} ${boxHeight + 34}`}
      >
        <path
          className="vd-shots__zone"
          d={[
            `M${left + width / 3} 0V${top + depth}`,
            `M${left + (width * 2) / 3} 0V${top + depth}`,
            `M-4 ${top + depth / 2}H${left + width + 40}`,
          ].join("")}
        />
        <path
          className="vd-shots__line"
          d={`M${left} ${top + depth}V${top}H${left + width}V${top + depth}`}
        />
        <path
          className="vd-shots__net"
          d={`M${left - 30} ${top + depth}H${left + width + 30}`}
        />
        {shares.across?.map((share, index) => (
          <text
            className="vd-shots__share"
            key={index}
            textAnchor="middle"
            x={left + (width * (index * 2 + 1)) / 6}
            y={-8}
          >
            {share}%
          </text>
        ))}
        {shares.depth ? (
          <>
            <text
              className="vd-shots__share"
              textAnchor="middle"
              x={-34}
              y={top + depth / 4 + 8}
            >
              {shares.depth.deep}%
            </text>
            <text
              className="vd-shots__share"
              textAnchor="middle"
              x={-34}
              y={top + (depth * 3) / 4 + 8}
            >
              {shares.depth.short}%
            </text>
          </>
        ) : null}
        {shown.map((landing) => {
          const point = place(landing);
          return (
            <circle
              className="vd-shots__ball"
              cx={clamp(point.x, boxWidth)}
              cy={clamp(point.y, boxHeight)}
              data-call={landing.call}
              data-sure={landing.confidence === "low" ? "low" : undefined}
              data-shot={landing.shot}
              key={landing.id}
              r={landing.call === "in" ? 9 : 8}
            />
          );
        })}
        <text
          className="vd-shots__netname"
          textAnchor="middle"
          x={left + width / 2}
          y={top + depth + 30}
        >
          Net
        </text>
      </svg>
      <div aria-label="Show on the map" className="vd-shots__keys" role="group">
        {shots.map((shot) => (
          <button
            aria-pressed={!hiddenShots.has(shot)}
            className="vd-shots__key"
            key={shot}
            onClick={() => setHiddenShots((current) => toggled(current, shot))}
            type="button"
          >
            <i aria-hidden="true" data-shot={shot} />
            {PLACEMENT_SHOT_LABELS[shot]}
          </button>
        ))}
        {CALLS.map((call) => (
          <button
            aria-pressed={!hiddenCalls.has(call)}
            className="vd-shots__key"
            key={call}
            onClick={() => setHiddenCalls((current) => toggled(current, call))}
            type="button"
          >
            <i aria-hidden="true" data-call={call} />
            {CALL_LABELS[call]}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="vd-shots__text">
        {summary}
        {shown.length > 0
          ? ` ${verified} confirmed by a person, ${shown.length - verified} read from the video.`
          : ""}
      </p>
    </Surface>
  );
}
