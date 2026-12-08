import "../../detail.css";
import "../../event-detail.css";
import "@/components/live/live.css";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { load, value } from "@/components/club/load";
import { serializeGraph } from "@/components/club/structured-data";
import { clubThemeView } from "@/components/club/theme";
import { pageViewer } from "@/components/club/viewer";
import {
  EventPage,
  ProEventSummary,
  type EventExtras,
} from "@/components/event/event-page";
import { eventWhen, startConditions } from "@/components/event/event-model";
import {
  DEFAULT_SEARCH,
  discoveryHref,
} from "@/components/site/search/search-query";
import { eventJsonLd } from "@/components/event/structured-data";
import {
  isMembersOnly,
  totalPoolWords,
} from "@/components/live/event-extras-model";
import {
  loadEventExtras,
  loadLeadTrail,
  loadLiveViewer,
  loadSnapshot,
  type EventExtrasData,
} from "@/components/live/live-data";
import { demoMatchEventSlug, matchSessionId } from "@/components/player/demo";
import { MatchPanel } from "@/components/player/shared/match-panel";
import { matchPlaceAction } from "@/components/player/shared/shared-model";
import { siteOgImage } from "@/components/site/og";
import { getServerCaller, getServerContext } from "@/lib/api";
import {
  absolutePublicUrl,
  professionalEventDescription,
  professionalEventImages,
  professionalEventJsonLd,
  serializeJsonLd,
} from "@/lib/pro-seo";

type Params = Promise<{ slug: string }>;

const loadEvent = cache(async (slug: string) => {
  const caller = await getServerCaller();
  const event = await load(
    () => caller.public.eventBySlug({ slug }),
    "web.event.load",
    { slug },
  );
  // A professional event shares the address space; read it only when there
  // is no club event of that name.
  const proEvent =
    event.status === "ok"
      ? undefined
      : await caller.public.proEvent({ slug }).catch(() => undefined);
  return { event, proEvent };
});

