/**
 * Level-ups: the moment a Duna Rating first crosses a whole level (3 to 7)
 * on its way up. Each level is recorded once per person (the primary key of
 * `rating_level_ups`), so a rating that dips and climbs back never
 * celebrates twice, and a drop never counts. Crossing 6 makes the player a
 * Pro. The celebration itself is a moment (services/moments); this sends the
 * push at the time the rating moved.
 */
import { DUNA_RATING_PRO_THRESHOLD } from "@duna/core/volleyball/duna-rating";
import { getDatabase, ratingLevelUps } from "@duna/db";
import { wholeLevelsCrossedUpward } from "@duna/rating";
import { report } from "@duna/observability";
import { and, eq, inArray } from "drizzle-orm";
import { ratingWords, sendDunaRatingNotices } from "./notices";

export interface RatingMove {
  readonly personId: string;
  readonly before: number;
  readonly after: number;
  readonly matchId?: string;
}

export function levelUpCopy(level: number, rating: number) {
  if (level === DUNA_RATING_PRO_THRESHOLD) {
    return {
      title: "You're a Pro",
      body: `Your Duna Rating crossed ${level}.0 and is now ${ratingWords(rating)}. That's professional level.`,
    };
  }
  return {
    title: `Level ${level} reached`,
    body: `Your Duna Rating crossed ${level}.0 and is now ${ratingWords(rating)}.`,
  };
}

/**
 * Records the whole levels these moves crossed upward and pushes each new
 * one. Never throws: a notice failure must not undo the rating that moved.
 */
export async function celebrateLevelUps(input: {
  readonly moves: readonly RatingMove[];
  readonly source: "match" | "correction";
  readonly now: Date;
}): Promise<number> {
  try {
    const crossings = input.moves.flatMap((move) =>
      wholeLevelsCrossedUpward(move.before, move.after).map((level) => ({
        move,
        level,
      })),
    );
    if (crossings.length === 0) return 0;
    const database = getDatabase();
    const inserted = await database
      .insert(ratingLevelUps)
      .values(
        crossings.map(({ move, level }) => ({
          personId: move.personId,
          discipline: "beach-2s" as const,
          level,
          matchId: move.matchId ?? null,
          source: input.source,
          reachedAt: input.now,
        })),
      )
      .onConflictDoNothing()
      .returning({
        personId: ratingLevelUps.personId,
        level: ratingLevelUps.level,
      });
    if (inserted.length === 0) return 0;
    // One push per person: the highest new level they reached.
    const highest = new Map<string, number>();
    for (const row of inserted) {
      highest.set(
        row.personId,
        Math.max(highest.get(row.personId) ?? 0, row.level),
      );
    }
    const moveOf = new Map(input.moves.map((move) => [move.personId, move]));
    await sendDunaRatingNotices({
      now: input.now,
      notices: [...highest].map(([personId, level]) => {
        const move = moveOf.get(personId)!;
        const copy = levelUpCopy(level, move.after);
        return {
          personId,
          kind: "duna-rating-level-up" as const,
          ...copy,
          deepLink: move.matchId
            ? `duna://matches/${move.matchId}`
            : "duna://find",
          collapseId: `duna-rating-level-${personId}-${level}`,
        };
      }),
    });
    await database
      .update(ratingLevelUps)
      .set({ notifiedAt: input.now })
      .where(
        and(
          eq(ratingLevelUps.discipline, "beach-2s"),
          eq(ratingLevelUps.reachedAt, input.now),
          inArray(
            ratingLevelUps.personId,
            inserted.map((row) => row.personId),
          ),
          inArray(
            ratingLevelUps.level,
            inserted.map((row) => row.level),
          ),
        ),
      );
    return inserted.length;
  } catch (error) {
    report(error, { event: "duna-rating.level-up.failed" });
    return 0;
  }
}
