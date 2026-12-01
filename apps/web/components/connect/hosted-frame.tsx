import { Icon } from "@duna/ui/tideline";
import type { CSSProperties, ReactNode } from "react";
import { SiteBrand } from "@/components/site/brand";
import type { HostedClub } from "./club-context";

/**
 * The frame of a club-themed hosted step (CONNECT, Part 3): the club's logo
 * or its name in its heading face where Duna's chrome would be, its palette,
 * no Duna navigation or footer links, one quiet "Secured by Duna", and a
 * "Back to <site>" link only to the origin the request was validated
 * against. Without a club it is the plain Duna frame (the Duna mark, no
 * back link).
 */
export function HostedFrame({
  club,
  children,
}: {
  readonly club?: HostedClub;
  readonly children: ReactNode;
}) {
  const view = club?.view;
  return (
    <main
      className={view ? "hosted hosted--club" : "hosted"}
      data-club={club?.slug}
      data-zone="editorial"
      style={view?.style as CSSProperties | undefined}
    >
      <div className="hosted__card">
        <header className="hosted__brand">
          {view ? (
            view.logo ? (
              // The club's own image, on the colour it chose; never recoloured.
              <img
                alt={view.name}
                className="hosted__logo"
                height={40}
                src={view.logo}
              />
            ) : (
              <p className="hosted__name">{view.name}</p>
            )
          ) : (
            <SiteBrand className="site-brand hosted__duna" />
          )}
        </header>
        <div className="hosted__body">{children}</div>
        <footer className="hosted__foot">
          <p className="hosted__secured">
            <Icon name="key" size="inline" />
            <span>Secured by Duna</span>
          </p>
          {club?.back ? (
            <a className="hosted__back" href={club.back.href} rel="noopener">
              <Icon name="chevron-left" size="inline" />
              Back to {club.back.host}
            </a>
          ) : null}
        </footer>
      </div>
    </main>
  );
}
