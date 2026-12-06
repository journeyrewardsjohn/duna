import { describe, expect, it } from "vitest";
import {
  eventActions,
  roleSlug,
  viewerForRole,
  type EventActions,
  type EventViewer,
} from "./event-roles";

/**
 * Each viewer exactly as the server answers it (`deskViewer` in
 * packages/api/src/services/live/reads.ts over role-scopes.ts): `can` from
 * sessions:write and matches:score, `awards` for payments:read.
 */
const can = (write: boolean, score: boolean): EventViewer["can"] => ({
  assignCourts: write,
  recordResults: write && score,
  callTeams: write,
  delay: write,
  score,
});
const SERVER: Record<string, Omit<EventViewer, "phase">> = {
  owner: {
    can: can(true, true),
    scope: "all",
    awardsReturned: true,
    role: "owner",
  },
  director: {
    can: can(true, true),
    scope: "all",
    awardsReturned: true,
    role: "director",
  },
  manager: {
    can: can(true, true),
    scope: "all",
    awardsReturned: true,
    role: "manager",
  },
  coach: {
    can: can(false, true),
    scope: "all",
    awardsReturned: false,
    role: "coach",
  },
  front_desk: {
    can: can(true, false),
    scope: "all",
    awardsReturned: false,
    role: "front_desk",
  },
  scorekeeper: {
    can: can(false, true),
    scope: "assigned",
    awardsReturned: false,
    role: "scorekeeper",
  },
  accountant: {
    can: can(false, false),
    scope: "all",
    awardsReturned: true,
    role: "accountant",
  },
};
const none: EventActions = {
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
/** What `sessions:write` adds before the event is live, and while it is. */
const upcoming = {
  publishSchedule: true,
  spectatorCourts: true,
  unpublishEvent: true,
};
const live = { spectatorCourts: true };
const unnamed = (viewer: Omit<EventViewer, "phase">) => ({
  can: viewer.can,
  scope: viewer.scope,
  awardsReturned: viewer.awardsReturned,
});
const PHASES = [
  "upcoming",
  "live",
  "finished",
  "confirmed",
  undefined,
] as const;
const at = (role: string, phase: EventViewer["phase"]) =>
  eventActions({ ...SERVER[role]!, phase });

describe("event controls per role", () => {
  it("offers a coach and a scorer nothing, in every phase", () => {
    for (const phase of PHASES) {
      expect(at("coach", phase)).toEqual(none);
      expect(at("scorekeeper", phase)).toEqual(none);
    }
  });

  it("offers a coach and a scorer nothing whatever an answer carried", () => {
    for (const role of ["coach", "scorekeeper", "scorer", "Coach"])
      expect(
        eventActions({
          can: can(true, true),
          scope: "all",
          phase: "finished",
          awardsReturned: true,
          role,
        }),
      ).toEqual(none);
  });

  it("offers the front desk Add a non-member, and the schedule and courts controls in their phases", () => {
    const base = { ...none, addNonMember: true, any: true };
    expect(at("front_desk", "upcoming")).toEqual({ ...base, ...upcoming });
    expect(at("front_desk", "live")).toEqual({ ...base, ...live });
    for (const phase of ["finished", "confirmed", undefined] as const)
      expect(at("front_desk", phase)).toEqual(base);
    expect(
      eventActions({
        ...SERVER.front_desk!,
        role: "front-desk",
        phase: "live",
      }),
    ).toEqual({ ...base, ...live });
  });

  it("offers Publish schedule and Unpublish only before the event is live, to people who may assign courts", () => {
    for (const role of Object.keys(SERVER))
      for (const phase of PHASES) {
        const actions = at(role, phase);
        const writes =
          SERVER[role]!.can.assignCourts &&
          role !== "coach" &&
          role !== "scorekeeper";
        expect(actions.publishSchedule).toBe(writes && phase === "upcoming");
        expect(actions.unpublishEvent).toBe(writes && phase === "upcoming");
        expect(actions.spectatorCourts).toBe(
          writes && (phase === "upcoming" || phase === "live"),
        );
      }
  });

  it("a coach and a scorer get no Publish schedule, no courts switch and no Unpublish, even if an answer said they assign courts", () => {
    for (const role of ["coach", "scorekeeper", "scorer"])
      for (const phase of PHASES) {
        const actions = eventActions({
          can: can(true, true),
          scope: "all",
          phase,
          awardsReturned: true,
          role,
        });
        expect(actions.publishSchedule).toBe(false);
        expect(actions.spectatorCourts).toBe(false);
        expect(actions.unpublishEvent).toBe(false);
      }
    // As the server answers them, they may not assign courts either.
    expect(SERVER.coach!.can.assignCourts).toBe(false);
    expect(SERVER.scorekeeper!.can.assignCourts).toBe(false);
  });

  it("offers an accountant only the prize awards, read only", () => {
    for (const phase of PHASES)
      expect(at("accountant", phase)).toEqual({
        ...none,
        prizeAwards: true,
        any: true,
      });
  });

  it("offers a manager results, finish and confirm, and awards without Mark paid or Reopen", () => {
    const base = {
      ...none,
      correctResult: true,
      corrections: true,
      addNonMember: true,
      prizeAwards: true,
      any: true,
    };
    expect(at("manager", "live")).toEqual({
      ...base,
      ...live,
      finishEvent: true,
    });
    expect(at("manager", "finished")).toEqual({
      ...base,
      confirmResults: true,
    });
    expect(at("manager", "confirmed")).toEqual(base);
    expect(at("manager", "upcoming")).toEqual({ ...base, ...upcoming });
    expect(at("manager", undefined)).toEqual(base);
  });

  it("offers a director everything except Reopen", () => {
    const base = {
      ...none,
      correctResult: true,
      corrections: true,
      addNonMember: true,
      prizeAwards: true,
      markPaid: true,
      any: true,
    };
    expect(at("director", "live")).toEqual({
      ...base,
      ...live,
      finishEvent: true,
    });
    expect(at("director", "upcoming")).toEqual({ ...base, ...upcoming });
    expect(at("director", "finished")).toEqual({
      ...base,
      confirmResults: true,
    });
    expect(at("director", "confirmed")).toEqual(base);
  });

  it("offers the owner everything, each in its phase", () => {
    const base = {
      ...none,
      correctResult: true,
      corrections: true,
      addNonMember: true,
      prizeAwards: true,
      markPaid: true,
      any: true,
    };
    expect(at("owner", "live")).toEqual({
      ...base,
      ...live,
      finishEvent: true,
    });
    expect(at("owner", "finished")).toEqual({
      ...base,
      confirmResults: true,
      reopenResults: true,
    });
    expect(at("owner", "confirmed")).toEqual({ ...base, reopenResults: true });
    expect(at("owner", "upcoming")).toEqual({ ...base, ...upcoming });
  });

  it("never offers Finish outside a live event or Confirm outside a finished one", () => {
    for (const role of Object.keys(SERVER))
      for (const phase of PHASES) {
        const actions = at(role, phase);
        if (phase !== "live") expect(actions.finishEvent).toBe(false);
        if (phase !== "finished") expect(actions.confirmResults).toBe(false);
        if (role !== "owner") expect(actions.reopenResults).toBe(false);
      }
  });

  it("follows the server when the role is not known", () => {
    const manager = unnamed(SERVER.manager!);
    expect(eventActions({ ...manager, phase: "confirmed" })).toMatchObject({
      prizeAwards: true,
      markPaid: true,
      reopenResults: false,
    });
    const accountant = unnamed(SERVER.accountant!);
    expect(eventActions({ ...accountant, phase: "confirmed" })).toMatchObject({
      prizeAwards: true,
      markPaid: false,
    });
  });

  it("shows no awards row when the server sent no awards", () => {
    expect(
      eventActions({
        ...SERVER.manager!,
        awardsReturned: false,
        phase: "live",
      }),
    ).toMatchObject({ prizeAwards: false, markPaid: false });
  });

  it("builds the preview viewer the same way the server answers", () => {
    for (const [role, viewer] of Object.entries(SERVER))
      expect(viewerForRole(roleSlug(role)!, "live")).toEqual({
        ...viewer,
        phase: "live",
      });
  });

  it("reads role names however they are written", () => {
    expect(roleSlug("Front Desk")).toBe("front_desk");
    expect(roleSlug("front-desk")).toBe("front_desk");
    expect(roleSlug("scorer")).toBe("scorekeeper");
    expect(roleSlug("member")).toBeUndefined();
    expect(roleSlug(undefined)).toBeUndefined();
  });
});
