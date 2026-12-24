"use client";

import {
  type ComponentProps,
  type ElementType,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";

export interface RowListProps extends ComponentProps<"ul"> {
  /** Names the list for screen readers when no heading does. */
  label?: string;
  /** `comfortable` (64px rows) for summaries, `compact` (48px) for long lists. */
  density?: "comfortable" | "compact";
}

/**
 * The SaaS list: rows in one white card with hairlines between them. Use it
 * wherever HQ would otherwise show a grid of photo cards (events, offerings,
 * people): a row is faster to scan and puts the action within reach.
 */
export function RowList({
  label,
  density = "comfortable",
  className,
  children,
  ...props
}: RowListProps) {
  return (
    <ul
      aria-label={label}
      className={cx("td-rows", `td-rows--${density}`, className)}
      {...props}
    >
      {children}
    </ul>
  );
}

export interface ListRowProps {
  /** An avatar, a 40px thumbnail, a club monogram or an icon. */
  leading?: ReactNode;
  title: ReactNode;
  /** One line under the title: time, place, kind. */
  meta?: ReactNode;
  /** A value, a meter, a chip or faces, right-aligned before the actions. */
  trailing?: ReactNode;
  /** Buttons that act on the row without opening it. */
  actions?: ReactNode;
  /** Opens the row's object. The whole row is the target. */
  href?: string;
  /** The link component for `href`, such as Next's `Link`. Defaults to `a`. */
  linkAs?: ElementType;
  onOpen?: () => void;
  /** The row is the current selection (a detail pane shows it). */
  selected?: boolean;
  /**
   * Bump this when the row's data changes (a booking came in): the row warms
   * once with `float-warm` and settles. Never on first render.
   */
  changeKey?: string | number;
  className?: string;
}

/**
 * One row: leading, title and meta, trailing, then actions. With `href` or
 * `onOpen` the row opens its object and shows a chevron; actions stay
 * separate buttons so a press on them never opens the row.
 */
export function ListRow({
  leading,
  title,
  meta,
  trailing,
  actions,
  href,
  linkAs: RowLink = "a",
  onOpen,
  selected = false,
  changeKey,
  className,
}: ListRowProps) {
  const warm = useWarmOnChange(changeKey);
  const opens = Boolean(href || onOpen);
  const body = (
    <>
      {leading ? <span className="td-row__lead">{leading}</span> : null}
      <span className="td-row__text">
        <span className="td-row__title">{title}</span>
        {meta ? <span className="td-row__meta">{meta}</span> : null}
      </span>
      {trailing ? <span className="td-row__trail">{trailing}</span> : null}
    </>
  );
  return (
    <li
      className={cx(
        "td-row",
        opens && "td-row--opens",
        selected && "td-row--selected",
        warm && "td-row--warm",
        className,
      )}
    >
      {href ? (
        <RowLink
          aria-current={selected ? "true" : undefined}
          className="td-row__main"
          href={href}
        >
          {body}
        </RowLink>
      ) : onOpen ? (
        <button
          aria-pressed={selected || undefined}
          className="td-row__main"
          onClick={onOpen}
          type="button"
        >
          {body}
        </button>
      ) : (
        <div className="td-row__main">{body}</div>
      )}
      {actions ? <span className="td-row__actions">{actions}</span> : null}
      {opens && !actions ? (
        <span aria-hidden="true" className="td-row__chev">
          <Icon name="chevron-right" size="inline" />
        </span>
      ) : null}
    </li>
  );
}

/** True for one warm cycle after `key` changes (not on mount). */
export function useWarmOnChange(key: string | number | undefined): boolean {
  const first = useRef(true);
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (key === undefined) return;
    setWarm(true);
    const timer = setTimeout(() => setWarm(false), 1600);
    return () => clearTimeout(timer);
  }, [key]);
  return warm;
}

export interface RowThumbProps {
  src: string;
  /** Decorative by default: the row's title already names it. */
  alt?: string;
  className?: string;
}

/** A 40px rounded photo for a row: the only photo size HQ lists use. */
export function RowThumb({ src, alt = "", className }: RowThumbProps) {
  return (
    <img
      alt={alt}
      className={cx("td-row__thumb", className)}
      decoding="async"
      height={40}
      loading="lazy"
      src={src}
      width={40}
    />
  );
}

export type RowDateSurface = "night-court" | "tidewater" | "golden-hour";

export interface RowDateProps {
  /** Short month or weekday above the number, such as "Jan" or "Thu". */
  label: string;
  /** The day of the month. */
  day: string | number;
  /** The mesh: night court for play, tidewater for leagues, golden hour for lessons and clinics. */
  surface?: RowDateSurface;
  className?: string;
}

/**
 * The dated mesh tile that leads an event row: a 44px tile with a small
 * label and the day. Decorative: the row's meta already says the date.
 */
export function RowDate({
  label,
  day,
  surface = "night-court",
  className,
}: RowDateProps) {
  return (
    <span
      aria-hidden="true"
      className={cx("td-row__date", className)}
      data-surface={surface}
    >
      <small>{label}</small>
      <b>{day}</b>
    </span>
  );
}
