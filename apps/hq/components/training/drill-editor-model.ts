import type {
  TrainingDrillsDetail,
  TrainingDrillsProposal,
  trainingDrillsSaveVersionInputSchema,
} from "@duna/api";
import type { z } from "zod";
import {
  intensityOf,
  newScene,
  type SceneDoc,
  setMeta,
  tagsOf,
  validate,
} from "./scene-draft";

/**
 * The drill editor's whole state (H-DRILL): the scene document and the
 * drill's words. Pure. Both are in the undo history; the words the scene
 * also carries (name, objective, minutes, intensity, level, focus,
 * players, tags, success criteria) are written into it on every change, so
 * what plays is what is saved.
 */
export interface DrillInfo {
  readonly title: string;
  readonly focus: string;
  readonly level: string;
  readonly minutes: number | null;
  readonly minPlayers: number | null;
  readonly maxPlayers: number | null;
  readonly recommended: number | null;
  readonly intensity: number | null;
  readonly summary: string;
  readonly purpose: string;
  readonly audience: string;
  /** One per line. */
  readonly cues: string;
  readonly successCriteria: string;
  readonly rotation: string;
  readonly description: string;
  /** Comma-separated. */
  readonly equipment: string;
  /** Comma-separated; kept in the scene (`meta.tags`). */
  readonly tags: string;
  readonly scope: "personal" | "club";
  readonly changeNote: string;
  /** Adapted from somewhere else: where, and the right to adapt it. */
  readonly sourceOn: boolean;
  readonly sourceName: string;
  readonly sourceUrl: string;
  readonly sourceLicense: string;
  readonly sourceAttribution: string;
  readonly sourceRights: boolean;
}

export interface EditorState {
  readonly doc: SceneDoc;
  readonly info: DrillInfo;
}

export const emptyInfo: DrillInfo = {
  title: "",
  focus: "",
  level: "Intermediate",
  minutes: 15,
  minPlayers: 2,
  maxPlayers: 6,
  recommended: 4,
  intensity: 5,
  summary: "",
  purpose: "",
  audience: "",
  cues: "",
  successCriteria: "",
  rotation: "",
  description: "",
  equipment: "Balls",
  tags: "",
  scope: "personal",
  changeNote: "",
  sourceOn: false,
  sourceName: "",
  sourceUrl: "",
  sourceLicense: "",
  sourceAttribution: "",
  sourceRights: false,
};

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const list = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

/** Writes the words the scene carries into it. */
export function withInfo(doc: SceneDoc, info: DrillInfo): SceneDoc {
  const players =
    info.minPlayers && info.maxPlayers && info.recommended
      ? {
          min: info.minPlayers,
          max: info.maxPlayers,
          recommended: info.recommended,
        }
      : undefined;
  return setMeta(doc, {
    title: info.title.trim(),
    objective: info.purpose.trim() || info.summary.trim(),
    successCriteria: lines(info.successCriteria),
    ...(info.minutes ? { durationMinutes: info.minutes } : {}),
    ...(info.intensity ? { intensity: info.intensity } : {}),
    ...(info.level.trim() ? { level: info.level.trim() } : {}),
    ...(info.focus.trim() ? { focus: info.focus.trim() } : {}),
    ...(players ? { players } : {}),
    tags: list(info.tags),
  });
}

/** A new drill: Duna's first drawing to change. */
export function newEditorState(): EditorState {
  return { doc: withInfo(newScene(), emptyInfo), info: emptyInfo };
}

type Drill = Pick<
  TrainingDrillsDetail,
  | "title"
  | "focus"
  | "level"
  | "durationMinutes"
  | "players"
  | "summary"
  | "purpose"
  | "targetAudience"
  | "coachingCues"
  | "successCriteria"
  | "rotationRule"
  | "descriptionMarkdown"
  | "equipment"
  | "scope"
  | "scene"
  | "source"
>;

/** An existing drill (to edit) or a copy of one (`copy`). */
export function stateFromDrill(
  drill: Drill,
  { copy = false }: { readonly copy?: boolean } = {},
): EditorState {
  const doc = drill.scene?.document ?? newScene();
  const info: DrillInfo = {
    title: copy ? `Copy of ${drill.title}`.slice(0, 160) : drill.title,
    focus: drill.focus,
    level: drill.level,
    minutes: drill.durationMinutes,
    minPlayers: drill.players.min,
    maxPlayers: drill.players.max,
    recommended: drill.players.recommended,
    intensity: intensityOf(doc) ?? emptyInfo.intensity,
    summary: drill.summary,
    purpose: drill.purpose,
    audience: drill.targetAudience,
    cues: drill.coachingCues.join("\n"),
    successCriteria: drill.successCriteria ?? "",
    rotation: drill.rotationRule ?? "",
    description: drill.descriptionMarkdown,
    equipment: drill.equipment.join(", "),
    tags: tagsOf(doc).join(", "),
    scope: copy ? "personal" : drill.scope === "club" ? "club" : "personal",
    changeNote: "",
    sourceOn: Boolean(drill.source),
    sourceName: drill.source?.name ?? "",
    sourceUrl: drill.source?.url ?? "",
    sourceLicense: drill.source?.license ?? "",
    sourceAttribution: drill.source?.attribution ?? "",
    // A copy keeps the origin; the copier confirms the right again.
    sourceRights: Boolean(drill.source) && !copy,
  };
  // An existing drill's drawing is kept exactly until the coach changes it;
  // a copy takes its new name at once.
  return { doc: copy ? withInfo(doc, info) : doc, info };
}

