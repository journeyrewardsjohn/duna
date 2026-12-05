import { buttonClassName } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { cache } from "react";
import {
  MOMENT_ANIMATION,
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
 * Facebook and LinkedIn. Junior and hidden-player rules were applied by the
 * server when the link was made; this page reads only that snapshot.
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
  const animated = momentPowder(card) !== undefined;
  return {
    title: card.headline,
    description,
    robots: NO_INDEX,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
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
        // Clients that play an animated image in a preview (Slack, Discord)
        // take the first image; the still stays first for the ones that do
        // not, so the animated card is offered last, never instead.
        ...(animated
          ? [
              {
                url: `${url}/card.gif`,
                width: MOMENT_ANIMATION.width,
                height: MOMENT_ANIMATION.height,
                alt: card.accessibilityLabel,
                type: "image/gif",
              },
            ]
          : []),
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: card.headline,
      description,
      images: [{ url: image("link"), alt: card.accessibilityLabel }],
    },
  };
}

export default async function SharedMomentPage({ params }: Props) {
  const { token } = await params;
  const share = await loadShare(token);
  if (share.state !== "active") {
    return (
      <main className="td-shared-moment" id="main">
        <h1 className="td-shared-moment__title">
          This link is no longer shared.
        </h1>
        <p className="td-shared-moment__detail">
          {share.state === "revoked"
            ? "The person who shared it has taken it down."
            : "Check the link, or ask the person who sent it."}
        </p>
        <Link className={buttonClassName({ variant: "primary" })} href="/">
          Go to Duna
        </Link>
      </main>
    );
  }
  const { card } = share;
  const drawn = momentShareCard(card);
  const facts = [card.event, card.division, card.team, card.dateLabel].filter(
    Boolean,
  );
  return (
    <main className="td-shared-moment" id="main">
      {card.club ? (
        <p className="td-shared-moment__club">{card.club.name}</p>
      ) : null}
      {/* The image is the card people were sent; the words below say the
          same thing, so the picture is described once. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt={card.accessibilityLabel}
        className="td-shared-moment__card"
        height={1080}
        src={`/s/${token}/card?f=square`}
        width={1080}
      />
      <h1 className="td-shared-moment__title">{card.headline}</h1>
      {facts.length ? (
        <p className="td-shared-moment__detail">{facts.join(" · ")}</p>
      ) : null}
      {card.medal ? (
        <p className="td-shared-moment__detail" data-moment-place>
          {[card.medal.label, ...card.medal.marks].join(" · ")}
        </p>
      ) : null}
      {drawn.sides.length ? (
        <ul className="td-shared-moment__sides">
          {drawn.sides.map((side, index) => (
            <li key={index}>
              {side.name ?? side.people.map((person) => person.name).join(" / ")}
            </li>
          ))}
        </ul>
      ) : null}
      {drawn.score ? (
        <p className="td-shared-moment__score">{drawn.score}</p>
      ) : null}
      <Link
        className={buttonClassName({ variant: "primary" })}
        href={card.seePath}
      >
        See it on Duna
      </Link>
    </main>
  );
}
