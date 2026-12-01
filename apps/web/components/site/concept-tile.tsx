import type { ReactNode } from "react";
import type { SitePhoto } from "./media";
import { PhotoStage } from "./photo-stage";

/**
 * A photograph with a concept over it and its words at the bottom on the
 * wash (the apps page's showcase). Below 540 px of tile width the concept
 * takes its compact variant (site.css).
 */
export function ConceptTile({
  photo,
  span,
  label,
  title,
  body,
  concept,
  status,
  anchor,
  credit = "Generated image · demo data",
}: {
  readonly photo: SitePhoto;
  readonly span: "wide" | "narrow";
  readonly label: string;
  readonly title: string;
  readonly body: ReactNode;
  readonly concept: ReactNode;
  /** "Live today" / "In build": shown beside the label. */
  readonly status?: ReactNode;
  /** A fragment other pages can link to. */
  readonly anchor?: string;
  readonly credit?: string;
}) {
  return (
    <article className="site-tile" data-span={span} id={anchor}>
      <PhotoStage
        className="site-tile__photo"
        credit={credit}
        photo={photo}
        sizes={
          span === "wide"
            ? "(max-width: 1000px) 100vw, 58vw"
            : "(max-width: 1000px) 100vw, 42vw"
        }
      >
        <div className="site-tile__concept">{concept}</div>
        <div className="td site-tile__copy" data-theme="dark">
          <p className="site-label site-tile__label">
            <span>{label}</span>
            {status}
          </p>
          <h3 className="site-h3">{title}</h3>
          <p>{body}</p>
        </div>
      </PhotoStage>
    </article>
  );
}
