"use client";

import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useState,
} from "react";
import { cx } from "../base/cx";
import {
  FLOATING_COLLAPSE_AT,
  floatingLabelCollapsed,
} from "../event-day/event-day-core";

/** Follows the scroll position of the page, or of `target` when given. */
function useScrollTop(
  enabled: boolean,
  target?: RefObject<HTMLElement | null>,
): number {
  const [top, setTop] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const element = target?.current ?? null;
    const source: HTMLElement | Window = element ?? window;
    const read = () => setTop(element ? element.scrollTop : window.scrollY);
    read();
    source.addEventListener("scroll", read, { passive: true });
    return () => source.removeEventListener("scroll", read);
  }, [enabled, target]);
  return top;
}

type FloatingPlacement = {
  /**
   * `fixed` floats over the page (the default); `absolute` floats inside the
   * nearest positioned ancestor, for a frame, a map or a gallery example.
   */
  position?: "fixed" | "absolute";
  /**
   * Steps aside: slides down and cannot be reached. Set it while your own
   * sheet or keyboard covers the page. A Tideline `Sheet` or `Dialog` open in
   * the same scope hides every floating part without it.
   */
  concealed?: boolean;
};

type FloatingActionOwn = FloatingPlacement & {
  /** What the action does. Always the accessible name, shown until the page scrolls. */
  label: string;
  /** An `Icon` or the crest. Decorative: the label names the action. */
  icon: ReactNode;
  /**
   * `primary` is the page's one dark button; `quiet` is the small round
   * button that steps in beside a `FloatingBar` (Ask Duna).
   */
  variant?: "primary" | "quiet";
  /** Sets the label state yourself instead of following the scroll. */
  collapsed?: boolean;
  /** The scrolling element to follow; the window when omitted. */
  scrollTarget?: RefObject<HTMLElement | null>;
  /** Pixels of scroll before the label collapses. */
  collapseAt?: number;
  /** Lifts the button above a `FloatingBar` that is showing. */
  aboveBar?: boolean;
};

export type FloatingActionProps = FloatingActionOwn &
  (
    | ({ href: string } & Omit<
        ComponentProps<"a">,
        keyof FloatingActionOwn | "children"
      >)
    | ({ href?: undefined } & Omit<
        ComponentProps<"button">,
        keyof FloatingActionOwn | "children"
      >)
  );

/**
 * The one action a page floats: a dark pill with an icon and a label. The
 * label collapses once the page scrolls and comes back at the top; the
 * button stays at least 44 px, sits above the home indicator and steps aside
 * under a sheet. A `quiet` one never shows its label.
 */
export function FloatingAction({
  label,
  icon,
  variant = "primary",
  collapsed,
  scrollTarget,
  collapseAt = FLOATING_COLLAPSE_AT,
  aboveBar = false,
  position = "fixed",
  concealed = false,
  className,
  ...props
}: FloatingActionProps) {
  const follows = collapsed === undefined && variant === "primary";
  const top = useScrollTop(follows, scrollTarget);
  const isCollapsed =
    variant === "quiet" || floatingLabelCollapsed(top, collapsed, collapseAt);
  const shared = {
    "aria-label": label,
    className: cx(
      "td-floating td-fab",
      `td-fab--${variant}`,
      position === "absolute" && "td-floating--absolute",
      aboveBar && "td-fab--above-bar",
      className,
    ),
    "data-collapsed": isCollapsed ? "" : undefined,
    "data-concealed": concealed ? "" : undefined,
    inert: concealed || undefined,
  };
  const content = (
    <>
      <span aria-hidden="true" className="td-fab__icon">
        {icon}
      </span>
      {variant === "primary" ? (
        <span aria-hidden="true" className="td-fab__label">
          {label}
        </span>
      ) : null}
    </>
  );
  if (props.href !== undefined) {
    return (
      <a {...shared} {...props}>
        {content}
      </a>
    );
  }
  return (
    <button type="button" {...shared} {...props}>
      {content}
    </button>
  );
}

export interface FloatingBarProps
  extends FloatingPlacement, Omit<ComponentProps<"div">, "title"> {
  /** What was chosen: "Sat 30 Nov, 7:00 PM". */
  title: ReactNode;
  /** One line under it: "Court 3 · $24". */
  detail?: ReactNode;
  /** The action, a primary `Button`. The bar holds exactly one. */
  action: ReactNode;
  /** Names the bar for screen readers. */
  label?: string;
  /** False keeps the bar off screen until there is something to act on. */
  open?: boolean;
}

/**
 * The booking bar: a white card that floats at the foot of the page once a
 * choice has been made, with what was chosen and the one action. It rises
 * into place, sits above the home indicator and steps aside under a sheet.
 * Motion only shows the change: the bar is reachable the moment it is open.
 */
export function FloatingBar({
  title,
  detail,
  action,
  label = "Your selection",
  open = true,
  position = "fixed",
  concealed = false,
  className,
  children,
  ...props
}: FloatingBarProps) {
  const away = concealed || !open;
  return (
    <div
      aria-label={label}
      className={cx(
        "td-floating td-fbar",
        position === "absolute" && "td-floating--absolute",
        className,
      )}
      data-concealed={away ? "" : undefined}
      inert={away || undefined}
      role="region"
      {...props}
    >
      <div className="td-fbar__text">
        <p className="td-fbar__title">{title}</p>
        {detail ? <p className="td-fbar__detail">{detail}</p> : null}
        {children}
      </div>
      <div className="td-fbar__action">{action}</div>
    </div>
  );
}

export interface NoticePillProps
  extends FloatingPlacement, ComponentProps<"div"> {
  /** A small `Icon` in front of the words. */
  icon?: ReactNode;
  /** `live` shows the live dot: only for play in progress. */
  tone?: "neutral" | "live";
  /** Lifts the pill above a `FloatingBar` that is showing. */
  aboveBar?: boolean;
  /** `inline` puts the pill in the page flow instead of floating it. */
  inline?: boolean;
}

/**
 * A short fact that floats above the page for a while: "Court changed: 7 to
 * 9", "2 spots left". One line, always words, announced politely. It never
 * carries an action and never covers the floating action.
 */
export function NoticePill({
  icon,
  tone = "neutral",
  aboveBar = false,
  inline = false,
  position = "fixed",
  concealed = false,
  className,
  children,
  ...props
}: NoticePillProps) {
  return (
    <div
      className={cx(
        "td-npill",
        !inline && "td-floating",
        !inline && position === "absolute" && "td-floating--absolute",
        tone === "live" && "td-npill--live",
        aboveBar && "td-npill--above-bar",
        inline && "td-npill--inline",
        className,
      )}
      data-concealed={concealed ? "" : undefined}
      role="status"
      {...props}
    >
      {tone === "live" ? (
        <span aria-hidden="true" className="td-npill__live-dot" />
      ) : icon ? (
        <span aria-hidden="true" className="td-npill__icon">
          {icon}
        </span>
      ) : null}
      <span className="td-npill__text">{children}</span>
    </div>
  );
}
