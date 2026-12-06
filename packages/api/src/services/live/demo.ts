/**
 * Duna Live in demo mode (no database): every procedure answers from the
 * demo event through the same pure model. A change returns what it would
 * have done and saves nothing.
 */
import {
  liveDemoEvent,
  liveDemoFeePreview,
  liveDemoIds,
} from "@duna/core/demo/live";
import { proposeCourtAssignments } from "@duna/league-engine";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import type { LiveResultInput } from "../../contracts/live";
import { previewResultOf } from "./advance";
import { liveDemoClassic } from "./demo-classic";
import { liveDemoDay } from "./demo-day";
import {
  eventPhase,
  buildDesk,
  buildSnapshot,
  cardContext,
  deskIndex,
  matchCard,
  personDay,
  personName,
  personOfPlayerKey,
  resolveEvent,
  searchPlayers,
  teamDay,
} from "./model";
import { deskViewer } from "./reads";
import { demoStreamCounts } from "./demo-streams";
import { LiveError, type LiveEvent } from "./types";

const VERSION = "demo.1";

/**
 * The demo events: the four-team bracket (the fixture the desk and the
 * operator procedures are written against) and a whole tournament day in
 * play today (`demo-day.ts`).
 */
export function demoEvents(): readonly LiveEvent[] {
  // STREAMS: "Watch" on the matches that have a stream.
  const counts = demoStreamCounts();
  return [liveDemoEvent, liveDemoDay(), liveDemoClassic()].map((event) => ({
    ...event,
    divisions: event.divisions.map((division) => ({
      ...division,
      matches: division.matches.map((match) =>
        counts.has(match.id)
          ? { ...match, streamCount: counts.get(match.id)! }
          : match,
      ),
    })),
  }));
}

const refOf = (event: LiveEvent) => ({
  id: event.session.id,
  slug: event.session.slug,
  title: event.session.title,
  status: event.session.status,
  timezone: event.session.timezone,
});

function requireEvent(where: { sessionId?: string; slug?: string }): LiveEvent {
  const event = demoEvents().find(
    (candidate) =>
      (where.sessionId !== undefined &&
        candidate.session.id === where.sessionId) ||
      (where.slug !== undefined && candidate.session.slug === where.slug),
  );
  if (!event) throw new LiveError("NOT_FOUND", "This event was not found.");
  return event;
}

export function demoCard(
  matchId: string,
  audience: "public" | "player" | "staff" = "staff",
) {
  for (const event of demoEvents()) {
    const resolved = resolveEvent(event);
    const rd = resolved.find((candidate) =>
      candidate.division.matches.some((match) => match.id === matchId),
    );
    const match = rd?.division.matches.find((m) => m.id === matchId);
    if (rd && match) {
      return {
        event,
        rd,
        card: matchCard(cardContext(event, audience), rd, match),
        match,
      };
    }
  }
  throw new LiveError("NOT_FOUND", "This match was not found.");
}

function card(matchId: string) {
  for (const event of demoEvents()) {
    const resolved = resolveEvent(event);
    const rd = resolved.find((candidate) =>
      candidate.division.matches.some((match) => match.id === matchId),
    );
    const match = rd?.division.matches.find((m) => m.id === matchId);
    if (rd && match) {
      return {
        event,
        card: matchCard(cardContext(event, "staff"), rd, match),
        match,
      };
    }
  }
  throw new LiveError("NOT_FOUND", "This match was not found.");
}

function court(event: LiveEvent, courtId: string) {
  const found = event.courts.find((candidate) => candidate.id === courtId);
  if (!found)
    throw new LiveError("BAD_REQUEST", "Choose a court at this event's venue.");
  return { id: found.id, name: found.name };
}

