import {
  appRouter,
  type EventDraftEditor,
  type OperatorActivityDetail,
  type OperatorDivisionDetail,
  type OperatorSessionDetail,
  type OperatorWorkspace,
  type TicketApprovalSummary,
  type TournamentCompetitionSnapshot,
} from "@duna/api";
import { formatMoney, formatVenueTime } from "@duna/core";
import { log, report } from "@duna/observability";
import { cookies } from "next/headers";
import { cache } from "react";
import { getServerCaller } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { isNotConfiguredAnswer } from "../money/money-data";
import { schedulePermissions } from "../schedule/schedule-data";
import { getHqSession, hasScope } from "../shell/hq-session";
import type { ShellSession } from "../shell/session-types";
import {
  capabilitiesFrom,
  demoCapabilities,
  type EventCapabilities,
} from "./events-capabilities";
import {
  applyDemoToDetail,
  DEMO_EVENTS_COOKIE,
  demoEvent,
  demoPickup,
  demoPlace,
  demoSessions,
  isDemoEventId,
  isDemoPickupId,
  parseDemoEvents,
} from "./events-demo";
import {
  eventPermissionsFrom,
  eventRows,
  eventView,
  type EventPermissions,
  type EventRow,
  type EventView,
} from "./events-model";
import { loadLiveFacts, type LiveFacts } from "./live-event-data";

/**
 * Events' data (H-EVENTS): one server read per request. The list reads the
 * operator workspace (every session and registration) and, for people who
 * may approve tickets, the approvals waiting. An open event reads its
 * detail, each division's detail and the competition snapshot (pools,
 * rounds and scores). A failing part never fails the page: the snapshot or
 * a division is simply left out and the screen says so.
 */

export interface EventsContext {
  readonly organization: string;
  readonly timeZone: string;
  readonly nowMs: number;
  readonly demo: boolean;
  readonly permissions: EventPermissions;
  readonly capabilities: EventCapabilities;
  /** Where the public event pages are. */
  readonly publicBase: string;
}

export interface TicketApprovalRow {
  readonly orderId: string;
  readonly ticketTypeId: string;
  readonly sessionId: string;
  readonly event: string;
  readonly ticket: string;
  readonly buyer: string;
  readonly quantity: number;
  readonly total: string;
  readonly purchased: string;
}

export type EventListLoad =
  | {
      readonly state: "ok";
      readonly rows: readonly EventRow[];
      readonly approvals: readonly TicketApprovalRow[];
      readonly context: EventsContext;
    }
  | { readonly state: "denied" }
  | { readonly state: "error"; readonly reference: string };

export type EventLoad =
  | {
      readonly state: "ok";
      readonly view: EventView;
      /** Each division as `operator.divisionDetail` answered (the division pages read it). */
      readonly details: readonly OperatorDivisionDetail[];
      readonly approvals: readonly TicketApprovalRow[];
      /** Parts that could not be read (the rest works). */
      readonly partial: readonly string[];
      readonly context: EventsContext;
      /** Duna Live's facts for a tournament or league that is published. */
      readonly live?: LiveFacts;
    }
  | { readonly state: "missing" }
  | { readonly state: "denied" }
  | { readonly state: "error"; readonly reference: string };

/** Every procedure path the API router serves. */
function procedurePaths(): string[] {
  const definition = (
    appRouter as unknown as { _def?: { procedures?: Record<string, unknown> } }
  )._def;
  return Object.keys(definition?.procedures ?? {});
}

/**
 * Role rules for Events. An event's money (what it collected, its orders,
 * refunds and fees) is a payments read, as in People: owners, managers and
 * accountants. Collecting at the desk (payments:collect, a coach or the
 * front desk) does not show an event's money. Refunds are payments:write.
 */
export function eventPermissions(session: ShellSession): EventPermissions {
  const schedule = schedulePermissions(session);
  return eventPermissionsFrom({
    change: schedule.change,
    checkIn: schedule.checkIn,
    paymentsRead: hasScope(session, "payments:read"),
    paymentsWrite: hasScope(session, "payments:write"),
    messagesPropose: hasScope(session, "messages:propose"),
  });
}

function publicBase(): string {
  return (
    process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
    process.env.NEXT_PUBLIC_WEB_URL?.replace(/\/$/, "") ??
    "https://duna.coach"
  );
}

async function demoStore() {
  return parseDemoEvents((await cookies()).get(DEMO_EVENTS_COOKIE)?.value);
}

