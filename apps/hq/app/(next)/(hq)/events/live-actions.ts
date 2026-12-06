"use server";

import type { EventDeskArrivals } from "@duna/api";
import { cookies } from "next/headers";
import {
  eventKey,
  isDemoClub,
  plainError,
  runEventAction,
  type EventActionResult,
} from "@/components/events/events-action-run";
import {
  DEMO_EVENTS_COOKIE,
  parseDemoEvents,
  serializeDemoEvents,
} from "@/components/events/events-demo";
import type {
  DeskCall,
  DeskData,
  DeskPlayer,
  DeskPreview,
  DeskResult,
  DeskResultInput,
} from "@/components/events/desk-model";
import {
  demoDeskStates,
  demoLiveEvent,
  liveDemoDay,
} from "@/components/events/live-demo-map";
import { getServerCaller } from "@/lib/api";

/**
 * The event-day desk's reads and changes (H-LIVE), each one procedure of
 * `operator.live.*` (docs/product/duna-live.md). The server decides who may
 * do what: a role without the scope gets "denied" here, whatever the screen
 * showed. No answer carries money.
 *
 * The demo club (no Duna Database) has one live day; its desk answers from
 * that day through the same model and saves nothing.
 */

type Result<T> = EventActionResult<T>;

/** The demo club's events open their Duna Live demo day. */
async function liveSession(sessionId: string): Promise<string> {
  return (
    ((await isDemoClub()) && demoLiveEvent(sessionId)?.sessionId) || sessionId
  );
}

/**
 * The demo club's live day also shows the states its data does not have (a
 * delayed court): see `demoDeskStates`. A real event's desk is as answered.
 */
async function shownDesk(sessionId: string, desk: DeskData): Promise<DeskData> {
  return (await isDemoClub()) &&
    demoLiveEvent(sessionId)?.sessionId === liveDemoDay.sessionId
    ? demoDeskStates(desk)
    : desk;
}

const reasonOf = (value: string, fallback: string) => {
  const text = value.trim();
  return text.length >= 3 ? text.slice(0, 500) : fallback;
};

export async function deskAction(input: {
  readonly sessionId: string;
}): Promise<Result<DeskData>> {
  return runEventAction(
    "desk",
    undefined,
    async () => {
      const caller = await getServerCaller();
      return shownDesk(
        input.sessionId,
        await caller.operator.live.eventDesk({
          sessionId: await liveSession(input.sessionId),
        }),
      );
    },
    { read: true },
  );
}

/**
 * Team arrivals for the desk (ARRIVAL): per division, the teams here, on
 * the way and not yet. The desk and the director only; no money, and no
 * position of anyone.
 */
export async function teamArrivalsAction(input: {
  readonly sessionId: string;
}): Promise<Result<EventDeskArrivals>> {
  return runEventAction(
    "team_arrivals",
    undefined,
    async () => {
      const caller = await getServerCaller();
      return caller.operator.arrival.eventDesk({
        sessionId: await liveSession(input.sessionId),
        at: new Date().toISOString(),
      });
    },
    { read: true },
  );
}

/**
 * The desk's poll: one cheap question ("has anything changed since this
 * version?") and the desk again only when it has.
 */
export async function deskPollAction(input: {
  readonly sessionId: string;
  readonly slug: string;
  readonly version: string;
}): Promise<Result<{ changed: false } | { changed: true; desk: DeskData }>> {
  return runEventAction(
    "desk_poll",
    undefined,
    async () => {
      const caller = await getServerCaller();
      const current = await caller.public.live
        .snapshot({
          slug:
            ((await isDemoClub()) && demoLiveEvent(input.sessionId)?.slug) ||
            input.slug,
          version: input.version,
        })
        .catch(() => undefined);
      if (current && !current.changed) return { changed: false as const };
      const desk = await caller.operator.live.eventDesk({
        sessionId: await liveSession(input.sessionId),
      });
      return desk.version === input.version
        ? { changed: false as const }
        : {
            changed: true as const,
            desk: await shownDesk(input.sessionId, desk),
          };
    },
    { read: true },
  );
}

export async function deskPlayersAction(input: {
  readonly sessionId: string;
  readonly query: string;
}): Promise<Result<readonly DeskPlayer[]>> {
  return runEventAction(
    "desk_players",
    undefined,
    async () => {
      const query = input.query.trim().slice(0, 60);
      if (query.length < 2) return [];
      const caller = await getServerCaller();
      const found = await caller.operator.live.eventPlayers({
        sessionId: await liveSession(input.sessionId),
        query,
      });
      return found.results;
    },
    { read: true },
  );
}

export async function resultPreviewAction(input: {
  readonly matchId: string;
  readonly result: DeskResultInput;
}): Promise<Result<DeskPreview>> {
  return runEventAction(
    "result_preview",
    undefined,
    async () => {
      const caller = await getServerCaller();
      return caller.operator.live.recordMatchResultPreview({
        matchId: input.matchId,
        result: input.result,
      });
    },
    { read: true },
  );
}

