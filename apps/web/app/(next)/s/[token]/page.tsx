import { buttonClassName } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { cache } from "react";
import { SiteBrand } from "@/components/site/brand";
import {
  MOMENT_VIDEO,
  momentCardTeam,
  momentPowder,
  momentShareCard,
} from "@/lib/moment-share";
import { absolutePublicUrl } from "@/lib/pro-seo";
import { createPublicCaller } from "@/lib/public-api";

/**
 * A shared moment's public page (docs/product/moments.md): an unguessable
 * link the person made and can revoke. It shows the card and the same facts
 * in words, nothing else, and a way in to Duna. It is never indexed, and its
 * tags are complete so the link unfurls in Messages, WhatsApp, Slack, X,
 * Facebook and LinkedIn. A moment with a powder cloud also offers a short
 * silent video (`og:video`), which Messages and Discord document playing in
 * the preview; every other client keeps the still card, which stays the
 * first image. Junior and hidden-player rules were applied by the server
 * when the link was made; this page reads only that snapshot.
 */
const loadShare = cache(async (token: string) => {
  const requestHeaders = await headers();
  return createPublicCaller({
    ipAddress: requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim(),
    userAgent: requestHeaders.get("user-agent") ?? undefined,
  })
    .public.moments.share({ token })
    .catch(() => ({ state: "not-found" as const }));
});

const NO_INDEX = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: { index: false, follow: false, noimageindex: true },
} as const;

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const share = await loadShare(token);
  if (share.state !== "active") {
    return { title: "This link is no longer shared", robots: NO_INDEX };
  }
  const { card } = share;
  const drawn = momentShareCard(card);
  const url = absolutePublicUrl(`/s/${token}`);
  const image = (format: string) => `${url}/card?f=${format}`;
  const description = [card.club?.name, drawn.detail]
    .filter(Boolean)
    .join(" · ");
  // A quiet moment (a loss, a place from 4th down) has no cloud to animate.
  const video = momentPowder(card) !== undefined;
  return {
    title: card.headline,
    description,
    robots: NO_INDEX,
    alternates: { canonical: url },
    openGraph: {
      // Discord plays `og:video` only on a `video.*` page; the others read
      // the title, description and image the same either way.
      type: video ? "video.other" : "website",
      siteName: "Duna",
      title: card.headline,
      description,
      url,
      images: [
        {
          url: image("link"),
          width: 1200,
          height: 630,
          alt: card.accessibilityLabel,
          type: "image/png",
        },
        {
          url: image("square"),
          width: 1080,
          height: 1080,
          alt: card.accessibilityLabel,
          type: "image/png",
        },
      ],
      ...(video
        ? {
            videos: [
              {
                url: `${url}/video.mp4`,
                secureUrl: `${url}/video.mp4`,
                type: "video/mp4",
                width: MOMENT_VIDEO.width,
                height: MOMENT_VIDEO.height,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: card.headline,
      description,
      images: [{ url: image("link"), alt: card.accessibilityLabel }],
    },
  };
}

/** Duna signs the page and is the way in. */
function Head() {
  return (
    <header className="td-shared-moment__head">
      <SiteBrand />
    </header>
  );
}

export default async function SharedMomentPage({ params }: Props) {
  const { token } = await params;
  const share = await loadShare(token);
  if (share.state !== "active") {
    return (
      <main className="td-shared-moment" id="main">
        <Head />
        <div className="td-shared-moment__body">
          <h1 className="td-shared-moment__title">
            This link is no longer shared.
          </h1>
          <p className="td-shared-moment__detail">
            {share.state === "revoked"
              ? "The person who shared it has taken it down."
              : "Check the link, or ask the person who sent it."}
          </p>
          <Link className={buttonClassName({ variant: "light" })} href="/">
            Go to Duna
          </Link>
        </div>
      </main>
    );
  }
  const { card } = share;
  const drawn = momentShareCard(card);
  const team = momentCardTeam(card);
  const facts = [card.event, card.division, card.dateLabel].filter(Boolean);
  const marks = card.medal ? [card.medal.label, ...card.medal.marks] : [];
  return (
    <main className="td-shared-moment" id="main">
      <Head />
      <div className="td-shared-moment__body">
        {/* The image is the card people were sent; the words below say the
            same thing, so the picture is described once. Wide screens get
            the wide card, phones the square one. */}
        <picture>
          <source
            height={630}
            media="(min-width: 720px)"
            srcSet={`/s/${token}/card?f=link`}
            width={1200}
          />
          <img
            alt={card.accessibilityLabel}
            className="td-shared-moment__card"
            height={1080}
            src={`/s/${token}/card?f=square`}
            width={1080}
          />
        </picture>
        <div className="td-shared-moment__words">
          {card.club ? (
            <p className="td-shared-moment__club">{card.club.name}</p>
          ) : null}
          <h1
            className="td-shared-moment__title"
            data-numeral={/\d/.test(card.headline) ? "" : undefined}
          >
            {card.headline}
          </h1>
          {team && !card.sides?.length && !card.headline.includes(team) ? (
            <p className="td-shared-moment__detail">{team}</p>
          ) : null}
          {facts.length ? (
            <p className="td-shared-moment__detail">{facts.join(" · ")}</p>
          ) : null}
          {marks.length ? (
            <ul className="td-shared-moment__marks" data-moment-place>
              {marks.map((mark) => (
                <li key={mark}>{mark}</li>
              ))}
            </ul>
          ) : null}
          {drawn.sides.length ? (
            <ul className="td-shared-moment__sides">
              {drawn.sides.map((side, index) => (
                <li key={index}>
                  {side.name ??
                    side.people.map((person) => person.name).join(" / ")}
                </li>
              ))}
            </ul>
          ) : null}
          {drawn.score ? (
            <p className="td-shared-moment__score">{drawn.score}</p>
          ) : null}
        </div>
        <Link
          className={buttonClassName({ variant: "light" })}
          href={card.seePath}
        >
          See it on Duna
        </Link>
      </div>
    </main>
  );
}
