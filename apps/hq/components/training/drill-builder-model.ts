/**
 * The drill builder's pure parts (H-DRILL): what the coach can tap to get
 * started, the `saveVersion` input for a built or copied drill, and the
 * drill as Duna reads it when the coach asks for a change.
 */
import type {
  TrainingDrillsBuiltDrill,
  TrainingDrillsDetail,
  trainingDrillsSaveVersionInputSchema,
} from "@duna/api";
import type { z } from "zod";

export type SaveInput = z.input<typeof trainingDrillsSaveVersionInputSchema>;
export type DrillScope = "personal" | "club";

/** Starters a coach can tap: each a description the builder can read. */
export const DRILL_STARTERS: readonly { label: string; text: string }[] = [
  {
    label: "Pepper along the net",
    text: "Pepper along the net so the net is a barrier on one side of the two players. Bump to the other player, they set you, 80% speed attack to their platform. Repeat for 60 seconds.",
  },
  {
    label: "Serve receive, 4 players",
    text: "Beach serve receive for 4 players: one serves, two pass in doubles formation, pass to a target, set and attack cross-court. Passers rotate after 5 serves. 15 minutes, intermediate.",
  },
  {
    label: "Queen of the court",
    text: "Queen of the court for 8 players in pairs on one beach court. The challengers serve, the winning pair takes the queen side and scores only from there. First pair to 7.",
  },
  {
    label: "Indoor wash drill",
    text: "Indoor 6 v 6 wash drill: a served ball then a coach's free ball to the same side. A team must win both rallies to score a big point. Rotate on every big point, first to 5.",
  },
];

/** What a change is worth asking for, as one tap. */
export const DRILL_CHANGES: readonly string[] = [
  "Make it work for 3 players",
  "Make it work for 12 players",
  "Add a score to chase",
  "Make it harder",
  "Make it easier",
  "Cut the waiting time",
];

export function playersWords(players: {
  min: number;
  max: number;
  recommended: number;
}): string {
  return players.min === players.max
    ? `${players.min}`
    : `${players.min}–${players.max}, best with ${players.recommended}`;
}

/** The `saveVersion` input for a drill Duna built. */
export function saveInputFromBuilt(
  drill: TrainingDrillsBuiltDrill,
  options: {
    readonly scope: DrillScope;
    readonly drillId?: string;
    readonly changeNote?: string;
    readonly idempotencyKey: string;
  },
): SaveInput {
  const { details } = drill;
  return {
    ...(options.drillId ? { drillId: options.drillId } : {}),
    title: details.title.slice(0, 160),
    scope: options.scope,
    focus: details.focus,
    summary: details.summary,
    purpose: details.purpose,
    targetAudience: `${details.level}, ${details.court}`,
    descriptionMarkdown: drill.descriptionMarkdown,
    players: details.players,
    durationMinutes: details.durationMinutes,
    level: details.level,
    equipment: details.equipment,
    coachingCues: details.coachingCues,
    ...(details.rotationRule ? { rotationRule: details.rotationRule } : {}),
    ...(details.successCriteria.length > 0
      ? { successCriteria: details.successCriteria.join("; ").slice(0, 500) }
      : {}),
    scene: drill.scene,
    ...(options.changeNote
      ? { changeNote: options.changeNote.slice(0, 500) }
      : {}),
    idempotencyKey: options.idempotencyKey,
  };
}

/** The `saveVersion` input for a private copy of another drill. */
export function saveInputFromCopy(
  drill: TrainingDrillsDetail,
  idempotencyKey: string,
): SaveInput {
  return {
    title: `${drill.title} (copy)`.slice(0, 160),
    scope: "personal",
    focus: drill.focus,
    summary: drill.summary,
    purpose: drill.purpose,
    targetAudience: drill.targetAudience,
    descriptionMarkdown: drill.descriptionMarkdown,
    players: drill.players,
    durationMinutes: drill.durationMinutes,
    level: drill.level,
    equipment: drill.equipment,
    coachingCues: drill.coachingCues,
    ...(drill.rotationRule ? { rotationRule: drill.rotationRule } : {}),
    ...(drill.successCriteria
      ? { successCriteria: drill.successCriteria }
      : {}),
    ...(drill.scene ? { scene: drill.scene.document } : {}),
    idempotencyKey,
  };
}

/** A saved drill as data for Duna to change (`revise.current`). */
export function currentFromDetail(
  drill: TrainingDrillsDetail,
): Record<string, unknown> {
  return {
    title: drill.title,
    focus: drill.focus,
    summary: drill.summary,
    purpose: drill.purpose,
    level: drill.level,
    players: drill.players,
    durationMinutes: drill.durationMinutes,
    equipment: drill.equipment,
    coachingCues: drill.coachingCues,
    rotationRule: drill.rotationRule ?? "",
    successCriteria: drill.successCriteria ?? "",
    writtenOut: drill.descriptionMarkdown.slice(0, 8000),
    ...(drill.scene ? { scene: drill.scene.document } : {}),
  };
}