/** Saves exactly the reviewed result: the server refuses if anything moved. */
export async function recordLiveResultAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly result: DeskResultInput;
  readonly previewHash: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<DeskResult>> {
  return runEventAction("record_result", input.sessionId, async () => {
    const caller = await getServerCaller();
    const shared = {
      matchId: input.matchId,
      previewHash: input.previewHash,
      confirmed: true as const,
      idempotencyKey: eventKey(input.idempotencyKey),
    };
    return input.result.kind === "forfeit"
      ? caller.operator.live.forfeitMatch({
          ...shared,
          forfeitTeamId: input.result.forfeitTeamId,
          reason: reasonOf(input.reason, "Director recorded a forfeit."),
        })
      : caller.operator.live.recordMatchResult({
          ...shared,
          result: input.result,
          reason: reasonOf(input.reason, "Director entered the final score."),
        });
  });
}

export async function assignCourtAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly courtId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ moved: number }>> {
  return runEventAction("assign_court", input.sessionId, async () => {
    const caller = await getServerCaller();
    const result = await caller.operator.live.assignMatchToCourt({
      matchId: input.matchId,
      courtId: input.courtId,
      reason: reasonOf(input.reason, "Director sent the match to this court."),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { moved: result.changed.length };
  });
}

export async function applyProposalsAction(input: {
  readonly sessionId: string;
  readonly proposals: readonly { matchId: string; courtId: string }[];
  readonly idempotencyKey: string;
}): Promise<Result<{ moved: number }>> {
  return runEventAction("apply_proposals", input.sessionId, async () => {
    if (input.proposals.length === 0)
      throw plainError("BAD_REQUEST", "There is nothing to approve.");
    const caller = await getServerCaller();
    const result = await caller.operator.live.applyCourtProposals({
      sessionId: await liveSession(input.sessionId),
      proposals: input.proposals.slice(0, 64),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { moved: result.changed.length };
  });
}

export async function setAutoAssignAction(input: {
  readonly sessionId: string;
  readonly enabled: boolean;
  readonly idempotencyKey: string;
}): Promise<Result<{ enabled: boolean }>> {
  return runEventAction("auto_assign", input.sessionId, async () => {
    const caller = await getServerCaller();
    const result = await caller.operator.live.setAutoAssignCourts({
      sessionId: await liveSession(input.sessionId),
      enabled: input.enabled,
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { enabled: result.autoAssignCourts };
  });
}

/** Calls the teams of each match; answers what was sent for each. */
export async function callTeamsAction(input: {
  readonly sessionId: string;
  readonly matchIds: readonly string[];
  readonly idempotencyKey: string;
}): Promise<Result<readonly DeskCall[]>> {
  return runEventAction("call_teams", input.sessionId, async () => {
    const matchIds = [...new Set(input.matchIds)].slice(0, 32);
    if (matchIds.length === 0)
      throw plainError("BAD_REQUEST", "No match is ready to be called.");
    const caller = await getServerCaller();
    const calls: DeskCall[] = [];
    // One at a time: each call is its own audited change with its own key.
    for (const [index, matchId] of matchIds.entries()) {
      const call = await caller.operator.live.callTeamsToCourt({
        matchId,
        confirmed: true,
        idempotencyKey:
          index === 0 ? eventKey(input.idempotencyKey) : crypto.randomUUID(),
      });
      calls.push({ matchId, ...call });
    }
    return calls;
  });
}

export async function delayMatchAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly minutes: number;
  readonly cascade: boolean;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ moved: number }>> {
  return runEventAction("delay_match", input.sessionId, async () => {
    if (
      !Number.isInteger(input.minutes) ||
      input.minutes < 1 ||
      input.minutes > 240
    )
      throw plainError("BAD_REQUEST", "Delay by 1 to 240 minutes.");
    if (input.reason.trim().length < 3)
      throw plainError("BAD_REQUEST", "Say why, in a few words.");
    const caller = await getServerCaller();
    const result = await caller.operator.live.delayMatch({
      matchId: input.matchId,
      minutes: input.minutes,
      cascade: input.cascade,
      reason: input.reason.trim().slice(0, 500),
      confirmed: true,
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { moved: result.changed.length };
  });
}

/**
 * Check a player in from the desk's search. Duna Live has no check-in of
 * its own: this is the event's attendance record, found by the person.
 */
export async function deskCheckInAction(input: {
  readonly sessionId: string;
  readonly personId: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return runEventAction("desk_check_in", input.sessionId, async () => {
    const caller = await getServerCaller();
    if (await isDemoClub()) {
      const jar = await cookies();
      const store = parseDemoEvents(jar.get(DEMO_EVENTS_COOKIE)?.value);
      jar.set(
        DEMO_EVENTS_COOKIE,
        serializeDemoEvents({
          ...store,
          attendance: { ...store.attendance, [input.personId]: "attended" },
        }),
        {
          path: "/",
          sameSite: "lax",
          httpOnly: true,
          maxAge: 60 * 60 * 24 * 7,
        },
      );
      return { id: input.personId };
    }
    const detail = await caller.operator.sessionDetail({
      sessionId: input.sessionId,
    });
    const registration = detail.attendees.find(
      (attendee) =>
        attendee.personId === input.personId &&
        attendee.status !== "cancelled" &&
        attendee.status !== "refunded",
    );
    if (!registration)
      throw plainError(
        "NOT_FOUND",
        "This player has no active entry in this event.",
      );
    const result = await caller.operator.recordSessionAttendance({
      registrationId: registration.id,
      status: "attended",
      idempotencyKey: eventKey(input.idempotencyKey),
    });
    return { id: result.id };
  });
}
