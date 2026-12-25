/**
 * A club's invitation as one card: the club beside (on a phone, above) one
 * headline, one line and one button. The button comes before the small print,
 * so it is on the first screen of a phone. Only a picture the club published
 * is shown; without one its colour and logo fill the space, never a stock
 * photograph.
 */
import type { InvitationClub } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import { ClubMark, SectionHeadline } from "@duna/ui/tideline";
import type { CSSProperties, ReactNode } from "react";
import { ClubMedia } from "@/components/club/club-media";
import { clubThemeView } from "@/components/club/theme";
import type { JoinFact } from "./join-frame";

function Facts({ facts }: { readonly facts: readonly JoinFact[] }) {
  return facts.length ? (
    <ul className="jn-invite__facts">
      {facts.map((fact, index) => (
        <li className="jn-invite__fact" key={index}>
          <Icon name={fact.icon} />
          <span>
            <span className="jn-invite__fact-title">{fact.title}</span>
            {fact.text ? <span className="td-meta">{fact.text}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  ) : null;
}

export function ClubInvite({
  club,
  title,
  lead,
  before = [],
  after = [],
  children,
}: {
  readonly club: InvitationClub;
  readonly title: string;
  readonly lead: ReactNode;
  /** What someone must know before they accept: a date, money owed. */
  readonly before?: readonly JoinFact[];
  /** Everything else, under the button. */
  readonly after?: readonly JoinFact[];
  /** The action, and what happened to it. */
  readonly children?: ReactNode;
}) {
  const view = clubThemeView(club.theme);
  const color = view.color ?? club.primaryColor ?? null;
  const logo = view.mark.logo ?? club.logoUrl ?? null;
  const mark = (size: "xl" | "hero") => (
    <ClubMark
      color={color}
      decorative
      logo={logo}
      name={club.name}
      size={size}
      {...(view.mark.tile ? { tile: view.mark.tile } : {})}
    />
  );
  return (
    <main className="jn-page jn-invite" id="main" tabIndex={-1}>
      <section className="jn-invite__card">
        <div
          className="jn-invite__club"
          style={color ? ({ "--jn-club": color } as CSSProperties) : undefined}
        >
          {view.hero ? (
            <ClubMedia
              alt={`${club.name}, from the club`}
              className="jn-invite__media"
              priority
              {...view.hero}
            />
          ) : (
            mark("hero")
          )}
        </div>
        <div className="jn-invite__ask">
          {view.hero ? mark("xl") : null}
          <div className="jn-invite__words">
            <SectionHeadline level={1}>{title}</SectionHeadline>
            <p className="jn-invite__lead">{lead}</p>
          </div>
          <Facts facts={before} />
          {children}
          <Facts facts={after} />
        </div>
      </section>
    </main>
  );
}
