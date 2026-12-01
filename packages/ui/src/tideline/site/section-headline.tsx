import type { ComponentProps } from "react";
import { cx } from "../base/cx";

export interface SectionHeadlineProps extends Omit<
  ComponentProps<"h2">,
  "children"
> {
  /** The heading level. A page has one `1`; each feature section has a `2`. */
  level?: 1 | 2 | 3;
  /** Words only: a headline never carries a numeral. */
  children: string;
}

/**
 * The one headline of a section: large, light Jost, alone. Nothing sits
 * above it (no eyebrow, no label, no icon); a lead paragraph may follow.
 */
export function SectionHeadline({
  level = 2,
  className,
  ...props
}: SectionHeadlineProps) {
  const Heading = `h${level}` as "h1" | "h2" | "h3";
  return (
    <Heading
      className={cx(
        "td-section-headline",
        level === 1 && "td-section-headline--page",
        className,
      )}
      {...props}
    />
  );
}
