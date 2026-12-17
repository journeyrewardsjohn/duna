/**
 * Who is in film that is not linked to a Duna match: a parent filming their
 * child's match, or someone filming for scouting (owner decision
 * 2026-12-17). The uploader names each side (a pair, a team, a club on Duna
 * or not), tags Duna players and adds guests by name. They do not have to be
 * in the match themselves.
 *
 * Tagging is not consent. The film starts private; it can be shown publicly
 * only by a tagged player, a tagged junior's verified guardian, a Premium
 * adult, or once an adult tagged player says yes (see ./video-link-gate.ts). Guests have no
 * Duna account, so they are names only: nothing is created for them and they
 * are never contacted.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  messages,
  organizations,
  people,
  videoGuestTags,
  videoParticipants,
  videoSides,
} from "@duna/db";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

export const MAX_TAGS_PER_SIDE = 6;

export const filmTagsInputSchema = z
  .object({
    sides: z
      .array(
        z.object({
          side: z.enum(["A", "B"]),
          /** "Sunset Juniors", "Smith / Jones" — optional. */
          label: z.string().trim().min(1).max(80).optional(),
          /** A club on Duna; a club that is not on Duna is just the label. */
          organizationId: z.string().uuid().optional(),
          personIds: z
            .array(z.string().uuid())
            .max(MAX_TAGS_PER_SIDE)
            .default([]),
          guests: z
            .array(z.string().trim().min(1).max(120))
            .max(MAX_TAGS_PER_SIDE)
            .default([]),
        }),
      )
      .min(1)
      .max(2),
  })
  .refine(
    (tags) =>
      new Set(tags.sides.map((side) => side.side)).size === tags.sides.length,
    { message: "Each side can be named once.", path: ["sides"] },
  )
  .refine(
    (tags) =>
      tags.sides.every(
        (side) =>
          side.personIds.length + side.guests.length <= MAX_TAGS_PER_SIDE,
      ),
    {
      message: `Tag up to ${MAX_TAGS_PER_SIDE} players a side.`,
      path: ["sides"],
    },
  )
  .refine(
    (tags) => {
      const ids = tags.sides.flatMap((side) => side.personIds);
      return new Set(ids).size === ids.length;
    },
    { message: "A player can be tagged once.", path: ["sides"] },
  );

export type FilmTagsInput = z.infer<typeof filmTagsInputSchema>;

export class FilmTagError extends Error {
  constructor(
    readonly code: "TAGGED_PLAYER_NOT_FOUND" | "TAGGED_CLUB_NOT_FOUND",
    message: string,
  ) {
    super(message);
  }
}

/** Whether the tags name anyone at all (a side label alone does not). */
export function filmTagsNamePlayers(tags: FilmTagsInput | undefined): boolean {
  return Boolean(
    tags?.sides.some(
      (side) => side.personIds.length > 0 || side.guests.length > 0,
    ),
  );
}

/** Checks every tagged person and club exists before anything is written. */
export async function validateFilmTags(tags: FilmTagsInput): Promise<void> {
  const database = getDatabase();
  const personIds = tags.sides.flatMap((side) => side.personIds);
  if (personIds.length > 0) {
    const found = await database
      .select({ id: people.id })
      .from(people)
      .where(and(inArray(people.id, personIds), eq(people.status, "active")));
    if (found.length !== new Set(personIds).size) {
      throw new FilmTagError(
        "TAGGED_PLAYER_NOT_FOUND",
        "One of the tagged players could not be found. Choose them again.",
      );
    }
  }
  const organizationIds = tags.sides.flatMap((side) =>
    side.organizationId ? [side.organizationId] : [],
  );
  if (organizationIds.length > 0) {
    const found = await database
      .select({ id: organizations.id })
      .from(organizations)
      .where(inArray(organizations.id, organizationIds));
    if (found.length !== new Set(organizationIds).size) {
      throw new FilmTagError(
        "TAGGED_CLUB_NOT_FOUND",
        "That club could not be found. Type its name instead.",
      );
    }
  }
}

