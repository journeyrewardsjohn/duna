import type { ReactNode } from "react";
import { PageHero } from "./page-parts";

/**
 * A page of words in the site's language (About, Safety): the headline and
 * its lead centred on white, then the text in one readable column. Each
 * section is an `h2` with its paragraphs.
 */
export function EditorialPage({
  id,
  title,
  lead,
  children,
  after,
}: {
  readonly id: string;
  readonly title: string;
  readonly lead: string;
  readonly children: ReactNode;
  /** What follows the text: the page's closing panel. */
  readonly after?: ReactNode;
}) {
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <PageHero id={id} lead={lead} title={title} />
      <article className="site-wrap site-prose">{children}</article>
      {after}
    </main>
  );
}
