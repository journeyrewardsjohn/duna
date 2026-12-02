/**
 * Router seam: location-aware arrival (ARRIVAL). Shapes in
 * ../contracts/arrival.ts; rules in ../services/arrival and @duna/core
 * (`arrival.ts`); the reference is docs/product/arrival.md.
 *
 * Mounted once in ../router.ts:
 *   player.arrival    protectedProcedure: the switches, today's commitments,
 *     the ETA the phone reports, and the nearby area. The check-in itself is
 *     `player.checkIn.self`.
 *   operator.arrival  organizationProcedure("sessions:read"), narrowed by
 *     the service: "Who's coming" for the desk, the director and the coach
 *     who runs the session; team arrivals for an event's desk and director.
 *     No procedure here returns money or a person's position.
 *
 * Every procedure answers from small fixtures in demo mode.
 */
import { nearbyCellCenter, summarizeArrivals } from "@duna/core";
import { getDatabase, pickupSessions } from "@duna/db";
import { TRPCError } from "@trpc/server";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import {
  organizationProcedure,
  protectedProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import type { ApiActor } from "../context";
import {
  arrivalActivityInputSchema,
  arrivalActivitySchema,
  arrivalEtaReportInputSchema,
  arrivalEtaReportSchema,
  arrivalEtaStopInputSchema,
  arrivalEtaStopSchema,
  arrivalTodayInputSchema,
  arrivalTodaySchema,
  eventDeskArrivalsInputSchema,
  eventDeskArrivalsSchema,
  locationPreferenceSetInputSchema,
  locationPreferencesSchema,
  nearbyAreaInputSchema,
  nearbySuggestionsSchema,
  whoIsComingInputSchema,
  whoIsComingSchema,
  type LocationPreferences,
  type WhoIsComing,
} from "../contracts/arrival";
import {
  IdempotencyConflictError,
  IdempotencyInProgressError,
  executeIdempotent,
} from "../idempotency";
import {
  ArrivalError,
  loadArrivalToday,
  loadEventDeskArrivals,
  loadLocationPreferences,
  loadWhoIsComing,
  pushArrivalActivity,
  reportArrivalEta,
  reportNearbyArea,
  setLocationPreference,
  stopArrivalEtas,
  type NearbyFinder,
} from "../services/arrival";
import { usesDemoData } from "../services/data-source";
import { LiveError } from "../services/live/types";
import { searchQuery } from "../services/search";

async function guarded<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof ArrivalError || error instanceof LiveError) {
      throw new TRPCError({
        code: error.code as "FORBIDDEN" | "NOT_FOUND" | "BAD_REQUEST",
        message: error.message,
      });
    }
    if (error instanceof IdempotencyConflictError) {
      throw new TRPCError({ code: "CONFLICT", message: error.message });
    }
    if (error instanceof IdempotencyInProgressError) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: error.message,
      });
    }
    throw error;
  }
}

const holds = (actor: ApiActor, scope: string) =>
  actor.scopes.includes("*") || actor.scopes.includes(scope);

/* ------------------------------------------------------------------ demo */

const demoSwitches = {
  arrivalCheckIn: false,
  shareEta: false,
  nearbySuggestions: false,
};
const allowed = {
  arrivalCheckIn: true,
  shareEta: true,
  nearbySuggestions: true,
};

function demoPreferences(actor: ApiActor): LocationPreferences {
  return {
    me: {
      personId: actor.personId,
      displayName: actor.displayName ?? "You",
      isJunior: false,
      under13: false,
      switches: demoSwitches,
      mayTurnOn: allowed,
      notes: [],
    },
    juniors: [],
  };
}

function demoWhoIsComing(
  target: WhoIsComing["target"],
  now: Date,
): WhoIsComing {
  const person = (index: number) =>
    `10000000-0000-4000-8000-${String(800 + index).padStart(12, "0")}`;
  const rows = (
    [
      ["Maya Rivera", "here", undefined, true],
      ["Alex Chen", "here", undefined, false],
      ["Mara L.", "on-the-way", 5, false],
      ["Drew Park", "on-the-way", 15, false],
      ["Sam Okafor", "no-signal", undefined, false],
      ["Jo Lindqvist", "not-sharing", undefined, false],
    ] as const
  ).map(([displayName, state, etaMinutes, checkedIn], index) => ({
    personId: person(index),
    displayName,
    isJunior: displayName.endsWith("."),
    state,
    ...(etaMinutes ? { etaMinutes } : {}),
    checkedIn,
  }));
  return {
    target,
    title: "Evening session",
    startsAt: new Date(now.getTime() + 20 * 60_000).toISOString(),
    endsAt: new Date(now.getTime() + 110 * 60_000).toISOString(),
    placeName: "Main courts",
    summary: summarizeArrivals(rows),
    people: rows,
    asOf: now.toISOString(),
  };
}