/**
 * Accepting Duna's proposal: its drawing and words become the editor's
 * state, in the history (undo puts the editor back). Nothing is saved: the
 * coach still saves the drill.
 */
export function acceptProposal(
  current: EditorState,
  proposal: TrainingDrillsProposal,
): EditorState {
  const { details } = proposal;
  const info: DrillInfo = {
    ...current.info,
    title: details.title,
    focus: details.focus,
    level: details.level,
    minutes: details.durationMinutes,
    minPlayers: details.players.min,
    maxPlayers: details.players.max,
    recommended: details.players.recommended,
    intensity: details.intensity,
    summary: details.summary,
    purpose: details.purpose,
    cues: details.coachingCues.join("\n"),
    equipment: details.equipment.join(", "),
  };
  return { doc: withInfo(proposal.scene, info), info };
}

export function sourceUrlValid(url: string): boolean {
  return /^https?:\/\/\S+$/i.test(url.trim()) && url.trim().length <= 500;
}

/** What stops a save, in words a coach can act on (drawing problems aside). */
export function infoProblems(info: DrillInfo): string[] {
  const source = info.sourceOn
    ? [
        info.sourceName.trim().length < 2
          ? "Name the source the drill is adapted from."
          : undefined,
        !sourceUrlValid(info.sourceUrl)
          ? "Give the source's complete http or https address."
          : undefined,
        info.sourceLicense.trim().length < 2
          ? "Say what lets the club adapt it (a licence or permission)."
          : undefined,
        !info.sourceRights
          ? "Confirm the club may adapt and store the source."
          : undefined,
      ]
    : [];
  const players =
    info.minPlayers !== null &&
    info.maxPlayers !== null &&
    info.minPlayers > info.maxPlayers
      ? "The fewest players is more than the most."
      : info.recommended !== null &&
          info.minPlayers !== null &&
          info.maxPlayers !== null &&
          (info.recommended < info.minPlayers ||
            info.recommended > info.maxPlayers)
        ? "“Best with” must be between the fewest and the most players."
        : undefined;
  return [
    !info.title.trim() ? "Name the drill." : undefined,
    !info.focus.trim() ? "Give it a focus." : undefined,
    !info.purpose.trim() && !info.summary.trim()
      ? "Say what the drill trains (its purpose)."
      : undefined,
    players,
    ...source,
  ].filter((row): row is string => Boolean(row));
}

export type SaveInput = z.input<typeof trainingDrillsSaveVersionInputSchema>;

/** The `saveVersion` input from the editor's state. */
export function saveInputFrom(
  state: EditorState,
  {
    drillId,
    idempotencyKey,
  }: { readonly drillId?: string; readonly idempotencyKey: string },
): SaveInput {
  const { info } = state;
  const min = Math.max(1, info.minPlayers ?? 1);
  const max = Math.max(min, info.maxPlayers ?? min);
  const recommended = Math.min(max, Math.max(min, info.recommended ?? min));
  return {
    ...(drillId ? { drillId } : {}),
    title: info.title.trim().slice(0, 160),
    scope: info.scope,
    focus: info.focus.trim().slice(0, 80),
    summary: info.summary.trim().slice(0, 500),
    purpose: info.purpose.trim().slice(0, 2000),
    targetAudience: info.audience.trim().slice(0, 500),
    descriptionMarkdown: info.description.slice(0, 20_000),
    players: { min, max, recommended },
    durationMinutes: Math.min(480, Math.max(1, info.minutes ?? 15)),
    level: info.level.trim().slice(0, 80) || "All levels",
    equipment: list(info.equipment)
      .map((item) => item.slice(0, 80))
      .slice(0, 20),
    coachingCues: lines(info.cues)
      .map((cue) => cue.slice(0, 300))
      .slice(0, 20),
    ...(info.rotation.trim()
      ? { rotationRule: info.rotation.trim().slice(0, 500) }
      : {}),
    ...(lines(info.successCriteria).length > 0
      ? {
          successCriteria: lines(info.successCriteria).join("; ").slice(0, 500),
        }
      : {}),
    scene: { ...withInfo(state.doc, info) },
    ...(info.sourceOn && info.sourceRights
      ? {
          source: {
            name: info.sourceName.trim().slice(0, 160),
            url: info.sourceUrl.trim(),
            license: info.sourceLicense.trim().slice(0, 240),
            ...(info.sourceAttribution.trim()
              ? { attribution: info.sourceAttribution.trim().slice(0, 240) }
              : {}),
            rightsConfirmed: true as const,
          },
        }
      : {}),
    ...(info.changeNote.trim()
      ? { changeNote: info.changeNote.trim().slice(0, 500) }
      : {}),
    idempotencyKey,
  };
}

/** Everything that stops a save: the words, then the drawing's errors. */
export function saveProblems(state: EditorState): string[] {
  const validation = validate(withInfo(state.doc, state.info));
  const drawing = validation.issues
    .filter((issue) => issue.level === "error")
    .map((issue) =>
      issue.repair ? `${issue.message} ${issue.repair}` : issue.message,
    );
  return [
    ...infoProblems(state.info),
    ...drawing.filter(
      // The words above already say these.
      (message) => !/^Drill has no (title|objective)\./.test(message),
    ),
  ];
}
