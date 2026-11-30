import type { ComponentProps, ElementType } from "react";
import { cx } from "../base/cx";
import { GlassGroundCheck } from "./glass-check";

export type GlassVariant = "pane" | "frame" | "compact" | "pill";

export interface GlassProps extends ComponentProps<"div"> {
  /**
   * `pane` holds a few lines; `frame` is a thin glass edge around a white
   * `GlassCard`; `compact` is a one-line fact; `pill` wraps a row of chips or
   * buttons.
   */
  variant?: GlassVariant;
  /** The element to render. Default `div`. */
  as?: ElementType;
}

/**
 * Read `process.env.NODE_ENV` directly: the bundler inlines it, so the server
 * and the browser agree and the markup hydrates.
 */
const development = () => process.env.NODE_ENV !== "production";

/**
 * Glass: a translucent pane that blurs what is behind it. It only looks like
 * glass over a dark `Surface` (`variant` golden-hour, night-court or tide) or
 * a washed photograph (`PhotoWash`). Anywhere else, white included, it
 * renders a solid slate fill instead, and says so in the console during
 * development: glass on white is the first thing that made the old site read
 * as unpolished.
 */
export function Glass({
  variant = "pane",
  as: Element = "div",
  className,
  children,
  ...props
}: GlassProps) {
  return (
    <Element
      className={cx(
        "td-glass",
        variant !== "pane" && `td-glass--${variant}`,
        className,
      )}
      {...props}
    >
      {children}
      {development() ? <GlassGroundCheck /> : null}
    </Element>
  );
}

/** The white card inside a `Glass variant="frame"`. It keeps its own text colours. */
export function GlassCard({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("td-glass__card", className)} {...props} />;
}
