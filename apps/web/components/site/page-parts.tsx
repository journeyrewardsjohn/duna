import { SectionHeadline } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { Reveal } from "./reveal";

/**
 * The first screen of a page in the site's language: the page's one large
 * light headline, the lead, the actions and a short note. With a `stage`
 * (a photograph with its concept) the copy sits beside it, and on phones the
 * stage moves under the copy. Without one the copy is centred on white.
 * Nothing sits above the headline. Everything is in the first paint and
 * only travels into place; nothing waits for script.
 */
export function PageHero({
  id,
  title,
  lead,
  actions,
  note,
  stage,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly lead: ReactNode;
  readonly actions?: ReactNode;
  readonly note?: ReactNode;
  /** The photograph with its concept. Without one the copy is centred. */
  readonly stage?: ReactNode;
  /** Extra first-screen content under the actions. */
  readonly children?: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="site-wrap site-phero"
      data-stage={stage ? "" : undefined}
    >
      <div className="site-phero__copy">
        <SectionHeadline className="td-rise" id={id} level={1}>
          {title}
        </SectionHeadline>
        <p className="site-lead td-rise">{lead}</p>
        {actions ? <div className="site-actions td-rise">{actions}</div> : null}
        {note ? <p className="site-meta td-rise">{note}</p> : null}
        {children}
      </div>
      {stage ? <div className="site-phero__stage td-rise">{stage}</div> : null}
    </section>
  );
}

/**
 * A section's heading: the one light headline, alone, with an optional line
 * of lead beside or under it and an optional chip after it (a status such as
 * "Draft pricing"). It settles once in view.
 */
export function SectionHead({
  id,
  chip,
  title,
  lead,
  row = false,
}: {
  readonly id: string;
  readonly chip?: ReactNode;
  readonly title: string;
  readonly lead?: ReactNode;
  /** Title and lead side by side on wide screens. */
  readonly row?: boolean;
}) {
  return (
    <Reveal
      className={
        row
          ? "site-section__head site-section__head--row"
          : "site-section__head"
      }
    >
      <SectionHeadline id={id}>{title}</SectionHeadline>
      {lead ? <p className="site-lead">{lead}</p> : null}
      {chip ? <span className="site-section__chip">{chip}</span> : null}
    </Reveal>
  );
}

/**
 * Copy beside a photograph with its concept (a chapter of a page). The copy
 * column is the reading order; `flip` puts the stage first on wide screens
 * only, so phones always read the words, then see the concept.
 */
export function Split({
  id,
  anchor,
  chip,
  title,
  children,
  stage,
  flip = false,
}: {
  readonly id: string;
  /** The fragment other pages link to (`/coaches#plan`). */
  readonly anchor?: string;
  readonly chip?: ReactNode;
  readonly title: string;
  readonly children: ReactNode;
  readonly stage: ReactNode;
  readonly flip?: boolean;
}) {
  return (
    <section
      aria-labelledby={id}
      className="site-wrap site-section"
      id={anchor}
    >
      <div className="site-split" data-flip={flip ? "" : undefined}>
        <Reveal className="site-split__copy site-split__text">
          <SectionHeadline id={id}>{title}</SectionHeadline>
          {chip ? <span className="site-section__chip">{chip}</span> : null}
          {children}
        </Reveal>
        <div className="site-split__stage">{stage}</div>
      </div>
    </section>
  );
}

/** "Live today" or "In build": what the product does now, never more. */
export function StatusChip({
  status,
  children,
}: {
  readonly status: "live" | "build" | "example";
  readonly children: ReactNode;
}) {
  return (
    <span className="site-status" data-status={status}>
      {children}
    </span>
  );
}

/**
 * A marked slot for something only the owner can supply (a real club's
 * result, a quote with permission). It renders nothing until it is filled:
 * no placeholder ever reaches the live site.
 */
export function OwnerSlot({ children }: { readonly children?: ReactNode }) {
  if (!children) return null;
  return <div className="site-owner-slot">{children}</div>;
}