/* ---------------------------------------------------------------- nearby */

/** Duna's own search and open games near a point, for the next day or so. */
const findNearby: NearbyFinder = async (input) => {
  const day = (offset: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: input.timezone }).format(
      new Date(input.now.getTime() + offset * 86_400_000),
    );
  const degrees = input.radiusKm / 111;
  const [found, games] = await Promise.all([
    searchQuery(
      {
        limit: 20,
        where: {
          near: {
            latitude: input.latitude,
            longitude: input.longitude,
            radiusKm: input.radiusKm,
          },
        },
        when: { from: day(0), to: day(1), timezone: input.timezone },
        what: { kinds: ["event", "open-play", "league"] },
      },
      { personId: input.personId, now: input.now, includeMembers: true },
    ).catch(() => ({ items: [] })),
    getDatabase()
      .select({
        id: pickupSessions.id,
        title: pickupSessions.title,
        startsAt: pickupSessions.startsAt,
      })
      .from(pickupSessions)
      .where(
        and(
          eq(pickupSessions.visibility, "public"),
          eq(pickupSessions.status, "active"),
          gt(pickupSessions.startsAt, input.now),
          lt(
            pickupSessions.startsAt,
            new Date(input.now.getTime() + 36 * 3_600_000),
          ),
          sql`${pickupSessions.latitude} BETWEEN ${input.latitude - degrees} AND ${input.latitude + degrees}`,
          sql`${pickupSessions.longitude} BETWEEN ${input.longitude - degrees} AND ${input.longitude + degrees}`,
        ),
      )
      .orderBy(pickupSessions.startsAt)
      .limit(20),
  ]);
  return [
    ...games.map((game) => ({
      kind: "game" as const,
      title: game.title,
      startsAt: game.startsAt.toISOString(),
      path: `/matches/${game.id}`,
    })),
    ...found.items.map((item) => ({
      kind:
        item.kind === "open-play" ? ("open-play" as const) : ("event" as const),
      title: item.title,
      ...(item.startsAt ? { startsAt: item.startsAt } : {}),
      path: item.path,
    })),
  ];
};

/* ---------------------------------------------------------------- player */

const reports = rateLimitMiddleware({
  id: "arrival-report",
  capacity: 60,
  refillPerMinute: 30,
});

export const arrivalPlayerRouter = router({
  /** The three switches, for me and for the juniors I am a guardian of. */
  preferences: protectedProcedure
    .output(locationPreferencesSchema)
    .query(({ ctx }) =>
      usesDemoData()
        ? demoPreferences(ctx.actor)
        : guarded(() =>
            loadLocationPreferences({ actor: ctx.actor, now: ctx.now }),
          ),
    ),

  /** Turn one switch on or off (audited). */
  setPreference: protectedProcedure
    .use(reports)
    .input(locationPreferenceSetInputSchema)
    .output(locationPreferencesSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) {
        const demo = demoPreferences(ctx.actor);
        return {
          ...demo,
          me: {
            ...demo.me,
            switches: { ...demo.me.switches, [input.key]: input.value },
          },
        };
      }
      return guarded(
        async () =>
          (
            await executeIdempotent({
              key: input.idempotencyKey,
              procedure: "arrival.setPreference",
              personId: ctx.actor.personId,
              organizationId: ctx.actor.organizationId,
              request: JSON.parse(JSON.stringify(input)),
              now: ctx.now,
              execute: () =>
                setLocationPreference({
                  actor: ctx.actor,
                  personId: input.personId,
                  key: input.key,
                  value: input.value,
                  requestId: ctx.requestId,
                  now: ctx.now,
                }),
            })
          ).result,
      );
    }),

  /** What I (and my juniors) have on near now, and the places to watch for. */
  today: protectedProcedure
    .input(arrivalTodayInputSchema)
    .output(arrivalTodaySchema)
    .query(({ ctx, input }) =>
      usesDemoData()
        ? {
            commitments: [],
            etaHorizonMinutes: 60,
            asOf: ctx.now.toISOString(),
          }
        : guarded(() =>
            loadArrivalToday({
              actor: ctx.actor,
              at: new Date(input.at),
              now: ctx.now,
            }),
          ),
    ),

  /** "On the way, about N minutes" or "arrived". The latest replaces the last. */
  reportEta: protectedProcedure
    .use(reports)
    .input(arrivalEtaReportInputSchema)
    .output(arrivalEtaReportSchema)
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? { status: "not-shared" as const }
        : guarded(() =>
            reportArrivalEta({
              actor: ctx.actor,
              organizationId: input.organizationId,
              target: input.target,
              forPersonId: input.forPersonId,
              status: input.status,
              etaMinutes: input.etaMinutes,
              now: ctx.now,
            }),
          ),
    ),

  /** Stop sharing now: every ETA of mine (or my junior's) is deleted. */
  stopEta: protectedProcedure
    .input(arrivalEtaStopInputSchema)
    .output(arrivalEtaStopSchema)
    .mutation(({ ctx, input }) =>
      usesDemoData()
        ? { removed: 0 }
        : guarded(() =>
            stopArrivalEtas({
              actor: ctx.actor,
              forPersonId: input.forPersonId,
            }),
          ),
    ),

  /** The city-sized area the phone is in; answers with what is on near it. */
  reportArea: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "arrival-nearby",
        capacity: 12,
        refillPerMinute: 2,
      }),
    )
    .input(nearbyAreaInputSchema)
    .output(nearbySuggestionsSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData() || !nearbyCellCenter(input.cell)) {
        return {
          status: "off" as const,
          newArea: false,
          counts: { games: 0, openPlay: 0, events: 0 },
          items: [],
        };
      }
      return guarded(() =>
        reportNearbyArea({
          actor: ctx.actor,
          cell: input.cell,
          source: input.source,
          timezone: input.timezone,
          now: ctx.now,
          find: findNearby,
        }),
      );
    }),
});

