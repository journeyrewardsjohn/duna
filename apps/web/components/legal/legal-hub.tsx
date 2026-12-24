import { legalDocument } from "@duna/core/legal-documents";
import { Icon, Surface } from "@duna/ui/tideline";
import Link from "next/link";
import { LegalContact } from "./legal-contact";
import {
  formatLegalDate,
  legalHub,
  legalSearchEntries,
  type LegalHubGroup,
} from "./legal-library";
import { LegalSearch } from "./legal-search";

/** "Which terms apply to me?": who reads what, by slug, in reading order. */
const guide: readonly {
  readonly who: string;
  readonly note: string;
  readonly slugs: readonly string[];
}[] = [
  {
    who: "I play",
    note: "You agree to the Terms of Service. The fee, booking and privacy documents explain what happens when you book and what Duna keeps.",
    slugs: [
      "terms",
      "fees-and-premium",
      "booking-and-refunds",
      "privacy",
      "marketing",
      "eula",
    ],
  },
  {
    who: "I'm a parent or guardian",
    note: "You agree to the Terms of Service and the Guardian and Youth Terms for yourself and the junior you manage.",
    slugs: [
      "terms",
      "guardians-and-youth",
      "childrens-privacy",
      "privacy",
      "booking-and-refunds",
      "content-and-video",
    ],
  },
  {
    who: "I'm a junior player",
    note: "If you are 13 to 17, a parent or guardian agrees to these with you. Under 13, a guardian manages your account.",
    slugs: [
      "guardians-and-youth",
      "terms",
      "childrens-privacy",
      "acceptable-use",
      "content-and-video",
    ],
  },
  {
    who: "I run a club",
    note: "Your organization agrees to the Duna HQ Terms; taking payments adds the Duna Pay Terms.",
    slugs: [
      "hq-terms",
      "duna-pay",
      "privacy",
      "messaging",
      "acceptable-use",
      "subprocessors",
    ],
  },
  {
    who: "A club invited me as a coach or staff",
    note: "You use Duna HQ under your club's agreement, the Duna HQ Terms. If you also play, the Terms of Service cover you as a player.",
    slugs: [
      "hq-terms",
      "acceptable-use",
      "content-and-video",
      "messaging",
      "privacy",
      "terms",
    ],
  },
];

function Group({ group }: { readonly group: LegalHubGroup }) {
  const id = `legal-group-${group.id}`;
  return (
    <section aria-labelledby={id} className="lc-group">
      <h2 className="lc-group__title" id={id}>
        {group.title}
      </h2>
      <ul className="lc-rows">
        {group.rows.map((row) => (
          <li className="lc-row" key={row.slug}>
            <div className="lc-row__text">
              <h3 className="lc-row__title">
                <Link href={row.href}>{row.title}</Link>
              </h3>
              <p className="lc-row__summary">{row.description}</p>
            </div>
            <Icon className="lc-row__go" name="chevron-right" size="control" />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LegalHub({ lead }: { readonly lead: string }) {
  const groups = legalHub();
  const { effectiveDate } = legalDocument("terms");
  const titles = new Map(
    groups.flatMap((group) =>
      group.rows.map((row) => [row.slug, row] as const),
    ),
  );

  return (
    <main className="lc-main lc-hub" id="main" tabIndex={-1}>
      <Surface as="header" className="lc-hero" variant="first-light">
        <h1 className="td-display lc-hero__title">Duna Legal Center</h1>
        <p className="lc-hero__lead">{lead}</p>
        <LegalSearch entries={legalSearchEntries()} />
        <p className="lc-hero__date">
          Effective{" "}
          <time dateTime={effectiveDate}>{formatLegalDate(effectiveDate)}</time>
        </p>
      </Surface>

      <section aria-labelledby="legal-guide" className="lc-group">
        <h2 className="lc-group__title" id="legal-guide">
          Which terms apply to me?
        </h2>
        <div className="lc-guide">
          {guide.map((item) => (
            <details className="lc-guide__item" key={item.who}>
              <summary className="lc-guide__who">
                <Icon
                  className="lc-guide__chevron"
                  name="chevron-down"
                  size="control"
                />
                <span>{item.who}</span>
              </summary>
              <div className="lc-guide__body">
                <p>{item.note}</p>
                <ul>
                  {item.slugs.flatMap((slug) => {
                    const row = titles.get(slug);
                    return row
                      ? [
                          <li key={slug}>
                            <Link className="lc-guide__link" href={row.href}>
                              {row.title}
                            </Link>
                          </li>,
                        ]
                      : [];
                  })}
                </ul>
              </div>
            </details>
          ))}
        </div>
      </section>

      {groups.map((group) => (
        <Group group={group} key={group.id} />
      ))}

      <section aria-labelledby="legal-contact" className="lc-group">
        <h2 className="lc-group__title" id="legal-contact">
          Talk to us
        </h2>
        <LegalContact />
      </section>
    </main>
  );
}
