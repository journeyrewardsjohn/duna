"use client";

import { type ComponentProps, useState } from "react";
import { cx } from "../base/cx";
import {
  formatDiff,
  poolChanges,
  type PoolRow,
  poolRowLabel,
  type PoolStanding,
  poolStandings,
} from "./event-day-core";
import { NumberRoll } from "./number-roll";

export interface PoolTableProps extends Omit<
  ComponentProps<"table">,
  "children"
> {
  /** The pool's teams in any order; the table sorts them. */
  rows: readonly PoolRow[];
  /** Names the table: "Pool B". */
  caption: string;
  /** How many places advance. They carry a mark and the word. */
  advance?: number;
  /** Shows the caption above the table instead of to screen readers only. */
  showCaption?: boolean;
}

const signature = (standings: readonly PoolStanding[]) =>
  standings
    .map((row) => `${row.id}:${row.rank}:${row.wins}:${row.losses}:${row.diff}`)
    .join("|");

/**
 * A pool's standings. It sorts itself (wins, losses, point difference) and,
 * when a result comes in, re-sorts in place: the rows that moved or changed
 * warm once and settle, their numbers roll, and screen readers hear which
 * teams changed place. Level teams share a place ("T2") in name order, so
 * the table never implies a tie-break that has not happened.
 */
export function PoolTable({
  rows,
  caption,
  advance = 0,
  showCaption = false,
  className,
  ...props
}: PoolTableProps) {
  const standings = poolStandings(rows, { advance });
  const [seen, setSeen] = useState({
    standings,
    changed: [] as string[],
    version: 0,
  });
  if (signature(seen.standings) !== signature(standings)) {
    setSeen({
      standings,
      changed: poolChanges(seen.standings, standings),
      version: seen.version + 1,
    });
  }
  const changed = new Set(seen.changed);
  const announcement = standings
    .filter((row) => changed.has(row.id))
    .map(poolRowLabel)
    .join(". ");
  return (
    <>
      <table className={cx("td-pool", className)} {...props}>
        <caption className={showCaption ? "td-pool__caption" : "td-sr"}>
          {caption}
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="td-sr">Place</span>
            </th>
            <th scope="col">Team</th>
            <th scope="col">
              <span aria-hidden="true">W</span>
              <span className="td-sr">Wins</span>
            </th>
            <th scope="col">
              <span aria-hidden="true">L</span>
              <span className="td-sr">Losses</span>
            </th>
            <th scope="col">
              <span aria-hidden="true">+/-</span>
              <span className="td-sr">Point difference</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {standings.map((row) => (
            <tr
              className={cx(
                "td-pool__row",
                row.advances && "td-pool__row--advances",
                row.followed && "td-pool__row--followed",
                changed.has(row.id) && "td-pool__row--changed",
              )}
              data-row={row.id}
              key={changed.has(row.id) ? `${row.id}:${seen.version}` : row.id}
            >
              <td className="td-pool__rank td-num">
                <span aria-hidden="true">{row.rankLabel}</span>
                <span className="td-sr">
                  {row.tied
                    ? `Tied for place ${row.rank}`
                    : `Place ${row.rank}`}
                </span>
              </td>
              <th className="td-pool__team" scope="row">
                {row.team}
                {row.followed ? (
                  <span className="td-sr"> (following)</span>
                ) : null}
                {row.advances ? (
                  <span className="td-sr">, advances</span>
                ) : null}
              </th>
              <td>
                <NumberRoll value={row.wins} />
              </td>
              <td>
                <NumberRoll value={row.losses} />
              </td>
              <td>
                <NumberRoll
                  format={(value) => formatDiff(Number(value))}
                  value={row.diff}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p aria-live="polite" className="td-sr" data-pool-announcement="">
        {announcement ? `Standings updated. ${announcement}.` : ""}
      </p>
    </>
  );
}
