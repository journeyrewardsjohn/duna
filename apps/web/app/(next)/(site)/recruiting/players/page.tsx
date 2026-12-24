import "../../pages.css";
import "@/components/site/recruiting/recruiting.css";

import {
  countryName,
  RECRUITING_COUNTRIES,
  RECRUITING_POSITIONS,
  RECRUITING_PROGRAMS,
  RECRUITING_STATES,
  recruitingPositionLabel,
  recruitingProgramLabel,
  recruitingStateLabel,
} from "@duna/core/recruiting";
import { Avatar, feetInches, SectionHeadline } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { LinkButton } from "@/components/site/link-button";
import { siteOgImage } from "@/components/site/og";
import { PlayerFilters } from "@/components/site/recruiting/player-filters";
import {
  collegeRecruitingHref,
  playerRecruitingHref,
} from "@/components/site/recruiting/recruiting-links";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";
import { createPublicCaller } from "@/lib/public-api";

const title = "Volleyball players open to colleges";
const description =
  "Players who chose an open listing: class, position, height and home. College coaches see the full page once Duna confirms them.";
const ogImage = siteOgImage({
  title: "Players open to colleges.",
  eyebrow: "Recruiting on Duna",
  concept: "score",
});

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/recruiting/players",
    types: { "text/markdown": "/recruiting/players.md" },
  },
  openGraph: {
    title: `${title} · Duna`,
    description,
    url: "/recruiting/players",
    siteName: "Duna",
    type: "website",
    images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${title} · Duna`,
    description,
    images: [ogImage],
  },
};

type Query = Record<string, string | string[] | undefined>;
const one = (value: Query[string]) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * The open listing: only players whose family chose it, only a first name
 * and last initial for juniors, and only facts that say nothing about where
 * they are on a given day.
 */
export default async function RecruitingPlayersPage({
  searchParams,
}: {
  readonly searchParams: Promise<Query>;
}) {
  const query = await searchParams;
  const year = Number(one(query.class));
  const program = RECRUITING_PROGRAMS.find(
    (item) => item.value === one(query.program),
  )?.value;
  const position = RECRUITING_POSITIONS.find(
    (item) => item.value === one(query.position),
  )?.value;
  const state = RECRUITING_STATES.find(
    (item) => item.value === one(query.state),
  )?.value;
  const country = RECRUITING_COUNTRIES.find(
    (item) => item.value === one(query.country),
  )?.value;
  const page = Math.min(
    100,
    Math.max(0, Math.floor(Number(one(query.page)) || 0)),
  );
  const now = new Date();
  const senior = now.getUTCFullYear() + (now.getUTCMonth() >= 7 ? 1 : 0);
  const gradYears = [0, 1, 2, 3, 4].map((step) => senior + step);
  const gradYear = gradYears.includes(year) ? year : undefined;
  const found = await createPublicCaller()
    .public.recruiting.players({
      gradYear,
      program,
      position,
      country,
      state,
      page,
    })
    .catch(() => undefined);
  const filtered = Boolean(gradYear || program || position || country || state);
  const pageHref = (next: number) => {
    const params = new URLSearchParams();
    if (gradYear) params.set("class", String(gradYear));
    if (program) params.set("program", program);
    if (position) params.set("position", position);
    if (country) params.set("country", country);
    if (state) params.set("state", state);
    if (next) params.set("page", String(next));
    const text = params.toString();
    return `/recruiting/players${text ? `?${text}` : ""}`;
  };
  const url = absolutePublicUrl("/recruiting/players");
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "CollectionPage",
                "@id": `${url}#webpage`,
                url,
                name: title,
                description,
                isPartOf: { "@id": `${absolutePublicUrl("/")}#website` },
              },
              {
                "@type": "BreadcrumbList",
                itemListElement: [
                  ["Duna", "/"],
                  ["Recruiting", "/recruiting"],
                  ["Players", "/recruiting/players"],
                ].map(([name, path], index) => ({
                  "@type": "ListItem",
                  position: index + 1,
                  name,
                  item: absolutePublicUrl(path!),
                })),
              },
            ],
          }),
        }}
        type="application/ld+json"
      />
      <section
        aria-labelledby="open-title"
        className="site-wrap site-sec site-recruit-list"
      >
        <SectionHeadline id="open-title" level={1}>
          Players open to colleges
        </SectionHeadline>
        <p className="site-lead">
          These players chose an open listing. Coaches see film, schedules and a
          contact once their college is confirmed.
        </p>
        <PlayerFilters
          gradYear={gradYear}
          gradYears={gradYears}
          country={country}
          position={position}
          program={program}
          state={state}
          total={found?.total}
        />
        {!found ? (
          <p className="site-notice" role="status">
            The list did not load. Refresh the page to try again.
          </p>
        ) : found.players.length ? (
          <>
            <ul className="site-recruit-rows">
              {found.players.map((player, index) => (
                <li key={`${player.name}-${index}`}>
                  <Avatar decorative name={player.name} />
                  <span className="site-recruit-rows__text">
                    <b>{player.name}</b>
                    <span className="site-meta">
                      {[
                        player.positions
                          .map(recruitingPositionLabel)
                          .join(", "),
                        player.programs.map(recruitingProgramLabel).join(", "),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="site-recruit-rows__facts td-num">
                    {[
                      player.gradYear ? `Class of ${player.gradYear}` : "",
                      player.heightMm ? feetInches(player.heightMm) : "",
                      [
                        player.state ? recruitingStateLabel(player.state) : "",
                        player.country &&
                        (player.country !== "US" || !player.state)
                          ? countryName(player.country)
                          : "",
                      ]
                        .filter(Boolean)
                        .join(", "),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {player.committedTo ? (
                      <span className="site-meta">
                        Committed to {player.committedTo}
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
            {found.total > found.pageSize ? (
              <nav aria-label="Pages" className="site-actions">
                {page > 0 ? (
                  <LinkButton href={pageHref(page - 1)} variant="secondary">
                    Previous
                  </LinkButton>
                ) : null}
                {(page + 1) * found.pageSize < found.total ? (
                  <LinkButton href={pageHref(page + 1)} variant="secondary">
                    Next
                  </LinkButton>
                ) : null}
              </nav>
            ) : null}
          </>
        ) : (
          <div className="site-empty">
            <p>
              {filtered
                ? "No open listing matches those filters. Try fewer."
                : "No player has an open listing yet. Most families share their page with confirmed colleges only."}
            </p>
          </div>
        )}
        <div className="site-actions">
          <LinkButton href={collegeRecruitingHref} variant="primary">
            I coach at a college
          </LinkButton>
          <LinkButton href={playerRecruitingHref} variant="secondary">
            Make your page
          </LinkButton>
        </div>
      </section>
    </main>
  );
}