function approvalRow(
  approval: TicketApprovalSummary,
  timeZone: string,
): TicketApprovalRow {
  return {
    orderId: approval.orderId,
    ticketTypeId: approval.ticketTypeId,
    sessionId: approval.sessionId,
    event: approval.eventTitle,
    ticket: approval.ticketName,
    buyer: approval.buyerName,
    quantity: approval.quantity,
    total: formatMoney(approval.totalMinor, approval.currency),
    purchased: formatVenueTime(approval.purchasedAt, timeZone, "en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
  };
}

async function approvalsFor(
  caller: Awaited<ReturnType<typeof getServerCaller>>,
  permissions: EventPermissions,
  timeZone: string,
): Promise<TicketApprovalRow[]> {
  // Approving issues tickets someone paid for: owners (payments:write) only.
  if (!permissions.refund) return [];
  try {
    const approvals = await caller.operator.pendingTicketApprovals();
    return approvals.map((approval) => approvalRow(approval, timeZone));
  } catch (error) {
    if (!isPermissionDenied(error) && !isNotConfiguredAnswer(error)) {
      log.warn("hq.events.approvals_unavailable", {});
    }
    return [];
  }
}

function contextOf(
  session: ShellSession,
  workspace: OperatorWorkspace,
  nowMs: number,
): EventsContext {
  return {
    organization: workspace.organization.name,
    timeZone: workspace.organization.timezone,
    nowMs,
    demo: session.demo,
    permissions: eventPermissions(session),
    capabilities: session.demo
      ? demoCapabilities
      : capabilitiesFrom(procedurePaths()),
    publicBase: publicBase(),
  };
}

/** The Events list. Cached per request. */
export const loadEventList = cache(
  async (nowMs = Date.now()): Promise<EventListLoad> => {
    const session = await getHqSession();
    const caller = await getServerCaller();
    let workspace: OperatorWorkspace;
    try {
      workspace = await caller.operator.workspace();
    } catch (error) {
      if (isPermissionDenied(error)) return { state: "denied" };
      const reference = report(error, { event: "hq.events.list_failed" });
      return { state: "error", reference };
    }
    const context = contextOf(session, workspace, nowMs);
    let sessions = workspace.sessions;
    if (session.demo) {
      const store = await demoStore();
      const place = demoPlace(workspace);
      const fixtures = demoSessions(place, nowMs, store);
      sessions = [
        ...sessions.map((entry) =>
          store.cancelled.includes(entry.id)
            ? { ...entry, status: "cancelled" as const }
            : entry,
        ),
        ...fixtures,
      ];
      const registrations = [
        ...workspace.eventRegistrations,
        ...fixtures.flatMap((fixture) => {
          const event = demoEvent(fixture.id, place, nowMs, store);
          return (event?.detail.teams ?? [])
            .filter((team) => team.selectionStatus === "confirmed")
            .map((team) => ({
              id: team.registrationId,
              sessionId: fixture.id,
              personId: team.id,
              displayName: team.captainName,
              status: "confirmed" as const,
              ticketCount: team.expectedTeamSize,
              registeredAt: team.registeredAt,
            }));
        }),
      ];
      return {
        state: "ok",
        rows: eventRows(sessions, registrations, nowMs),
        approvals: await approvalsFor(
          caller,
          context.permissions,
          context.timeZone,
        ),
        context,
      };
    }
    return {
      state: "ok",
      rows: eventRows(sessions, workspace.eventRegistrations, nowMs),
      approvals: await approvalsFor(
        caller,
        context.permissions,
        context.timeZone,
      ),
      context,
    };
  },
);

/** One open event. Cached per request, so every tab's page shares the read. */
export const loadEvent = cache(
  async (sessionId: string, nowMs = Date.now()): Promise<EventLoad> => {
    const session = await getHqSession();
    const caller = await getServerCaller();
    let workspace: OperatorWorkspace;
    try {
      workspace = await caller.operator.workspace();
    } catch (error) {
      if (isPermissionDenied(error)) return { state: "denied" };
      const reference = report(error, { event: "hq.events.event_failed" });
      return { state: "error", reference };
    }
    const context = contextOf(session, workspace, nowMs);
    const partial: string[] = [];
    let detail: OperatorSessionDetail;
    let divisions: OperatorDivisionDetail[] = [];
    let competition: TournamentCompetitionSnapshot | undefined;
    let courts: { id: string; name: string }[];

    if (session.demo && isDemoEventId(sessionId)) {
      const store = await demoStore();
      const place = demoPlace(workspace);
      const event = demoEvent(sessionId, place, nowMs, store);
      if (!event) return { state: "missing" };
      detail = event.detail;
      divisions = event.divisions;
      competition = event.competition;
      courts = [...place.courts];
    } else {
      if (!workspace.sessions.some((entry) => entry.id === sessionId)) {
        return { state: "missing" };
      }
      try {
        detail = await caller.operator.sessionDetail({ sessionId });
      } catch (error) {
        if (isPermissionDenied(error)) return { state: "denied" };
        const reference = report(error, { event: "hq.events.detail_failed" });
        return { state: "error", reference };
      }
      if (session.demo) detail = applyDemoToDetail(detail, await demoStore());
      const venue = workspace.venues.find(
        (candidate) => candidate.id === detail.session.venueId,
      );
      courts = (venue?.courts ?? []).map((court) => ({
        id: court.id,
        name: court.name,
      }));
      if (detail.entryDivisions.length > 0) {
        const answers = await Promise.allSettled(
          detail.entryDivisions.map((division) =>
            caller.operator.divisionDetail({ divisionId: division.id }),
          ),
        );
        divisions = answers.flatMap((answer) =>
          answer.status === "fulfilled" ? [answer.value] : [],
        );
        if (divisions.length < answers.length) {
          partial.push("divisions");
          log.warn("hq.events.divisions_unavailable", {
            missing: answers.length - divisions.length,
          });
        }
        try {
          competition = await caller.operator.tournamentCompetition({
            sessionId,
          });
        } catch (error) {
          if (!isPermissionDenied(error) && !isNotConfiguredAnswer(error)) {
            log.warn("hq.events.competition_unavailable", {});
          }
          partial.push("results");
        }
        if (courts.length === 0 && divisions[0])
          courts = [...divisions[0].courts];
      }
    }
    // Where Duna Live says the event is, for a competition past its draft.
    const live =
      detail.entryDivisions.length > 0 &&
      detail.session.status !== "draft" &&
      detail.session.status !== "cancelled"
        ? await loadLiveFacts(caller, {
            session,
            sessionId,
            slug: detail.session.slug,
          })
        : undefined;
    const view = eventView({
      detail,
      divisions,
      ...(competition ? { competition } : {}),
      courts,
      permissions: context.permissions,
      nowMs,
      ...(live
        ? {
            live: {
              ...(live.phase ? { phase: live.phase } : {}),
              canResults: live.can.results,
              canReopen: live.can.reopen,
              ...(live.schedulePublishedAt
                ? { schedulePublishedAt: live.schedulePublishedAt }
                : {}),
            },
          }
        : {}),
    });
    const approvals = (
      await approvalsFor(caller, context.permissions, context.timeZone)
    ).filter((approval) => approval.sessionId === sessionId);
    return {
      state: "ok",
      view,
      details: divisions,
      approvals,
      partial,
      context,
      ...(live ? { live } : {}),
    };
  },
);

/* ───────────────────────── A player-hosted match ───────────────────────── */

export type MatchLoad =
  | {
      readonly state: "ok";
      readonly detail: OperatorActivityDetail;
      readonly context: EventsContext;
    }
  | { readonly state: "missing" }
  | { readonly state: "denied" }
  | { readonly state: "error"; readonly reference: string };

/** Drops amounts for people who may not see money (the API does too). */
function withoutMoney(detail: OperatorActivityDetail): OperatorActivityDetail {
  const { totalAmountMinor, fundedAmountMinor, ...activity } = detail.activity;
  void totalAmountMinor;
  void fundedAmountMinor;
  return {
    ...detail,
    activity,
    participants: detail.participants.map((participant) => {
      const { shareAmountMinor, ...rest } = participant;
      void shareAmountMinor;
      return rest;
    }),
  };
}

/** A player-hosted match (pickup): who is coming, check-in, its booking. */
export const loadMatch = cache(
  async (activityId: string, nowMs = Date.now()): Promise<MatchLoad> => {
    const session = await getHqSession();
    if (!hasScope(session, "sessions:read")) return { state: "denied" };
    const caller = await getServerCaller();
    let workspace: OperatorWorkspace;
    try {
      workspace = await caller.operator.workspace();
    } catch (error) {
      if (isPermissionDenied(error)) return { state: "denied" };
      const reference = report(error, { event: "hq.events.match_failed" });
      return { state: "error", reference };
    }
    const context = contextOf(session, workspace, nowMs);
    if (session.demo && !isDemoPickupId(activityId)) {
      // The demo club has one player match; any other id isn't there.
      return { state: "missing" };
    }
    if (session.demo) {
      const detail = demoPickup(demoPlace(workspace), nowMs, await demoStore());
      return {
        state: "ok",
        detail: context.permissions.money ? detail : withoutMoney(detail),
        context,
      };
    }
    try {
      const detail = await caller.operator.activityDetail({
        activityType: "pickup",
        activityId,
      });
      return { state: "ok", detail, context };
    } catch (error) {
      if (isPermissionDenied(error)) return { state: "denied" };
      const code = (error as { code?: unknown } | null)?.code;
      if (code === "NOT_FOUND" || code === "BAD_REQUEST") {
        return { state: "missing" };
      }
      const reference = report(error, { event: "hq.events.match_failed" });
      return { state: "error", reference };
    }
  },
);

/* ───────────────────────────── The studio ───────────────────────────── */

export interface StudioContext {
  readonly organizationId: string;
  readonly currency: string;
  readonly timeZone: string;
  readonly demo: boolean;
  readonly paymentsReady: boolean;
  readonly permissions: EventPermissions;
  readonly venues: readonly {
    readonly id: string;
    readonly name: string;
    readonly timezone: string;
    readonly courts: readonly { readonly id: string; readonly name: string }[];
  }[];
  readonly people: readonly { readonly id: string; readonly name: string }[];
  readonly waivers: readonly {
    readonly id: string;
    readonly title: string;
    readonly markdown: string;
    readonly versionId?: string;
    readonly contentHash?: string;
  }[];
  readonly publicBase: string;
}

export type StudioLoad =
  | {
      readonly state: "ok";
      readonly context: StudioContext;
      readonly editor?: EventDraftEditor;
    }
  | { readonly state: "missing" }
  /** A demo fixture: the studio edits the club's own events only. */
  | { readonly state: "fixture"; readonly sessionId: string }
  | { readonly state: "denied" }
  | { readonly state: "error"; readonly reference: string };

/** The event studio: the club's places, people and waivers, and the event when editing one. */
export async function loadStudio(draftId?: string): Promise<StudioLoad> {
  const session = await getHqSession();
  const permissions = eventPermissions(session);
  if (!permissions.change) return { state: "denied" };
  if (session.demo && draftId && isDemoEventId(draftId)) {
    return { state: "fixture", sessionId: draftId };
  }
  const caller = await getServerCaller();
  try {
    const [workspace, waivers, editor] = await Promise.all([
      caller.operator.workspace(),
      caller.operator.waiverWorkspace().catch((error: unknown) => {
        if (!isPermissionDenied(error) && !isNotConfiguredAnswer(error)) {
          log.warn("hq.events.studio_waivers_unavailable", {});
        }
        return undefined;
      }),
      draftId
        ? caller.operator
            .eventDraft({ sessionId: draftId })
            .catch((error: unknown) => {
              const code = (error as { code?: unknown } | null)?.code;
              if (code === "NOT_FOUND" || isNotConfiguredAnswer(error)) {
                return null;
              }
              throw error;
            })
        : Promise.resolve(undefined),
    ]);
    if (editor === null) return { state: "missing" };
    return {
      state: "ok",
      context: {
        organizationId: workspace.organization.id,
        currency: workspace.organization.currency,
        timeZone: workspace.organization.timezone,
        demo: session.demo,
        paymentsReady: Boolean(workspace.organization.stripeChargesEnabled),
        permissions,
        venues: workspace.venues
          .filter((venue) => venue.status === "active")
          .map((venue) => ({
            id: venue.id,
            name: venue.name,
            timezone: venue.timezone,
            courts: venue.courts.map((court) => ({
              id: court.id,
              name: court.name,
            })),
          })),
        people: workspace.messageRecipients.map((person) => ({
          id: person.id,
          name: person.displayName,
        })),
        waivers: (waivers?.documents ?? [])
          .filter((waiver) => waiver.status === "active" && waiver.markdown)
          .map((waiver) => ({
            id: waiver.id,
            title: waiver.title,
            markdown: waiver.markdown ?? "",
            ...(waiver.versionId ? { versionId: waiver.versionId } : {}),
            ...(waiver.contentHash ? { contentHash: waiver.contentHash } : {}),
          })),
        publicBase: publicBase(),
      },
      ...(editor ? { editor } : {}),
    };
  } catch (error) {
    if (isPermissionDenied(error)) return { state: "denied" };
    const reference = report(error, { event: "hq.events.studio_failed" });
    return { state: "error", reference };
  }
}