export async function generateMetadata({
  params,
}: {
  readonly params: Params;
}): Promise<Metadata> {
  const { slug } = await params;
  const { event: loaded, proEvent } = await loadEvent(slug);
  const event = value(loaded);
  const canonical = `/events/${slug}`;
  if (!event && !proEvent) {
    return { title: "Event not found", robots: { index: false } };
  }
  const title = event?.title ?? proEvent!.name;
  // The prize pool the club published and the event's state lead the
  // sharing card's words; nothing here is a number the server did not send.
  const more =
    event?.kind === "tournament" ? await loadEventExtras(slug) : undefined;
  const pool = totalPoolWords(more?.prizes);
  const lead = [
    more?.results?.phase === "confirmed"
      ? "Results confirmed."
      : more?.results?.phase === "finished"
        ? "Finished."
        : undefined,
    pool
      ? `${pool.projected ? "Projected prize pool" : "Prize pool"} ${pool.amount}.`
      : undefined,
    more?.access && isMembersOnly(more.access.event)
      ? "Members only."
      : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  const description = (
    event
      ? `${lead ? `${lead} ` : ""}${
          event.shortSummary ??
          `${title}: ${eventWhen(event).day} at ${event.location?.venueName ?? event.venueName}. Register on Duna.`
        }`
      : professionalEventDescription(proEvent!)
  ).slice(0, 155);
  const eventImage = event
    ? (event.media?.find((media) => media.kind === "image")?.url ??
      event.imageUrl)
    : professionalEventImages(proEvent!)[0]?.url;
  const image = eventImage
    ? absolutePublicUrl(eventImage)
    : siteOgImage({
        title,
        eyebrow: event ? eventWhen(event).day : "Pro Tour",
        concept: "score",
      });
  return {
    title,
    description,
    alternates: {
      canonical,
      types: { "text/markdown": `${canonical}.md` },
    },
    openGraph: {
      title,
      description,
      type: "website",
      url: canonical,
      siteName: "Duna",
      images: [{ url: image, alt: title }],
    },
    twitter: { card: "summary_large_image", title, description },
    // A demo club's event opens by direct link but is never indexed.
    robots: event?.demo
      ? { index: false, follow: false }
      : { index: true, follow: true },
  };
}

export default async function EventRoute({
  params,
}: {
  readonly params: Params;
}) {
  const { slug } = await params;
  // Demo mode: the demo match's own address is the demo pickup's page.
  const demoSlug = demoMatchEventSlug(slug);
  if (demoSlug) redirect(`/events/${demoSlug}`);
  const [{ event, proEvent }, viewer] = await Promise.all([
    loadEvent(slug),
    pageViewer(),
  ]);
  // A retired single-session league now lives as a league season.
  if (
    event.status === "missing" ||
    (event.status === "ok" && event.value.kind === "league")
  ) {
    const season = await (
      await getServerCaller()
    ).public.leagues
      .legacy({ sessionSlug: slug })
      .catch(() => null);
    if (season) {
      redirect(
        `/clubs/${season.organizationSlug}/leagues/${season.seasonSlug}`,
      );
    }
  }
  if (event.status !== "ok") {
    if (proEvent) {
      return (
        <>
          <script
            dangerouslySetInnerHTML={{
              __html: serializeJsonLd(professionalEventJsonLd(proEvent)),
            }}
            type="application/ld+json"
          />
          <ProEventSummary event={proEvent} />
        </>
      );
    }
    if (event.status === "missing") notFound();
    throw new Error(`Event ${slug} did not load`);
  }
  const caller = await getServerCaller();
  const organizationSlug = event.value.organizationSlug;
  const now = (await getServerContext()).now.getTime();
  const location = event.value.location;
  const located =
    location?.latitude !== undefined && location.longitude !== undefined;
  const startsSoon =
    Date.parse(event.value.startsAt) - now < 72 * 3_600_000 &&
    Date.parse(event.value.endsAt) > now;
  const [snapshot, organiser, videos, predictions, forecast, live2] =
    await Promise.all([
      // The live answer (courts, pools, bracket): only a tournament has one.
      event.value.kind === "tournament"
        ? loadSnapshot(slug)
        : Promise.resolve({ status: "missing" as const }),
      organizationSlug
        ? caller.public
            .organizationStorefront({ slug: organizationSlug })
            .catch(() => undefined)
        : Promise.resolve(undefined),
      caller.public.videos({ eventId: event.value.id }).catch(() => []),
      caller.public
        .eventPredictionMarkets({ eventSlug: slug })
        .catch(() => undefined),
      located && startsSoon
        ? caller.public.conditions
            .forecast({
              place: {
                latitude: location!.latitude!,
                longitude: location!.longitude!,
              },
              from: event.value.startsAt,
              hours: 2,
            })
            .catch(() => undefined)
        : Promise.resolve(undefined),
      // Members only, prize money and final placings: a tournament's.
      event.value.kind === "tournament"
        ? loadEventExtras(slug)
        : Promise.resolve({} as EventExtrasData),
    ]);
  const conditions = startConditions({
    startsAt: event.value.startsAt,
    forecast,
    weather: event.value.weather,
  });
  const nearbyHref = located
    ? discoveryHref({
        ...DEFAULT_SEARCH,
        where: {
          kind: "place",
          label: location!.venueName,
          latitude: location!.latitude!,
          longitude: location!.longitude!,
          source: "duna",
        },
      })
    : undefined;
  // For a signed-in person, the server says whether they may enter each
  // members-only division, and why not in its own words.
  const sessionId =
    snapshot.status === "ok"
      ? snapshot.value.snapshot.event.id
      : event.value.id;
  const membersOnly = (live2.access?.divisions ?? []).filter(
    (division) => division.access === "members_only",
  );
  const mine =
    viewer.signedIn && membersOnly.length
      ? await Promise.all(
          membersOnly.slice(0, 12).map((division) =>
            caller.player.live
              .entryAccess({ sessionId, divisionId: division.divisionId })
              .then((answer) => ({ id: division.divisionId, answer }))
              .catch(() => undefined),
          ),
        )
      : [];
  const extras: EventExtras = {
    ...(live2.access ? { access: live2.access } : {}),
    ...(live2.prizes ? { prizes: live2.prizes } : {}),
    entryAllowed: mine.flatMap((entry) =>
      entry?.answer.allowed ? [entry.id] : [],
    ),
    entryRefusals: {
      divisions: Object.fromEntries(
        mine.flatMap((entry) =>
          entry && !entry.answer.allowed && entry.answer.message
            ? [[entry.id, entry.answer.message]]
            : [],
        ),
      ),
    },
    videos: videos
      .filter((video) => video.status === "ready" || video.status === "live")
      .slice(0, 6)
      .map((video) => ({
        id: video.id,
        title: video.title,
        live: video.status === "live",
      })),
    predictionCount: predictions?.markets.length ?? 0,
    ...(conditions ? { conditions } : {}),
    ...(nearbyHref ? { nearbyHref } : {}),
  };
  // A pickup match's court and join requests: a signed-in person's own
  // answer (the server decides what they may see and decide).
  const pickupId =
    event.value.kind === "pickup" ? matchSessionId(event.value.id) : undefined;
  const [matchStatus, matchBooking] =
    pickupId && viewer.signedIn
      ? await Promise.all([
          caller.player.sharedBookings
            .match({ pickupSessionId: pickupId })
            .catch(() => undefined),
          caller.player.sharedBookings
            .mine()
            .then((bookings) =>
              bookings.find(
                (booking) => booking.match?.pickupSessionId === pickupId,
              ),
            )
            .catch(() => undefined),
        ])
      : [undefined, undefined];
  const [liveViewer, leadTrail] =
    snapshot.status === "ok"
      ? await Promise.all([
          loadLiveViewer(snapshot.value.snapshot.event.id),
          loadLeadTrail(snapshot.value.snapshot),
        ])
      : [undefined, undefined];
  return (
    <>
      <script
        dangerouslySetInnerHTML={{
          __html: serializeGraph(eventJsonLd(event.value)),
        }}
        type="application/ld+json"
      />
      <EventPage
        event={event.value}
        live={
          snapshot.status === "ok" && liveViewer
            ? {
                snapshot: snapshot.value.snapshot,
                version: snapshot.value.version,
                ...(leadTrail ? { leadTrail } : {}),
                viewer: {
                  signedIn: liveViewer.signedIn,
                  entrant: liveViewer.entrant,
                  ownTeamIds: liveViewer.ownTeamIds,
                  followedTeamIds: liveViewer.followedTeamIds,
                },
              }
            : undefined
        }
        extras={extras}
        {...(matchStatus && matchPlaceAction(matchStatus, event.value)
          ? { placeAction: matchPlaceAction(matchStatus, event.value) }
          : {})}
        {...(matchStatus
          ? {
              matchPanel: (
                <MatchPanel
                  status={matchStatus}
                  {...(matchBooking ? { booking: matchBooking } : {})}
                />
              ),
            }
          : {})}
        organiserColor={clubThemeView(organiser?.theme).color}
        viewer={viewer}
      />
    </>
  );
}
