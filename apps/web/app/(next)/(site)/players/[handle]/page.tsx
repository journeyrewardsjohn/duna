import "@/components/public/public.css";
import "../player.css";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  PlayerProfile,
  RankedPlayerProfile,
} from "@/components/public/player-profile";
import { playerFacts } from "@/components/public/player-model";
import { formatDay } from "@/components/public/format";
import { getServerCaller } from "@/lib/api";
import {
  absolutePublicUrl,
  professionalOgImageUrl,
  serializeJsonLd,
} from "@/lib/pro-seo";
import {
  getProfessionalEditorialSummary,
  professionalEditorialHash,
} from "@/lib/pro-editorial";

type Params = Promise<{ handle: string }>;

export async function generateMetadata({
  params,
}: {
  readonly params: Params;
}): Promise<Metadata> {
  const { handle } = await params;
  const caller = await getServerCaller();
  const route = await caller.public
    .playerRoute({ identifier: handle })
    .catch(() => undefined);
  if (!route) {
    const rankedPlayer = await caller.public
      .worldRankingPlayer({ identifier: handle })
      .catch(() => undefined);
    if (!rankedPlayer) return { title: "Player not found" };
    const { ranking } = rankedPlayer;
    const description = `${ranking.displayName} is currently world ranked #${ranking.rank} with ${ranking.points.toFixed(0)} tour points. Explore the official ranking snapshot, team context, and Duna profile connection status.`;
    const image = professionalOgImageUrl({
      title: ranking.displayName,
      eyebrow: `${ranking.genderCategory === "men" ? "Men's" : "Women's"} world ranking #${ranking.rank}`,
      detail: `${ranking.points.toFixed(0)} tour points · ${ranking.countryCode ?? "International"}`,
    });
    return {
      title: `${ranking.displayName} beach volleyball profile`,
      description,
      alternates: {
        canonical: rankedPlayer.canonicalPath,
        types: { "text/markdown": "/rankings.md" },
      },
      openGraph: {
        title: `${ranking.displayName} · World #${ranking.rank}`,
        description,
        type: "profile",
        url: rankedPlayer.canonicalPath,
        siteName: "Duna",
        images: [{ url: image, alt: `${ranking.displayName} player profile` }],
      },
      twitter: {
        card: "summary_large_image",
        title: `${ranking.displayName} · World #${ranking.rank}`,
        description,
        images: [image],
      },
      robots: { index: true, follow: true },
    };
  }
  const { player } = route;
  const intelligence = await caller.public
    .playerIntelligence({ handle: player.handle })
    .catch(() => undefined);
  const description =
    intelligence?.profile?.shortBio ??
    `${player.displayName}'s Sand Rating, world ranking, verified beach volleyball results, upcoming events, partners, and performance trends.`;
  const image =
    intelligence?.profile?.heroImageUrl ??
    intelligence?.profile?.cutoutImageUrl ??
    player.avatarUrl ??
    professionalOgImageUrl({
      title: player.displayName,
      eyebrow: "Duna player profile",
      detail: `Sand Rating ${player.rating.display.toFixed(2)} · verified results · upcoming events`,
    });
  return {
    title: `${player.displayName} beach volleyball profile`,
    description,
    alternates: {
      canonical: route.canonicalPath,
      types: { "text/markdown": `${route.canonicalPath}.md` },
    },
    openGraph: {
      title: `${player.displayName} · Sand Rating ${player.rating.display.toFixed(2)}`,
      description,
      type: "profile",
      url: route.canonicalPath,
      siteName: "Duna",
      images: [
        { url: image, alt: `${player.displayName} beach volleyball profile` },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${player.displayName} · Sand Rating ${player.rating.display.toFixed(2)}`,
      description,
      images: [image],
    },
    robots: { index: true, follow: true },
  };
}

/**
 * A player's public profile (`/players/[handle]`): a Duna player with a
 * verified record, or a world-ranked athlete whose Duna identity is still
 * connecting. Old and alternate identifiers redirect to the canonical
 * address. The server decides what is public (hidden and junior profiles
 * never resolve here).
 */
export default async function PublicPlayerPage({
  params,
}: {
  readonly params: Params;
}) {
  const { handle } = await params;
  const caller = await getServerCaller();
  const route = await caller.public
    .playerRoute({ identifier: handle })
    .catch(() => undefined);
  if (!route) {
    const rankedPlayer = await caller.public
      .worldRankingPlayer({ identifier: handle })
      .catch(() => undefined);
    if (!rankedPlayer) notFound();
    if (rankedPlayer.connectedPublicPath) {
      redirect(rankedPlayer.connectedPublicPath);
    }
    if (rankedPlayer.canonicalPath !== `/players/${handle}`) {
      redirect(rankedPlayer.canonicalPath);
    }
    const { ranking } = rankedPlayer;
    const profileUrl = absolutePublicUrl(rankedPlayer.canonicalPath);
    const genderLabel = ranking.genderCategory === "men" ? "Men’s" : "Women’s";
    const structuredData = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "ProfilePage",
          "@id": `${profileUrl}#page`,
          url: profileUrl,
          name: `${ranking.displayName} beach volleyball profile`,
          mainEntity: { "@id": `${profileUrl}#person` },
          dateModified: ranking.rankingDate,
        },
        {
          "@type": "Person",
          "@id": `${profileUrl}#person`,
          name: ranking.displayName,
          url: profileUrl,
          jobTitle: "Professional beach volleyball player",
          nationality: ranking.countryCode
            ? { "@type": "Country", name: ranking.countryCode }
            : undefined,
          description: `${genderLabel} world-ranked beach volleyball player at #${ranking.rank} with ${ranking.points.toFixed(0)} tour points.`,
        },
        {
          "@type": "Dataset",
          "@id": `${profileUrl}#ranking`,
          name: `${ranking.displayName} official world ranking snapshot`,
          about: { "@id": `${profileUrl}#person` },
          dateModified: ranking.rankingDate,
          variableMeasured: ["World ranking", "Tour points"],
          creator: { "@type": "Organization", name: "Duna" },
        },
      ],
    };
    return (
      <>
        <script
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
          type="application/ld+json"
        />
        <RankedPlayerProfile profile={rankedPlayer} />
      </>
    );
  }
  if (route.canonicalPath !== `/players/${handle}`) {
    redirect(route.canonicalPath);
  }
  const { player } = route;
  const [performance, intelligence, videos, competition] = await Promise.all([
    caller.public
      .playerPerformance({ handle: player.handle })
      .catch(() => undefined),
    caller.public
      .playerIntelligence({ handle: player.handle })
      .catch(() => undefined),
    caller.public.videos({ ownerHandle: player.handle }).catch(() => []),
    caller.public.ratingOnboarding
      .competition({ handle: player.handle })
      .catch(() => null),
  ]);
  const followState = await caller.player
    .playerFollowState({ playerPersonId: player.id })
    .catch(() => undefined);
  const facts = playerFacts({
    personId: player.id,
    ratingDelta: player.rating.delta,
    performance,
  });
  const { history, wins, losses, unknown, earliest, latest } = facts;
  const fallbackSummary = history.length
    ? `${player.displayName} has ${wins} verified wins and ${losses} losses across ${history.length} rated results in Duna. The connected record runs from ${formatDay(earliest!.occurredAt)} through ${formatDay(latest!.occurredAt)}, with a current Sand Rating of ${player.rating.display.toFixed(2)}.`
    : `${player.displayName}'s Duna profile is connected, but no approved match evidence is available yet.`;
  const editorial =
    player.isProfessional && history.length > 0
      ? await getProfessionalEditorialSummary({
          kind: "player",
          subject: player.displayName,
          facts: [
            `Current Sand Rating: ${player.rating.display.toFixed(2)} (${player.rating.discipline.replace("-", " ")}).`,
            `Verified record: ${wins} wins, ${losses} losses, ${unknown} unresolved results, across ${history.length} rated matches.`,
            `Last ten form: ${facts.recentWins} wins in ${facts.recent.length} decided or connected matches.`,
            `Net rating movement: ${facts.netRatingChange >= 0 ? "+" : ""}${facts.netRatingChange.toFixed(2)}.`,
            `Model-defined upset wins: ${facts.upsetWins.length}.`,
            performance?.worldRanking
              ? `Latest connected world ranking: ${performance.worldRanking.rank} with ${performance.worldRanking.points.toFixed(0)} points on ${performance.worldRanking.rankingDate}.`
              : "No current world ranking is connected.",
            facts.partners.length
              ? `Most frequent connected partners: ${facts.partners
                  .slice(0, 3)
                  .map(
                    (row) =>
                      `${row.name} (${row.matches} matches, ${row.wins}-${row.losses})`,
                  )
                  .join("; ")}.`
              : "No resolved partnership record is available.",
          ],
          fallback: fallbackSummary,
          contentHash: professionalEditorialHash({
            playerId: player.id,
            rating: player.rating.display,
            ranking: performance?.worldRanking,
            matches: history.map((event) => [
              event.matchId,
              event.occurredAt,
              event.afterDisplay,
            ]),
          }),
        })
      : undefined;
  const enrichment = intelligence?.profile;
  const countryCode =
    enrichment?.countryCode ?? performance?.worldRanking?.countryCode;
  const profileImage = enrichment?.cutoutImageUrl ?? player.avatarUrl;
  const profileUrl = absolutePublicUrl(route.canonicalPath);
  const sameAs = (enrichment?.links ?? [])
    .filter((link) => link.kind !== "news")
    .map((link) => link.url);
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "ProfilePage",
        "@id": `${profileUrl}#page`,
        url: profileUrl,
        name: `${player.displayName} beach volleyball profile`,
        description: enrichment?.shortBio ?? editorial ?? fallbackSummary,
        mainEntity: { "@id": `${profileUrl}#person` },
        breadcrumb: { "@id": `${profileUrl}#breadcrumb` },
        encoding: {
          "@type": "MediaObject",
          encodingFormat: "text/markdown",
          contentUrl: absolutePublicUrl(`${route.canonicalPath}.md`),
        },
        publisher: {
          "@type": "Organization",
          "@id": `${absolutePublicUrl("/")}#organization`,
          name: "Duna",
          url: absolutePublicUrl("/"),
        },
        dateModified:
          enrichment?.publishedAt ?? latest?.occurredAt ?? undefined,
      },
      {
        "@type": "Person",
        "@id": `${profileUrl}#person`,
        identifier: player.id,
        name: player.displayName,
        alternateName: `@${player.handle}`,
        url: profileUrl,
        image: profileImage,
        description: enrichment?.biography ?? editorial ?? fallbackSummary,
        jobTitle: player.isProfessional
          ? "Professional beach volleyball player"
          : "Beach volleyball player",
        nationality: countryCode
          ? { "@type": "Country", name: countryCode }
          : undefined,
        homeLocation:
          (enrichment?.hometown ?? player.homeMarket)
            ? {
                "@type": "Place",
                name: enrichment?.hometown ?? player.homeMarket,
              }
            : undefined,
        alumniOf: enrichment?.collegeName
          ? { "@type": "CollegeOrUniversity", name: enrichment.collegeName }
          : undefined,
        sameAs,
        knowsAbout: ["Beach volleyball", "Sand Rating"],
        subjectOf: { "@id": `${profileUrl}#performance` },
      },
      {
        "@type": "Dataset",
        "@id": `${profileUrl}#performance`,
        url: profileUrl,
        name: `${player.displayName} verified beach volleyball performance`,
        description: fallbackSummary,
        about: { "@id": `${profileUrl}#person` },
        creator: { "@type": "Organization", name: "Duna" },
        dateModified:
          enrichment?.publishedAt ?? latest?.occurredAt ?? undefined,
        measurementTechnique: "Duna Sand Rating methodology",
        temporalCoverage:
          earliest && latest
            ? `${earliest.occurredAt}/${latest.occurredAt}`
            : undefined,
        variableMeasured: [
          {
            "@type": "PropertyValue",
            name: "Sand Rating",
            value: player.rating.display,
          },
          { "@type": "PropertyValue", name: "Verified wins", value: wins },
          { "@type": "PropertyValue", name: "Verified losses", value: losses },
          {
            "@type": "PropertyValue",
            name: "Win percentage",
            value: facts.winRate,
          },
        ],
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${profileUrl}#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Duna",
            item: absolutePublicUrl("/"),
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Rankings",
            item: absolutePublicUrl("/rankings"),
          },
          { "@type": "ListItem", position: 3, name: player.displayName },
        ],
      },
    ],
  };

  return (
    <>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
        type="application/ld+json"
      />
      <PlayerProfile
        canonicalPath={route.canonicalPath}
        competition={competition}
        editorial={editorial}
        facts={facts}
        followState={followState}
        intelligence={intelligence}
        performance={performance}
        player={player}
        videos={videos}
      />
    </>
  );
}
