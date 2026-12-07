import "../pages.css";

import type { PublicWorldRankings } from "@duna/api";
import { dunaRatingLastPlayed } from "@duna/core/volleyball/duna-rating";
import {
  Icon,
  ProBadge,
  SectionHeadline,
  StatusChip,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import { siteLinks } from "@/components/site/links";
import { PageHero } from "@/components/site/page-parts";
import Link from "@/components/site/site-link";
import { getServerCaller } from "@/lib/api";
import { countryName } from "@/lib/country-flag";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";

export const metadata: Metadata = {
  title: "Beach volleyball world and Sand Rating rankings",
  description:
    "Explore the top 200 men's and women's beach volleyball players by official world ranking and Duna Sand Rating, with verified player profiles and match evidence.",
  alternates: {
    canonical: "/rankings",
    types: { "text/markdown": "/rankings.md" },
  },
  openGraph: {
    title: "Beach volleyball player rankings · Duna",
    description:
      "Official world tour points and Duna's evidence-based Sand Rating in one player index.",
    type: "website",
    url: "/rankings",
    siteName: "Duna",
  },
  twitter: {
    card: "summary_large_image",
    title: "Beach volleyball player rankings · Duna",
    description:
      "Official world tour points and Duna's evidence-based Sand Rating in one player index.",
  },
};

type Gender = "men" | "women";
type RankingView = "world" | "duna";
interface RankingsCountryOption {
  readonly code: string;
  readonly name: string;
  readonly count: number;
  readonly href: string;
}
type WorldRow = PublicWorldRankings["world"][Gender][number];

function rankingHref(
  view: RankingView,
  gender: Gender,
  country?: string,
  showAll = false,
) {
  const params = new URLSearchParams({ view, gender });
  if (country) params.set("country", country);
  if (showAll) params.set("show", "all");
  return `/rankings?${params.toString()}`;
}

function movement(row: WorldRow) {
  return row.previousRank === undefined
    ? undefined
    : row.previousRank - row.rank;
}

export default async function RankingsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly view?: string;
    readonly gender?: string;
    readonly country?: string;
    readonly show?: string;
  }>;
}) {
  const [
    { view: rawView, gender: rawGender, country: rawCountry, show: rawShow },
    caller,
  ] = await Promise.all([searchParams, getServerCaller()]);
  const view: RankingView = rawView === "duna" ? "duna" : "world";
  const gender: Gender = rawGender === "women" ? "women" : "men";
  const rankings = await caller.public.worldRankings().catch(() => undefined);
  const worldRows = rankings?.world[gender] ?? [];
  const dunaRows = rankings?.duna[gender] ?? [];
  const allActiveRows = view === "world" ? worldRows : dunaRows;
  const availableCountries = new Set(
    allActiveRows.flatMap((row) =>
      row.countryCode ? [row.countryCode.toUpperCase()] : [],
    ),
  );
  const requestedCountry = rawCountry?.trim().toUpperCase();
  const country =
    requestedCountry && availableCountries.has(requestedCountry)
      ? requestedCountry
      : undefined;
  const filteredWorldRows = country
    ? worldRows.filter((row) => row.countryCode?.toUpperCase() === country)
    : worldRows;
  const filteredDunaRows = country
    ? dunaRows.filter((row) => row.countryCode?.toUpperCase() === country)
    : dunaRows;
  const activeRows = view === "world" ? filteredWorldRows : filteredDunaRows;
  const showAll = rawShow === "all";
  const visibleWorldRows = showAll
    ? filteredWorldRows
    : filteredWorldRows.slice(0, 25);
  const visibleDunaRows = showAll
    ? filteredDunaRows
    : filteredDunaRows.slice(0, 25);
  const profilePages = activeRows.filter((row) => row.publicPath).length;
  const sandRated = activeRows.filter(
    (row) => typeof row.sandRating === "number",
  ).length;
  const selectedCountryName = country
    ? (countryName(country) ?? country)
    : undefined;
  const countryCounts = new Map<string, number>();
  for (const row of allActiveRows) {
    const code = row.countryCode?.toUpperCase();
    if (code) countryCounts.set(code, (countryCounts.get(code) ?? 0) + 1);
  }
  const countryOptions: RankingsCountryOption[] = [...countryCounts]
    .map(([code, count]) => ({
      code,
      count,
      name: countryName(code) ?? code,
      href: rankingHref(view, gender, code),
    }))
    .sort((left, right) => {
      const priority = (code: string) =>
        code === "USA" ? 0 : code === "BRA" ? 1 : 2;
      return (
        priority(left.code) - priority(right.code) ||
        left.name.localeCompare(right.name)
      );
    });
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${absolutePublicUrl("/rankings")}#page`,
        url: absolutePublicUrl(rankingHref(view, gender, country)),
        name: `${gender === "men" ? "Men's" : "Women's"} beach volleyball ${view === "world" ? "world rankings" : "Sand Rating rankings"}`,
        description: metadata.description,
        mainEntity: { "@id": `${absolutePublicUrl("/rankings")}#list` },
      },
      {
        "@type": "ItemList",
        "@id": `${absolutePublicUrl("/rankings")}#list`,
        name: `${gender === "men" ? "Men's" : "Women's"} top beach volleyball players`,
        numberOfItems: activeRows.length,
        itemListOrder: "https://schema.org/ItemListOrderAscending",
        itemListElement: activeRows.map((row) => ({
          "@type": "ListItem",
          position: row.rank,
          name: row.displayName,
          url: row.publicPath ? absolutePublicUrl(row.publicPath) : undefined,
          item: {
            "@type": "Person",
            name: row.displayName,
            nationality: row.countryCode
              ? { "@type": "Country", name: row.countryCode }
              : undefined,
          },
        })),
      },
      {
        "@type": "Dataset",
        name: "Duna beach volleyball ranking index",
        description:
          "A connected snapshot of official world tour points and Duna Sand Rating evidence.",
        creator: { "@type": "Organization", name: "Duna" },
        dateModified: rankings?.latestDates[gender],
        measurementTechnique:
          view === "world"
            ? "Official governing tour ranking points"
            : "Duna Sand Rating methodology",
      },
    ],
  };

  const lens = view === "world" ? "World ranking" : "Sand Rating";
  const shown = Math.min(showAll ? activeRows.length : 25, activeRows.length);
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
        type="application/ld+json"
      />
      <PageHero
        id="rankings-title"
        lead="Official tour points show who has earned position. Sand Rating estimates current playing strength from approved results. Read both, then open the matches behind each player."
        title="The players shaping beach volleyball now."
      />

      <section
        aria-labelledby="ranking-list-title"
        className="site-wrap site-sec"
        id="ranking-list"
      >
        <div className="site-ranktools">
          <nav aria-label="Ranking system" className="site-seglinks">
            <Link
              aria-current={view === "world" ? "page" : undefined}
              href={rankingHref("world", gender, country)}
              scroll={false}
            >
              World ranking
            </Link>
            <Link
              aria-current={view === "duna" ? "page" : undefined}
              href={rankingHref("duna", gender, country)}
              scroll={false}
            >
              Sand Rating
            </Link>
          </nav>
          <nav aria-label="Gender category" className="site-seglinks">
            <Link
              aria-current={gender === "men" ? "page" : undefined}
              href={rankingHref(view, "men", country)}
              scroll={false}
            >
              Men
            </Link>
            <Link
              aria-current={gender === "women" ? "page" : undefined}
              href={rankingHref(view, "women", country)}
              scroll={false}
            >
              Women
            </Link>
          </nav>
          {countryOptions.length > 0 ? (
            <form action="/rankings" className="site-rankfilter" method="get">
              <input name="view" type="hidden" value={view} />
              <input name="gender" type="hidden" value={gender} />
              <label htmlFor="rankings-country">Country</label>
              <select
                defaultValue={country ?? ""}
                id="rankings-country"
                name="country"
              >
                <option value="">All countries</option>
                {countryOptions.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.name} ({option.count})
                  </option>
                ))}
              </select>
              <button
                className="td-btn td-btn--secondary td-btn--sm"
                type="submit"
              >
                <span className="td-btn__label">Show</span>
              </button>
            </form>
          ) : null}
        </div>

        <header className="site-rankhead">
          <h2 className="site-h3" id="ranking-list-title">
            {gender === "men" ? "Men’s" : "Women’s"} {lens.toLowerCase()}
            {selectedCountryName ? `, ${selectedCountryName}` : ""}
          </h2>
          <p className="site-meta td-num">
            Showing {shown} of {activeRows.length} players. {profilePages} with
            a player page, {sandRated} with a Sand Rating.{" "}
            {view === "world"
              ? rankings?.latestDates[gender]
                ? `Tour snapshot ${rankings.latestDates[gender]}.`
                : "Tour snapshot pending."
              : "Updated with approved matches."}
          </p>
        </header>

        {activeRows.length > 0 ? (
          <ol className="site-ranklist">
            {view === "world"
              ? visibleWorldRows.map((row, index) => (
                  <RankingRow
                    key={`${row.personId ?? row.publicPath ?? row.displayName}-${row.rank}-${index}`}
                    row={row}
                  >
                    <span className="site-rank__who">
                      <b>
                        {row.displayName} <ProBadge rating={row.sandRating} />
                      </b>
                      <small className="td-num">
                        {row.countryCode
                          ? `${row.countryCode.toUpperCase()}, `
                          : ""}
                        {row.points.toFixed(0)} points
                      </small>
                    </span>
                    <span className="site-rank__fig">
                      <small>Sand Rating</small>
                      <span className="td-num">
                        {row.sandRating?.toFixed(2) ?? "Not rated"}
                      </span>
                    </span>
                    <Movement value={movement(row)} />
                  </RankingRow>
                ))
              : visibleDunaRows.map((row) => (
                  <RankingRow key={row.personId} row={row}>
                    <span className="site-rank__who">
                      <b>
                        {row.displayName} <ProBadge rating={row.sandRating} />
                      </b>
                      <small className="td-num">
                        {row.countryCode
                          ? `${row.countryCode.toUpperCase()}, `
                          : ""}
                        {row.ratedMatches} rated matches, {row.confidence}
                      </small>
                      {row.inactive && row.lastResultAt ? (
                        <small className="td-num">
                          <StatusChip>Inactive</StatusChip>{" "}
                          {dunaRatingLastPlayed(row.lastResultAt)}
                        </small>
                      ) : null}
                    </span>
                    <span className="site-rank__fig">
                      <small>Sand Rating</small>
                      <span className="td-num">
                        {row.sandRating.toFixed(2)}
                      </span>
                    </span>
                    <span className="site-rank__move td-num">
                      {row.worldRanking
                        ? `World ${row.worldRanking.rank}`
                        : "No world rank"}
                    </span>
                  </RankingRow>
                ))}
          </ol>
        ) : (
          <Surface className="site-nothing" variant="first-light">
            <p>
              <strong>This ranking snapshot has not been published yet.</strong>{" "}
              The Pro Tour pages have today’s events and matches.
            </p>
            <ArrowLink href={siteLinks.proTour}>Pro Tour</ArrowLink>
          </Surface>
        )}

        {activeRows.length > 25 ? (
          <div className="site-actions">
            <LinkButton
              href={`${rankingHref(view, gender, country, !showAll)}#ranking-list`}
              variant="secondary"
            >
              {showAll
                ? "Show the top 25"
                : `See all ${activeRows.length}${selectedCountryName ? ` from ${selectedCountryName}` : ""}`}
            </LinkButton>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="lenses-title" className="site-wrap site-sec">
        <Surface className="site-panel" variant="first-light">
          <div className="site-panel__copy">
            <SectionHeadline id="lenses-title">
              Position and playing strength are not the same thing.
            </SectionHeadline>
          </div>
          <div className="site-panel__side site-door">
            <p className="site-lead">
              Official world rankings follow the governing tour’s points,
              eligibility and expiration rules. Duna preserves that snapshot.
            </p>
            <p className="site-lead">
              Sand Rating uses approved outcomes, opponent strength, partner
              composition, score margin, uncertainty and evidence quality to
              estimate the form a player brings to the next match.
            </p>
            <div className="site-actions">
              <LinkButton href={siteLinks.ratingMethod} variant="secondary">
                How Sand Rating works
              </LinkButton>
            </div>
          </div>
        </Surface>
      </section>
    </main>
  );
}

/** How far a player moved since the last snapshot, in words and a mark. */
function Movement({ value }: { readonly value?: number }) {
  if (value === undefined) {
    return <span className="site-rank__move">New</span>;
  }
  if (value === 0) {
    return <span className="site-rank__move">No change</span>;
  }
  return (
    <span className="site-rank__move td-num">
      {value > 0 ? `Up ${value}` : `Down ${Math.abs(value)}`}
    </span>
  );
}

function RankingRow({
  children,
  row,
}: {
  readonly children: ReactNode;
  readonly row: {
    readonly rank: number;
    readonly displayName: string;
    readonly publicPath?: string;
  };
}) {
  const inner = (
    <>
      <span className="site-rank__n td-num">{row.rank}</span>
      {children}
      {row.publicPath ? (
        <Icon name="chevron-right" size="control" />
      ) : (
        <span aria-hidden="true" />
      )}
    </>
  );
  return (
    <li>
      {row.publicPath ? (
        <Link className="site-rank" href={row.publicPath} prefetch={false}>
          {inner}
        </Link>
      ) : (
        <div className="site-rank">{inner}</div>
      )}
    </li>
  );
}
