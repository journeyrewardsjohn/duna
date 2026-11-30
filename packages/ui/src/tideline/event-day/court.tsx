import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cx } from "../base/cx";
import {
  type CourtMapInput,
  courtMapCells,
  courtMapSummary,
  type StatusTone,
} from "./event-day-core";
import { NumberRoll } from "./number-roll";
import { StatusChip } from "./status-chip";

export interface CourtMapProps
  extends CourtMapInput, Omit<ComponentProps<"figure">, "children"> {
  /** Courts per row. Default 8. */
  columns?: number;
  /** What is at the start of the first row: "Pier end". */
  startLabel?: string;
  /** What is at the end of the first row: "Check-in tent". */
  endLabel?: string;
  /** A line under the map: "Courts 1 to 8, north row". */
  caption?: ReactNode;
}

/**
 * The venue's courts as a small grid: the viewer's court is lifted, courts
 * in play carry the live dot. The grid is a picture; its text equivalent
 * ("16 courts. Your court is 7. Courts 4, 9 and 12 are in play.") is what
 * screen readers get, and it is the same sentence native reads out.
 */
export function CourtMap({
  courts,
  mine,
  live,
  columns = 8,
  startLabel,
  endLabel,
  caption,
  className,
  style,
  ...props
}: CourtMapProps) {
  const input = { courts, mine, live };
  const cells = courtMapCells(input);
  const ends =
    startLabel && endLabel
      ? ` The row runs from ${startLabel} to ${endLabel}.`
      : "";
  return (
    <figure
      className={cx("td-courtmap", className)}
      style={{ "--td-courtmap-columns": columns, ...style } as CSSProperties}
      {...props}
    >
      <p className="td-sr">
        {courtMapSummary(input)}
        {ends}
      </p>
      {startLabel || endLabel ? (
        <div aria-hidden="true" className="td-courtmap__ends">
          <span>{startLabel}</span>
          <span>{endLabel}</span>
        </div>
      ) : null}
      <div aria-hidden="true" className="td-courtmap__grid">
        {cells.map((cell) => (
          <span
            className={cx(
              "td-courtmap__court td-num",
              cell.mine && "td-courtmap__court--mine",
            )}
            key={cell.id}
          >
            {cell.label}
            {cell.live ? <i className="td-courtmap__live-dot" /> : null}
          </span>
        ))}
      </div>
      {caption ? (
        <figcaption className="td-courtmap__caption">{caption}</figcaption>
      ) : null}
    </figure>
  );
}

export interface CourtCardTeam {
  name: string;
  score?: number | string;
}

export interface CourtCardProps {
  court: number | string;
  /** The court's state in words, with its tone. */
  status: { tone?: StatusTone; label: string };
  /** The two teams on it, with the current set's points when in play. */
  teams?: readonly CourtCardTeam[];
  /** One quiet line: "Coed AA semifinal", "Free until 4:10 PM". */
  note?: ReactNode;
  /** `open` is a free court; `delayed` is running late. */
  look?: "default" | "open" | "delayed";
  /** Marks the card as the one whose detail is open. */
  selected?: boolean;
  /** Makes the card a button that opens the court. */
  onSelect?: () => void;
  className?: string;
}

/**
 * One court on the event-day desk: its number, its state in words, who is
 * on it and the score. Sixteen of them make the desk. With `onSelect` the
 * whole card is one button with one spoken sentence.
 */
export function CourtCard({
  court,
  status,
  teams = [],
  note,
  look = "default",
  selected = false,
  onSelect,
  className,
}: CourtCardProps) {
  const classes = cx(
    "td-courtcard",
    look !== "default" && `td-courtcard--${look}`,
    status.tone === "live" && "td-courtcard--live",
    selected && "td-courtcard--selected",
    className,
  );
  const body = (
    <>
      <span className="td-courtcard__head">
        <span className="td-courtcard__number td-num">
          <span className="td-sr">Court </span>
          {court}
        </span>
        <StatusChip size="sm" tone={status.tone}>
          {status.label}
        </StatusChip>
      </span>
      {teams.map((team) => (
        <span className="td-courtcard__team" key={team.name}>
          <span className="td-courtcard__name">{team.name}</span>
          {team.score === undefined ? null : (
            <NumberRoll className="td-courtcard__score" value={team.score} />
          )}
        </span>
      ))}
      {note ? <span className="td-courtcard__note">{note}</span> : null}
    </>
  );
  if (onSelect) {
    return (
      <button
        aria-pressed={selected}
        className={classes}
        onClick={onSelect}
        type="button"
      >
        {body}
      </button>
    );
  }
  return <div className={classes}>{body}</div>;
}