/**
 * Writes the sides, the tagged players and the guests, and asks each tagged
 * adult with a Duna account whether the film may appear on their profile.
 * Juniors are not messaged by someone who may be a stranger; the film stays
 * private for them until a guardian or an adult tagged player decides.
 */
export async function writeFilmTags(input: {
  readonly videoId: string;
  readonly ownerPersonId: string;
  readonly ownerDisplayName: string;
  readonly title: string;
  readonly tags: FilmTagsInput;
  readonly now: Date;
}): Promise<void> {
  const tagged = input.tags.sides.flatMap((side) =>
    side.personIds.map((personId) => ({ personId, side: side.side })),
  );
  const notify =
    tagged.length > 0
      ? await getDatabase()
          .select({ id: people.id })
          .from(people)
          .where(
            and(
              inArray(
                people.id,
                tagged
                  .map((row) => row.personId)
                  .filter((id) => id !== input.ownerPersonId),
              ),
              eq(people.ageBand, "adult"),
              eq(people.profileClaimStatus, "claimed"),
            ),
          )
      : [];
  await getTransactionalDatabase().transaction(async (transaction) => {
    await transaction.insert(videoSides).values(
      input.tags.sides.map((side) => ({
        videoId: input.videoId,
        side: side.side,
        label: side.label,
        organizationId: side.organizationId,
        createdAt: input.now,
        updatedAt: input.now,
      })),
    );
    const guests = input.tags.sides.flatMap((side) =>
      side.guests.map((displayName) => ({
        videoId: input.videoId,
        side: side.side,
        displayName,
        createdAt: input.now,
      })),
    );
    if (guests.length > 0) {
      await transaction.insert(videoGuestTags).values(guests);
    }
    if (tagged.length > 0) {
      await transaction
        .insert(videoParticipants)
        .values(
          tagged.map((row) => ({
            videoId: input.videoId,
            personId: row.personId,
            side: row.side,
            // The uploader tagging themselves is their own yes.
            profileStatus:
              row.personId === input.ownerPersonId ? "included" : "pending",
            decidedAt:
              row.personId === input.ownerPersonId ? input.now : undefined,
            notifiedAt: notify.some(({ id }) => id === row.personId)
              ? input.now
              : undefined,
            createdAt: input.now,
            updatedAt: input.now,
          })),
        )
        .onConflictDoNothing();
    }
    if (notify.length > 0) {
      await transaction.insert(messages).values(
        notify.flatMap(({ id }) =>
          (["in-app", "push"] as const).map((channel) => ({
            senderPersonId: input.ownerPersonId,
            recipientPersonId: id,
            channel,
            kind: "video-profile-invitation",
            subject: `${input.ownerDisplayName} tagged you in a video`,
            body: `Review “${input.title}” in Duna Videos. It stays private unless you say it may appear on your profile.`,
            status: "queued",
            scheduledAt: input.now,
            createdAt: input.now,
            updatedAt: input.now,
          })),
        ),
      );
    }
  });
}

/** The sides and guests of tagged film, for the video's own summary. */
export async function loadFilmTags(videoIds: readonly string[]): Promise<
  ReadonlyMap<
    string,
    readonly {
      readonly side: "A" | "B";
      readonly label?: string;
      readonly organizationId?: string;
      readonly guests: readonly string[];
    }[]
  >
> {
  const result = new Map<
    string,
    {
      side: "A" | "B";
      label?: string;
      organizationId?: string;
      guests: string[];
    }[]
  >();
  if (videoIds.length === 0) return result;
  const database = getDatabase();
  const [sides, guests] = await Promise.all([
    database
      .select()
      .from(videoSides)
      .where(inArray(videoSides.videoId, [...videoIds])),
    database
      .select()
      .from(videoGuestTags)
      .where(inArray(videoGuestTags.videoId, [...videoIds])),
  ]);
  for (const row of sides) {
    const list = result.get(row.videoId) ?? [];
    list.push({
      side: row.side as "A" | "B",
      label: row.label ?? undefined,
      organizationId: row.organizationId ?? undefined,
      guests: guests
        .filter(
          (guest) => guest.videoId === row.videoId && guest.side === row.side,
        )
        .map((guest) => guest.displayName),
    });
    result.set(row.videoId, list);
  }
  return result;
}
