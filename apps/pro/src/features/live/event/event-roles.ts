/**
 * Which event controls a person is offered. Pure. The viewer is described
 * only by what the server answered (the desk's `can` and `scope`, the
 * event's phase, whether the prizes answer carried `awards`) plus the role
 * slug from sign-in. The server stays the control: a write this offers and
 * the server refuses shows the refusal, and nothing here grants anything.
 * docs/product/duna-live.md "Roles", docs/product/money-visibility.md.
 */
import type { LiveDesk } from "../types";

export interface EventViewer {
  /** From `operator.live.eventDesk`. */
  readonly can: LiveDesk["can"];
  readonly scope: LiveDesk["scope"];
  readonly phase: "upcoming" | "live" | "finished" | "confirmed" | undefined;
  /** `operator.live.prizes` returned `awards` (the server sends it to payments:read only). */
  readonly awardsReturned: boolean;
  /** The organisation role slug from sign-in, when known. */
  readonly role?: string;
}

export interface EventActions {
  readonly correctResult: boolean;
  readonly corrections: boolean;
  readonly finishEvent: boolean;
  readonly confirmResults: boolean;
  readonly reopenResults: boolean;
  /** LIVE-FINISH: show courts and times to players before going live. */
  readonly publishSchedule: boolean;
  /** LIVE-FINISH: whether signed-out visitors see court numbers. */
  readonly spectatorCourts: boolean;
  /** Take a published event with no entries back to a draft. */
  readonly unpublishEvent: boolean;
  readonly addNonMember: boolean;
  readonly prizeAwards: boolean;
  readonly markPaid: boolean;
  readonly any: boolean;
}

export type RoleSlug =
  | "owner"
  | "director"
  | "manager"
  | "coach"
  | "front_desk"
  | "scorekeeper"
  | "accountant";

/** "Front-Desk", "front desk" and "scorer" all name one role. */
export function roleSlug(role: string | undefined): RoleSlug | undefined {
  const slug = role
    ?.trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  switch (slug) {
    case "owner":
    case "director":
    case "manager":
    case "coach":
    case "front_desk":
    case "scorekeeper":
    case "accountant":
      return slug;
    case "scorer":
      return "scorekeeper";
    case "frontdesk":
      return "front_desk";
    default:
      return undefined;
  }
}

const NONE: EventActions = {
  correctResult: false,
  corrections: false,
  finishEvent: false,
  confirmResults: false,
  reopenResults: false,
  publishSchedule: false,
  spectatorCourts: false,
  unpublishEvent: false,
  addNonMember: false,
  prizeAwards: false,
  markPaid: false,
  any: false,
};

export function eventActions(viewer: EventViewer): EventActions {
  const role = roleSlug(viewer.role);
  // A coach and a scorekeeper run no event controls and see no club money,
  // whatever else an answer carried.
  if (role === "coach" || role === "scorekeeper") return NONE;
  const results = viewer.can.recordResults;
  const prizeAwards = viewer.awardsReturned;
  const actions = {
    correctResult: results,
    corrections: results,
    finishEvent: results && viewer.phase === "live",
    confirmResults: results && viewer.phase === "finished",
    reopenResults:
      role === "owner" &&
      (viewer.phase === "confirmed" || viewer.phase === "finished"),
    // The three below are `sessions:write`, which is what `assignCourts`
    // says of this person. The schedule is published (and an event with no
    // entries unpublished) only before it goes live; courts matter to
    // spectators until the event is over.
    publishSchedule: viewer.can.assignCourts && viewer.phase === "upcoming",
    spectatorCourts:
      viewer.can.assignCourts &&
      (viewer.phase === "upcoming" || viewer.phase === "live"),
    unpublishEvent: viewer.can.assignCourts && viewer.phase === "upcoming",
    addNonMember: viewer.can.assignCourts,
    prizeAwards,
    markPaid:
      prizeAwards && (role ? role === "owner" || role === "director" : results),
  };
  return { ...actions, any: Object.values(actions).some(Boolean) };
}

/**
 * What the server answers for each role (`deskViewer` in
 * packages/api/src/services/live/reads.ts over packages/api/src/
 * role-scopes.ts): `assignCourts`, `callTeams` and `delay` are
 * `sessions:write`; `recordResults` is `sessions:write` and `matches:score`;
 * `score` is `matches:score`; `awards` reach `payments:read`. Used by the
 * role tests and by preview builds.
 */
const ROLE_SCOPES: Readonly<
  Record<
    RoleSlug,
    {
      readonly write: boolean;
      readonly score: boolean;
      readonly money: boolean;
      readonly all: boolean;
    }
  >
> = {
  owner: { write: true, score: true, money: true, all: true },
  director: { write: true, score: true, money: true, all: true },
  manager: { write: true, score: true, money: true, all: true },
  coach: { write: false, score: true, money: false, all: true },
  front_desk: { write: true, score: false, money: false, all: true },
  scorekeeper: { write: false, score: true, money: false, all: false },
  accountant: { write: false, score: false, money: true, all: true },
};

export function viewerForRole(
  role: RoleSlug,
  phase: EventViewer["phase"],
): EventViewer {
  const scopes = ROLE_SCOPES[role];
  return {
    can: {
      assignCourts: scopes.write,
      recordResults: scopes.write && scopes.score,
      callTeams: scopes.write,
      delay: scopes.write,
      score: scopes.score,
    },
    scope: scopes.all ? "all" : "assigned",
    phase,
    awardsReturned: scopes.money,
    role,
  };
}
