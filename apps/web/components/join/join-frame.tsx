/**
 * The frame of a link landing (WEB-LAST): the headline and the facts on the
 * Night court surface (facts in glass), and under it, on white, what the
 * person does next. One title, no second back control: the site header is
 * the way out, and every state ends in a link onward.
 */
import { Icon, type GlyphName } from "@duna/ui/icons";
import { Glass, SectionHeadline, Surface } from "@duna/ui/tideline";
import type { ReactNode } from "react";

export interface JoinFact {
  readonly icon: GlyphName;
  readonly title: ReactNode;
  readonly text?: ReactNode;
}

export function JoinFrame({
  from,
  title,
  lead,
  facts = [],
  children,
  wide = false,
  media,
}: {
  /** Who sent it: a club, "Duna family". Plain words above the title's lead. */
  readonly from?: ReactNode;
  readonly title: string;
  readonly lead?: ReactNode;
  readonly facts?: readonly JoinFact[];
  readonly children?: ReactNode;
  readonly wide?: boolean;
  /** The club's own film or photograph, beside the words. */
  readonly media?: ReactNode;
}) {
  return (
    <main
      className={wide || media ? "jn-page jn-page--wide" : "jn-page"}
      id="main"
      tabIndex={-1}
    >
      <Surface
        as="section"
        className={media ? "jn-hero jn-hero--media" : "jn-hero"}
        variant="night-court"
      >
        {media}
        <SectionHeadline level={1}>{title}</SectionHeadline>
        {from ? <p className="jn-from">{from}</p> : null}
        {lead ? <p className="jn-lead">{lead}</p> : null}
        {facts.length > 0 ? (
          <Glass as="ul" className="jn-facts">
            {facts.map((fact, index) => (
              <li className="jn-fact" key={index}>
                <Icon name={fact.icon} />
                <span>
                  <span className="jn-fact__title">{fact.title}</span>
                  {fact.text ? (
                    <span className="jn-fact__text">{fact.text}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </Glass>
        ) : null}
      </Surface>
      {children ? <section className="jn-act">{children}</section> : null}
    </main>
  );
}
