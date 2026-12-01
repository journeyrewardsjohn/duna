"use client";

import {
  ClubMark,
  rallyStyle,
  riseClassName,
  StatusChip,
} from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import type { ResultRow } from "./results";
import { lengthWords, rowArt, splitClock } from "./row-words";

export interface RowHandlers {
  readonly hoveredId: string | null;
  readonly selectedId: string | null;
  readonly onHover: (id: string | null) => void;
  readonly onSelect: (id: string | null) => void;
}

/** The small outlined word at the end of a row. The row itself is the link. */
function actionWord(row: ResultRow) {
  if (row.live) return "Watch";
  switch (row.kind) {
    case "open":
      return "Join";
    case "clinic":
    case "court":
      return "Book";
    case "league":
    case "tournament":
    case "event":
      return "Enter";
    default:
      return "View";
  }
}

/**
 * One result. The start time is the largest thing in a session's row,
 * beside its photograph; a place leads with its own photo or its mark. The
 * whole row is one link (to the session, venue, club or coach) named by its
 * title; everything else is plain text a screen reader reads in order.
 */
export function ResultItem({
  row,
  index,
  handlers,
  session,
}: {
  readonly row: ResultRow;
  readonly index: number;
  /** The search page links rows and pins; elsewhere a row stands alone. */
  readonly handlers?: RowHandlers;
  /** Sessions lead with the time; places with their mark. */
  readonly session: boolean;
}) {
  const titleId = `dv-row-${row.id.replace(/[^\w-]/g, "-")}`;
  const art = session ? rowArt(row) : row.imageUrl;
  const [from, to] = row.time?.split(" to ") ?? [];
  const start = from ? splitClock(from) : null;
  const length = from && to ? lengthWords(from, to) : null;
  const small = [start?.meridiem, length].filter(Boolean).join(", ");
  const meta = [
    // A venue's facts already say "12 courts".
    row.kind === "court" ? null : row.kindLabel,
    row.level,
    session ? row.conditions : row.facts,
  ].filter(Boolean);
  return (
    <li
      className={riseClassName({ short: true }, "dv-row")}
      data-hovered={handlers?.hoveredId === row.id || undefined}
      data-row={row.id}
      data-selected={handlers?.selectedId === row.id || undefined}
      onBlur={() => handlers?.onHover(null)}
      onFocus={() => handlers?.onHover(row.id)}
      onMouseEnter={() => handlers?.onHover(row.id)}
      onMouseLeave={() => handlers?.onHover(null)}
      style={rallyStyle(index)}
    >
      <article aria-labelledby={titleId} className="dv-row__card">
        <div className="dv-row__media" data-mark={art ? undefined : ""}>
          {art ? (
            // The listing's own photo or Duna's library; a fixed frame, so
            // nothing moves when it lands.
            <img alt="" decoding="async" loading="lazy" src={art} />
          ) : (
            <ClubMark decorative name={row.title} size={56} />
          )}
        </div>
        <div className="dv-row__body">
          {session && row.live ? (
            <p className="dv-row__live">
              <StatusChip tone="live">Live now</StatusChip>
            </p>
          ) : session && start ? (
            <p className="dv-row__when td-num">
              {row.startsAt ? (
                <time dateTime={row.startsAt}>{start.clock}</time>
              ) : (
                <span>{start.clock}</span>
              )}
              {small ? <small>{small}</small> : null}
              {row.multiDay ? (
                <small className="dv-row__days">{row.multiDay}</small>
              ) : null}
            </p>
          ) : null}
          <h3 className="dv-row__title" id={titleId}>
            <Link
              className="dv-row__link"
              href={row.href}
              onClick={() => handlers?.onSelect(row.id)}
              prefetch={false}
            >
              {row.title}
            </Link>
          </h3>
          {row.place || row.distance ? (
            <p className="dv-row__where">
              {row.place ? <span>{row.place}</span> : null}
              {row.distance ? (
                <span className="td-num">{row.distance}</span>
              ) : null}
            </p>
          ) : null}
          {meta.length > 0 ? (
            <p className="dv-row__meta">
              {meta.map((item) => (
                <span key={item}>{item}</span>
              ))}
            </p>
          ) : null}
          {row.group || row.price ? (
            <p className="dv-row__open">
              {row.group ? (
                <span data-tone={row.group.tone}>{row.group.words}</span>
              ) : null}
              {row.price ? (
                <span className="td-num" title={row.price.detail}>
                  {row.price.label}
                  <span className="td-sr"> ({row.price.detail})</span>
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
        <span aria-hidden="true" className="dv-row__act">
          {actionWord(row)}
        </span>
      </article>
    </li>
  );
}
