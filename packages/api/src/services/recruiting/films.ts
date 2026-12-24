/**
 * Duna videos on a recruiting page (docs/product/recruiting.md, "Film").
 *
 * A page may carry any recording the player made or is on, and one their
 * verified guardian made. The video stays as private as it was: a confirmed
 * college plays it inside Duna HQ while the page is up, checked every time,
 * with a source that expires. Taking the player off the video, deleting it,
 * or the club removing the camera ends that at once.
 */
import type { RecruitingFilm } from "@duna/db";
import {
  getDatabase,
  guardianships,
  people,
  videoParticipants,
  videos,
} from "@duna/db";
import { and, eq, inArray, or, type SQL, sql } from "drizzle-orm";
import type { ApiActor } from "../../context";
import type {
  RecruitingFilmPlayback,
  RecruitingPlayerDetail,
  RecruitingVideo,
} from "../../contracts/recruiting";
import { videoLinkRelations } from "../../video-link-gate";
import {
  loadVideoSummaries,
  playbackSource,
  VideoServiceError,
} from "../../video-service";
import { badRequest, conflict, notFound } from "../training-programs/shared";

/** Live recordings from a retired provider have nothing left to play. */
const kept = sql`(${videos.source} <> 'live' or ${videos.liveProvider} = 'cloudflare')`;

/** Recordings that are this player's to show. */
const theirs = (personId: string): SQL =>
  sql`(${kept} and ${or(
    eq(videos.ownerPersonId, personId),
    sql`exists (select 1 from ${videoParticipants}
      where ${videoParticipants.videoId} = ${videos.id}
        and ${videoParticipants.personId} = ${personId}::uuid
        and ${videoParticipants.profileStatus} in ('included', 'hidden'))`,
    sql`exists (select 1 from ${guardianships}
      join ${people} on ${people.id} = ${guardianships.guardianId}
      where ${guardianships.minorId} = ${personId}::uuid
        and ${guardianships.guardianId} = ${videos.ownerPersonId}
        and ${guardianships.verified}
        and ${guardianships.reviewStatus} = 'verified'
        and ${people.status} = 'active' and not ${people.isMinor})`,
  )})`;

const videoIds = (films: readonly RecruitingFilm[]) =>
  films.flatMap((film) => ("videoId" in film ? [film.videoId] : []));

/** Newest first. A junior doesn't see what else a guardian recorded. */
export async function videosFor(
  actor: ApiActor,
  personId: string,
): Promise<RecruitingVideo[]> {
  const found = await loadVideoSummaries({
    where: and(
      theirs(personId),
      actor.personId === personId
        ? sql`(${videos.ownerPersonId} = ${personId}::uuid or exists (
            select 1 from ${videoParticipants}
              where ${videoParticipants.videoId} = ${videos.id}
                and ${videoParticipants.personId} = ${personId}::uuid))`
        : undefined,
      inArray(videos.status, ["ready", "processing", "ended"]),
    ),
    limit: 60,
  });
  return found.map((video) => {
    const context = video.match?.label ?? video.event?.title;
    return {
      id: video.id,
      title: video.title,
      status: video.status === "ready" ? "ready" : "processing",
      category: video.category,
      ...(video.durationSeconds
        ? { durationSeconds: video.durationSeconds }
        : {}),
      ...(video.posterUrl ? { posterUrl: video.posterUrl } : {}),
      recordedAt: video.startedAt ?? video.createdAt,
      recordedBy: video.owner.displayName,
      ...(context ? { context } : {}),
    };
  });
}

async function shownFilms(personId: string, films: readonly RecruitingFilm[]) {
  const ids = videoIds(films);
  if (ids.length === 0) return new Map<string, never>();
  const found = await loadVideoSummaries({
    where: and(inArray(videos.id, ids), theirs(personId)),
    limit: ids.length,
  });
  return new Map(found.map((video) => [video.id, video]));
}

/** Refuses a video that isn't the player's, by name. */
export async function requireOwnFilms(
  personId: string,
  films: readonly RecruitingFilm[],
): Promise<void> {
  const known = await shownFilms(personId, films);
  const gone = films.find(
    (film) => "videoId" in film && !known.has(film.videoId),
  );
  if (gone) {
    badRequest(
      `“${gone.title}” isn't in this player's film any more. Take it off the page, then save.`,
    );
  }
}

/** The page's films as a college sees them: only what would play. */
export async function filmsOf(
  personId: string,
  films: readonly RecruitingFilm[],
): Promise<RecruitingPlayerDetail["films"]> {
  const known = await shownFilms(personId, films);
  return films.flatMap((film): RecruitingPlayerDetail["films"][number][] => {
    if (!("videoId" in film)) return [film];
    const video = known.get(film.videoId);
    return video?.status === "ready"
      ? [
          {
            title: film.title,
            videoId: film.videoId,
            ...(video.posterUrl ? { posterUrl: video.posterUrl } : {}),
            ...(video.durationSeconds
              ? { durationSeconds: video.durationSeconds }
              : {}),
          },
        ]
      : [];
  });
}

export async function playableFilm(
  personId: string,
  videoId: string,
): Promise<Omit<RecruitingFilmPlayback, "title">> {
  const [video] = await getDatabase()
    .select()
    .from(videos)
    .where(and(eq(videos.id, videoId), theirs(personId)));
  if (!video || video.status !== "ready") {
    notFound("This film isn't on the player's page any more.");
  }
  // A camera the club took off the match plays for its owner only.
  const relation = (
    await videoLinkRelations([
      {
        key: video.id,
        videoId: video.id,
        ownerPersonId: video.ownerPersonId,
        matchId: video.matchId,
        eventId: video.eventId,
      },
    ])
  ).get(video.id);
  if (relation === "removed") {
    notFound("The club removed this recording from the match.");
  }
  try {
    const { sourceUrl, embedUrl, posterUrl } = await playbackSource(video);
    return {
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(embedUrl ? { embedUrl } : {}),
      ...(posterUrl ? { posterUrl } : {}),
    };
  } catch (error) {
    if (error instanceof VideoServiceError) conflict(error.message);
    throw error;
  }
}