/* -------------------------------------------------------------- operator */

const staff = organizationProcedure("sessions:read");

function demoStaff(actor: ApiActor, deskOnly: boolean) {
  const desk = holds(actor, "sessions:write");
  const coach = holds(actor, "sessions:read") && holds(actor, "members:read");
  if (!(desk || (!deskOnly && coach))) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: deskOnly
        ? "Your role can't see team arrivals. The event's desk and director can."
        : "Your role can't see who is on the way. The session's coach and the front desk can.",
    });
  }
}

export const arrivalOperatorRouter = router({
  /** Here, on the way (minutes), no signal, not sharing: for one session. */
  whoIsComing: staff
    .input(whoIsComingInputSchema)
    .output(whoIsComingSchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) {
        demoStaff(ctx.actor, false);
        return demoWhoIsComing(input.target, ctx.now);
      }
      return guarded(() =>
        loadWhoIsComing({
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          target: input.target,
          now: ctx.now,
        }),
      );
    }),

  /**
   * Bring the coach's Lock Screen summary up to date now (the app calls it
   * when it starts the activity). Held when nothing changed or the last
   * update was under a minute ago.
   */
  refreshActivity: staff
    .use(
      rateLimitMiddleware({
        id: "arrival-activity",
        capacity: 30,
        refillPerMinute: 10,
        scope: "organization",
      }),
    )
    .input(arrivalActivityInputSchema)
    .output(arrivalActivitySchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) {
        demoStaff(ctx.actor, false);
        return { status: "not-configured" as const };
      }
      return guarded(async () => {
        // The same narrowing as the board: a coach, their own sessions only.
        await loadWhoIsComing({
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          target: input.target,
          now: ctx.now,
        });
        return pushArrivalActivity({
          organizationId: ctx.organizationId,
          target: input.target,
          now: ctx.now,
        });
      });
    }),

  /** An event's teams by division: here, on the way, not yet; what may start. */
  eventDesk: staff
    .input(eventDeskArrivalsInputSchema)
    .output(eventDeskArrivalsSchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) {
        demoStaff(ctx.actor, true);
        const team = (index: number) =>
          `20000000-0000-4000-8000-${String(900 + index).padStart(12, "0")}`;
        return {
          sessionId: input.sessionId,
          divisions: [
            {
              id: team(0),
              name: "Women's Open",
              here: 5,
              onTheWay: 2,
              notYet: 1,
              teams: [
                {
                  id: team(1),
                  name: "Okafor / Lindqvist",
                  state: "not-yet" as const,
                  checkedIn: 0,
                  size: 2,
                },
                {
                  id: team(2),
                  name: "Rivera / Chen",
                  state: "on-the-way" as const,
                  etaMinutes: 10,
                  checkedIn: 1,
                  size: 2,
                },
                {
                  id: team(3),
                  name: "Park / Lewis",
                  state: "on-the-way" as const,
                  etaMinutes: 5,
                  checkedIn: 0,
                  size: 2,
                },
                {
                  id: team(4),
                  name: "Santos / Meyer",
                  state: "here" as const,
                  checkedIn: 2,
                  size: 2,
                },
              ],
              readyToStart: ["Pool A"],
              missingMessage:
                "Check-in is open for Women's Open. Still to check in: Okafor / Lindqvist, Rivera / Chen, Park / Lewis. Please come to the desk, or check in from the Duna app when you arrive.",
            },
          ],
          everyoneHere: false,
          asOf: ctx.now.toISOString(),
        };
      }
      return guarded(() =>
        loadEventDeskArrivals({
          actor: ctx.actor,
          organizationId: ctx.organizationId,
          sessionId: input.sessionId,
          now: ctx.now,
        }),
      );
    }),
});
