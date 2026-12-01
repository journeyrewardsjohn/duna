import { SectionHeadline } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { Reveal } from "@/components/site/reveal";

/** A section of a public page: one light headline, alone, and what follows. */
export function ProfileSection({
  id,
  title,
  lead,
  children,
  anchor,
}: {
  readonly id: string;
  readonly title: string;
  readonly lead?: ReactNode;
  readonly children: ReactNode;
  /** The fragment other pages link to (`#results`). */
  readonly anchor?: string;
}) {
  return (
    <section aria-labelledby={id} className="site-wrap pub-sec" id={anchor}>
      <Reveal className="pub-head">
        <SectionHeadline id={id}>{title}</SectionHeadline>
        {lead ? <p className="site-lead">{lead}</p> : null}
      </Reveal>
      {children}
    </section>
  );
}
