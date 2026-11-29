/**
 * The doors on the Improve and Connect roots (M-P7): every route Improve lists, except the
 * Sand Rating (the band's hero), with its drawn mark and one line. Pure, so
 * `hub-doors.test.ts` proves no listed destination goes missing.
 */
import type { DoorKind } from "./DoorArt";

export interface ImproveDoorSpec {
  readonly art: DoorKind | "avatar";
  readonly line: string;
}

export const IMPROVE_DOORS = {
  video: { art: "film", line: "Record, review and share your games" },
  health: { art: "health", line: "Private readiness, sleep and recovery" },
  training: { art: "training", line: "Programs and practice from your coach" },
  you: { art: "avatar", line: "Your details, clubs and settings" },
} as const satisfies Record<string, ImproveDoorSpec>;

/** The routes Connect's band opens, in order. */
export const CONNECT_DOORS = ["messages", "ai", "wallet", "account"] as const;
