import { PhotoWash, SectionHeadline, Surface } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { ArrowLink } from "./link-button";
import type { SitePhoto } from "./media";
import { StatusChip } from "./page-parts";
import { SitePicture } from "./picture";
import { Reveal } from "./reveal";

/** A drawn tick: Tideline's icon line (1.75, square ends). */
function Tick() {
  return (
    <svg
      aria-hidden="true"
      className="dp-check"
      fill="none"
      focusable="false"
      viewBox="0 0 16 16"
    >
      <path d="M3 8.5 6.5 12 13 4.5" />
    </svg>
  );
}

export interface ChapterLink {
  readonly href: string;
  readonly label: string;
}

/**
 * One job the product does, told in full: the headline alone, a line of
 * lead, what it handles as short facts, where to read more, and beside it
 * the live object that job produces (a `ChapterStage`). `flip` puts the
 * object first on wide screens only; phones always read the words first.
 * `bare` drops the page gutter, for a chapter inside a full-width surface.
 */
export function Chapter({
  id,
  anchor,
  title,
  lead,
  facts,
  links,
  status,
  stage,
  flip = false,
  wide = false,
  stack = false,
  bare = false,
  children,
}: {
  readonly id: string;
  /** The fragment other pages link to (`/run-your-club#leagues`). */
  readonly anchor: string;
  readonly title: string;
  readonly lead: ReactNode;
  readonly facts?: ReadonlyArray<{
    readonly name: string;
    readonly body: ReactNode;
  }>;
  readonly links?: readonly ChapterLink[];
  /** "In build" for anything that is not live today. */
  readonly status?: ReactNode;
  readonly stage: ReactNode;
  readonly flip?: boolean;
  /** Gives the object the wider column (a browser, a table). */
  readonly wide?: boolean;
  /** The object runs full width under the words (a browser, a board). */
  readonly stack?: boolean;
  readonly bare?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={bare ? "dp-chap" : "site-wrap site-sec dp-chap"}
      data-flip={flip ? "" : undefined}
      data-stack={stack ? "" : undefined}
      data-wide={wide ? "" : undefined}
      id={anchor}
    >
      <div className="dp-chap__grid">
        <Reveal className="dp-chap__copy">
          <SectionHeadline id={id}>{title}</SectionHeadline>
          <p className="site-lead">{lead}</p>
          {facts ? (
            <ul className="dp-facts">
              {facts.map((fact) => (
                <li key={fact.name}>
                  <Tick />
                  <span>
                    <b>{fact.name}</b> {fact.body}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {children}
          {links || status ? (
            <p className="dp-chap__foot">
              {links?.map((link) => (
                <ArrowLink href={link.href} key={link.href}>
                  {link.label}
                </ArrowLink>
              ))}
              {status ? <StatusChip status="build">{status}</StatusChip> : null}
            </p>
          ) : null}
        </Reveal>
        <div className="dp-chap__stage">{stage}</div>
      </div>
    </section>
  );
}

/**
 * The ground a chapter's object sits on: one of the three dark surfaces, or
 * a washed photograph. Both are grounds glass is allowed on.
 */
export function ChapterStage({
  surface,
  photo,
  sizes = "(max-width: 899px) 100vw, 50vw",
  place = "center",
  children,
}: {
  /** `none`: the chapter already sits on a dark surface (a `NightChapter`). */
  readonly surface?: "golden-hour" | "night-court" | "tide" | "none";
  readonly photo?: SitePhoto;
  readonly sizes?: string;
  /** Where the object sits on a photograph, to keep faces clear. */
  readonly place?: "center" | "end" | "start";
  readonly children: ReactNode;
}) {
  if (photo) {
    return (
      <PhotoWash
        className="dp-stage dp-stage--photo"
        data-place={place}
        focus={photo.focal}
        image={<SitePicture alt="" photo={photo} sizes={sizes} />}
        radius="panel"
        wash="full"
      >
        {children}
      </PhotoWash>
    );
  }
  if (surface === "none") {
    return <div className="dp-stage dp-stage--bare">{children}</div>;
  }
  return (
    <Surface className="dp-stage" variant={surface ?? "night-court"}>
      {children}
    </Surface>
  );
}

/**
 * A full-width stretch of Night court that the white page dissolves into
 * and out of: the site's change of light. Its own dark scope, so every kit
 * part inside reads light on dark.
 */
export function NightChapter({
  children,
  className,
  id,
  labelledBy,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly id?: string;
  readonly labelledBy?: string;
}) {
  return (
    <div className="dp-night-wrap">
      <Surface
        aria-labelledby={labelledBy}
        as={labelledBy ? "section" : "div"}
        className={className ? `td dp-night ${className}` : "td dp-night"}
        data-theme="dark"
        id={id}
        radius="none"
        variant="night-court"
      >
        <div className="site-wrap dp-night__in">{children}</div>
      </Surface>
    </div>
  );
}
