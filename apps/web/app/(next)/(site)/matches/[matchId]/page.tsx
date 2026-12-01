import "@/components/public/public.css";
import "../match.css";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { MatchPage, teamLabel } from "@/components/public/match-page";
import { getServerCaller } from "@/lib/api";
import {
  matchJsonLd,
  professionalOgImageUrl,
  serializeJsonLd,
} from "@/lib/pro-seo";
import { publicSourceUrl } from "@/components/public/format";

export const dynamic = "force-dynamic";

type Params = Promise<{ matchId: string }>;

const loadMatch = cache(async (matchId: string) => {
  const caller = await getServerCaller();
  const [match, publicVideos, playerVideos, comments] = await Promise.all([
    caller.public.matchDetails({ matchId }).catch(() => undefined),
    caller.public.videos({ matchId }).catch(() => []),
    caller.player.matchVideos({ matchId }).catch(() => undefined),
    caller.public
      .communityComments({ subject: { type: "match", id: matchId } })
      .catch(() => []),
  ]);
  return { comments, match, videos: playerVideos ?? publicVideos };
});

export async function generateMetadata({
  params,
}: {
  readonly params: Params;
}): Promise<Metadata> {
  const { matchId } = await params;
  const { match } = await loadMatch(matchId);
  if (!match) return { title: "Beach volleyball match · Duna" };
  const title = `${teamLabel(match.teamA, true)} vs ${teamLabel(match.teamB, true)}`;
  const description = `${title} at ${match.eventName ?? match.venueName}. View the set scores, players, and Duna Sand Rating model context.`;
  const socialImage = professionalOgImageUrl({
    title,
    eyebrow: match.eventName ?? "Beach volleyball match",
    detail: match.score
      .map(([teamA, teamB]) => `${teamA}–${teamB}`)
      .join(" · "),
  });
  return {
    title,
    description,
    alternates: {
      canonical: `/matches/${matchId}`,
      types: { "text/markdown": `/matches/${matchId}.md` },
    },
    openGraph: {
      title,
      description,
      type: "website",
      url: `/matches/${matchId}`,
      siteName: "Duna",
      images: [{ url: socialImage, alt: `${title} match result` }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [socialImage],
    },
    robots: { index: true, follow: true },
  };
}

/**
 * A verified match (`/matches/[matchId]`). `?notes=` carries a private
 * journal invite. Only matches the server publishes resolve; anything else
 * is not found.
 */
export default async function PublicMatchRoute({
  params,
  searchParams,
}: {
  readonly params: Params;
  readonly searchParams: Promise<{ notes?: string | readonly string[] }>;
}) {
  const { matchId } = await params;
  const query = await searchParams;
  const shareToken =
    typeof query.notes === "string" ? query.notes : query.notes?.[0];
  const { comments, match, videos } = await loadMatch(matchId);
  if (!match) notFound();
  const caller = await getServerCaller();
  const [market, wallet, journal, access] = await Promise.all([
    caller.public.matchPredictionMarket({ matchId }).catch(() => undefined),
    caller.player.predictionWallet().catch(() => undefined),
    caller.player.matchJournal({ matchId }).catch(() => undefined),
    caller.player.communityAccess().catch(() => undefined),
  ]);
  const marketComments = market
    ? await caller.public
        .communityComments({
          subject: { type: "prediction-market", id: market.id },
        })
        .catch(() => [])
    : [];
  const structuredData = matchJsonLd(match, publicSourceUrl(match.sourceUrl));
  return (
    <>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
        type="application/ld+json"
      />
      <MatchPage
        access={access}
        comments={comments}
        journal={journal}
        market={market}
        marketComments={marketComments}
        match={match}
        matchId={matchId}
        returnTo={`/matches/${matchId}`}
        shareToken={shareToken}
        videos={videos}
        wallet={wallet}
      />
    </>
  );
}