export const liveDemo = {
  eventDay(input: { sessionId: string; actor: ApiActor }) {
    const event = requireEvent(input);
    const day = personDay(
      event,
      resolveEvent(event),
      input.actor.personId,
      "player",
    );
    const person = event.people[input.actor.personId];
    return {
      event: refOf(event),
      version: VERSION,
      person: {
        name: person ? personName(person, "player") : input.actor.displayName,
      },
      ...(day.next ? { next: day.next } : {}),
      entries: day.entries,
      followedTeamIds: [],
    };
  },
  eventPlayers(input: { slug: string; query: string }) {
    const event = requireEvent(input);
    return {
      results: searchPlayers(
        event,
        resolveEvent(event),
        input.query,
        "public",
      ).map((hit) => ({
        kind: hit.kind,
        ...(hit.playerKey ? { playerKey: hit.playerKey } : {}),
        name: hit.name,
        ...(hit.avatarUrl ? { avatarUrl: hit.avatarUrl } : {}),
        team: hit.team,
        division: hit.division,
        status: hit.status,
      })),
    };
  },
  eventPlayerDay(input: {
    slug: string;
    subject:
      { kind: "player"; playerKey: string } | { kind: "team"; teamId: string };
  }) {
    const event = requireEvent(input);
    const resolved = resolveEvent(event);
    if (input.subject.kind === "team") {
      const day = teamDay(event, resolved, input.subject.teamId, "public");
      if (!day.entries.length)
        throw new LiveError("NOT_FOUND", "This team is not in this event.");
      return {
        event: refOf(event),
        version: VERSION,
        person: { name: day.name ?? "Team" },
        ...(day.next ? { next: day.next } : {}),
        entries: day.entries,
      };
    }
    const found = personOfPlayerKey(event, input.subject.playerKey);
    if (!found || found.person.hidden)
      throw new LiveError(
        "NOT_FOUND",
        "This player was not found in this event.",
      );
    const day = personDay(event, resolved, found.person.id, "public");
    return {
      event: refOf(event),
      version: VERSION,
      person: { name: personName(found.person, "public") },
      ...(day.next ? { next: day.next } : {}),
      entries: day.entries,
    };
  },
  matchEvent(input: { matchId: string }) {
    const { event, card: found } = card(input.matchId);
    return { slug: event.session.slug, divisionId: found.divisionId };
  },
  snapshot(input: { slug: string; version?: string }) {
    const event = requireEvent(input);
    if (input.version === VERSION)
      return { changed: false as const, version: VERSION };
    return {
      changed: true as const,
      version: VERSION,
      ...buildSnapshot(event, resolveEvent(event), "public"),
    };
  },
  desk(input: { sessionId: string; actor: ApiActor; now: Date }) {
    const event = requireEvent(input);
    return buildDesk(
      event,
      resolveEvent(event),
      deskViewer(input.actor),
      VERSION,
      input.now.toISOString(),
    );
  },
  operatorPlayers(input: { sessionId: string; query: string }) {
    const event = requireEvent(input);
    return {
      results: searchPlayers(
        event,
        resolveEvent(event),
        input.query,
        "staff",
      ).flatMap((hit) =>
        hit.kind === "player" && hit.personId
          ? [
              {
                personId: hit.personId,
                name: hit.name,
                junior: hit.junior,
                team: hit.team,
                division: hit.division,
                status: hit.status,
                ...(hit.matchId ? { matchId: hit.matchId } : {}),
              },
            ]
          : [],
      ),
    };
  },
  resultPreview(input: {
    matchId: string;
    result: LiveResultInput;
    now: Date;
  }) {
    const { event } = card(input.matchId);
    return previewResultOf(event, input.matchId, input.result, input.now);
  },
  recordResult(input: { matchId: string; result: LiveResultInput; now: Date }) {
    const preview = liveDemo.resultPreview(input);
    return {
      match: preview.match,
      revision: (card(input.matchId).match.official?.revision ?? 0) + 1,
      downstream: preview.downstream,
      autoAssigned: [],
    };
  },
  schedule(input: { matchId: string; courtId?: string; scheduledAt?: string }) {
    const { event, match } = card(input.matchId);
    const courtId = input.courtId ?? match.courtId;
    const scheduledAt = input.scheduledAt ?? match.scheduledAt;
    return {
      changed: [
        {
          matchId: input.matchId,
          ...(courtId ? { court: court(event, courtId) } : {}),
          ...(scheduledAt ? { scheduledAt } : {}),
        },
      ],
    };
  },
  delay(input: { matchId: string; minutes: number; now: Date }) {
    const { match } = card(input.matchId);
    const from = match.scheduledAt
      ? Date.parse(match.scheduledAt)
      : input.now.getTime();
    return liveDemo.schedule({
      matchId: input.matchId,
      scheduledAt: new Date(from + input.minutes * 60_000).toISOString(),
    });
  },
  proposals(input: { sessionId: string; now: Date }) {
    const event = requireEvent(input);
    const index = deskIndex(event, resolveEvent(event), "staff");
    return {
      autoAssignCourts: event.autoAssignCourts,
      proposals: proposeCourtAssignments({
        matches: index.matches,
        courtIds: event.courts.map((entry) => entry.id),
        now: input.now.toISOString(),
      }).map((proposal) => ({
        match: index.cardOf.get(proposal.matchId)!,
        court: court(event, proposal.courtId),
        reason: proposal.reason,
      })),
    };
  },
  call(input: { matchId: string }) {
    const { event, match } = card(input.matchId);
    if (!match.courtId)
      throw new LiveError(
        "PRECONDITION_FAILED",
        "Give this match a court before calling the teams.",
      );
    return {
      callId: liveDemoIds.call,
      court: court(event, match.courtId),
      called: 4,
      // The demo club never sends: recorded as not configured.
      notices: { sent: 0, notConfigured: 4, skipped: 0 },
    };
  },
  /**
   * LIVE-FINISH. The demo day is already live, so its schedule is public;
   * the classic is finished. Both answer what a real event would.
   */
  publishSchedulePreview(input: { sessionId: string }) {
    const event = requireEvent(input);
    const phase = eventPhase(event);
    return {
      phase,
      ...(phase === "upcoming" ? {} : { publishedAt: event.session.startsAt }),
      divisions: event.divisions.map((division) => ({
        id: division.id,
        name: division.name,
        matches: division.matches.length,
        scheduled: division.matches.filter((match) => match.scheduledAt).length,
        withCourt: division.matches.filter((match) => match.courtId).length,
      })),
      blockers: [],
      peopleTold: Object.keys(event.people).length,
      canPublish: phase === "upcoming",
      previewHash: `demo-schedule-${event.session.id}`,
    };
  },
  publishSchedule(input: { sessionId: string }) {
    const event = requireEvent(input);
    return {
      publishedAt: event.session.startsAt,
      alreadyPublished: eventPhase(event) !== "upcoming",
      // The demo club never sends: recorded as not configured.
      notices: {
        sent: 0,
        notConfigured:
          eventPhase(event) === "upcoming"
            ? Object.keys(event.people).length
            : 0,
        skipped: 0,
      },
    };
  },
  messageEntrants(input: { sessionId: string }) {
    requireEvent(input);
    return { sent: false as const, conversationId: liveDemoIds.conversation };
  },
  feePreview(input: { divisionId: string; entryFeeMinor: number }) {
    if (input.divisionId !== liveDemoFeePreview.divisionId)
      throw new LiveError("NOT_FOUND", "This division was not found.");
    const entrants = liveDemoFeePreview.entrants.map((entry) => ({
      ...entry,
      refundedMinor: 0,
      differenceMinor:
        entry.state === "paid" ? entry.paidMinor - input.entryFeeMinor : 0,
    }));
    return {
      divisionId: liveDemoFeePreview.divisionId,
      currency: liveDemoFeePreview.currency,
      currentFeeMinor: liveDemoFeePreview.currentFeeMinor,
      newFeeMinor: input.entryFeeMinor,
      entrants,
      totals: {
        paidEntrants: entrants.filter((entry) => entry.state === "paid").length,
        overpaidMinor: entrants.reduce(
          (sum, entry) => sum + Math.max(0, entry.differenceMinor),
          0,
        ),
        underpaidMinor: entrants.reduce(
          (sum, entry) => sum + Math.max(0, -entry.differenceMinor),
          0,
        ),
      },
      previewHash: stableHash({ demo: true, to: input.entryFeeMinor }),
    };
  },
  changeFee(input: { divisionId: string; entryFeeMinor: number }) {
    const preview = liveDemo.feePreview(input);
    return {
      divisionId: preview.divisionId,
      entryFeeMinor: input.entryFeeMinor,
      currency: preview.currency,
      moneyMoved: false as const,
      toSettle: {
        overpaidEntrants: preview.entrants.filter((e) => e.differenceMinor > 0)
          .length,
        overpaidMinor: preview.totals.overpaidMinor,
        underpaidEntrants: preview.entrants.filter((e) => e.differenceMinor < 0)
          .length,
        underpaidMinor: preview.totals.underpaidMinor,
      },
    };
  },
};
