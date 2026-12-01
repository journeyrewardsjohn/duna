/**
 * Contracts: location-aware arrival (ARRIVAL). The Player app notices
 * someone has arrived and offers to check them in; coaches, the desk and a
 * guardian see who is on the way. docs/product/arrival.md is the reference
 * for every field and default here.
 *
 * No output here carries a coordinate of a person, and none carries money:
 * what someone owes is said only by `player.checkIn.self`, to themselves.
 * The only coordinates are of a club's own places (public map points), so
 * the phone can watch for them.
 */
import { z } from "zod";
import { checkInMatchSchema } from "./check-in";

const id = z.string().uuid();
const dateTime = z.iso.datetime();

/** What an ETA or an arrival prompt can be for. */
export const arrivalTargetSchema = z.object({
  kind: z.enum(["catalog-session", "session", "court-booking", "match"]),
  id,
});

export const arrivalEtaBucketSchema = z.union([
  z.literal(5),
  z.literal(10),
  z.literal(15),
  z.literal(20),
  z.literal(30),
  z.literal(45),
  z.literal(60),
]);

/* -------------------------------------------------------------- switches */

export const locationSwitchSchema = z.enum([
  "arrivalCheckIn",
  "shareEta",
  "nearbySuggestions",
]);

const switchesSchema = z.object({
  arrivalCheckIn: z.boolean(),
  shareEta: z.boolean(),
  nearbySuggestions: z.boolean(),
});

export const locationPreferenceSchema = z.object({
  personId: id,
  /** A junior is first name and last initial. */
  displayName: z.string(),
  isJunior: z.boolean(),
  /** Under 13: sharing stays off until a guardian turns it on. */
  under13: z.boolean(),
  switches: switchesSchema,
  /** Whether the person asking may turn each switch on. Off is always allowed. */
  mayTurnOn: switchesSchema,
  /** Why a switch cannot be turned on from here, in plain words. */
  notes: z.array(z.object({ key: locationSwitchSchema, text: z.string() })),
});

const locationPreferencesShape = z.object({
  me: locationPreferenceSchema,
  /** The juniors this person is a verified guardian of. */
  juniors: z.array(locationPreferenceSchema),
});

export const locationPreferenceSetInputSchema = z.object({
  /** A junior the caller is a verified guardian of. Omit for oneself. */
  personId: id.optional(),
  key: locationSwitchSchema,
  value: z.boolean(),
  idempotencyKey: id,
});

/* ----------------------------------------------------------------- today */

export const arrivalPlaceSchema = z.object({
  id,
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
});

export const arrivalEtaSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("arrived"), reportedAt: dateTime }),
  z.object({
    status: z.literal("on-the-way"),
    etaMinutes: arrivalEtaBucketSchema,
    reportedAt: dateTime,
  }),
]);

export const arrivalCommitmentSchema = z.object({
  organizationId: id,
  organizationName: z.string(),
  /** Whose commitment: the caller, or one of their juniors. */
  personId: id,
  personName: z.string(),
  forJunior: z.boolean(),
  target: arrivalTargetSchema,
  label: checkInMatchSchema.shape.label,
  title: z.string(),
  startsAt: dateTime,
  endsAt: dateTime,
  /** When check-in opens (the club's window). */
  opensAt: dateTime,
  placeName: z.string().optional(),
  courtName: z.string().optional(),
  state: z.enum(["ready", "blocked", "checked-in"]),
  /** The club's places to watch for; empty when none has a map position. */
  places: z.array(arrivalPlaceSchema),
  radiusMeters: z.number().int(),
  /** The club takes check-ins by arrival, and it is on for this person. */
  arrivalCheckIn: z.boolean(),
  /** The club takes a check-in by a tap alone (never for a junior). */
  tapCheckIn: z.boolean(),
  /** This person's ETA is shared for this commitment. */
  shareEta: z.boolean(),
  /** The latest ETA Duna holds (their own, or their junior's). */
  eta: arrivalEtaSchema.optional(),
});

export const arrivalTodayInputSchema = z.object({ at: dateTime });
const arrivalTodayShape = z.object({
  commitments: z.array(arrivalCommitmentSchema),
  /** How far before a start the phone starts saying it is on the way. */
  etaHorizonMinutes: z.number().int(),
  asOf: dateTime,
});

/* ------------------------------------------------------------------- ETA */

export const arrivalEtaReportInputSchema = z
  .object({
    organizationId: id,
    target: arrivalTargetSchema,
    /** A guardian's phone, for their junior. Omit for oneself. */
    forPersonId: id.optional(),
    status: z.enum(["on-the-way", "arrived"]),
    etaMinutes: arrivalEtaBucketSchema.optional(),
  })
  .refine(
    (value) => (value.status === "on-the-way") === Boolean(value.etaMinutes),
    { message: "Send minutes with on-the-way, and only then." },
  );

export const arrivalEtaReportSchema = z.object({
  /** `not-shared`: sharing is off, or it is outside the sharing window. */
  status: z.enum(["saved", "not-shared"]),
});

export const arrivalEtaStopInputSchema = z.object({
  /** A junior the caller is a verified guardian of. Omit for oneself. */
  forPersonId: id.optional(),
});
export const arrivalEtaStopSchema = z.object({
  removed: z.number().int().nonnegative(),
});

/* ---------------------------------------------------------- who's coming */

export const arrivalStateSchema = z.enum([
  "here",
  "on-the-way",
  "no-signal",
  "not-sharing",
]);

export const arrivalSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  here: z.number().int().nonnegative(),
  onTheWay: z.number().int().nonnegative(),
  noSignal: z.number().int().nonnegative(),
  notSharing: z.number().int().nonnegative(),
  nextMinutes: z.number().int().positive().optional(),
  /** "14 of 20 here, 3 on the way, next in about 5 min". */
  line: z.string(),
  /** A large group: lead with the summary. */
  large: z.boolean(),
});

export const whoIsComingInputSchema = z.object({
  target: z.object({ kind: z.enum(["catalog-session", "session"]), id }),
  at: dateTime,
});

const whoIsComingShape = z.object({
  target: whoIsComingInputSchema.shape.target,
  title: z.string(),
  startsAt: dateTime,
  endsAt: dateTime,
  placeName: z.string().optional(),
  summary: arrivalSummarySchema,
  /** Sorted by arrival: here, then soonest, then no signal, then not sharing. */
  people: z.array(
    z.object({
      personId: id,
      /** A junior is first name and last initial. */
      displayName: z.string(),
      isJunior: z.boolean(),
      state: arrivalStateSchema,
      etaMinutes: z.number().int().positive().optional(),
      checkedIn: z.boolean(),
    }),
  ),
  asOf: dateTime,
});

export const arrivalActivityInputSchema = whoIsComingInputSchema;
export const arrivalActivitySchema = z.object({
  /** `held`: nothing changed, or the last update was under a minute ago. */
  status: z.enum(["sent", "held", "not-configured"]),
});

/* ------------------------------------------------------------ event desk */

export const eventDeskArrivalsInputSchema = z.object({
  sessionId: id,
  at: dateTime,
});

const eventDeskArrivalsShape = z.object({
  sessionId: id,
  divisions: z.array(
    z.object({
      id,
      name: z.string(),
      here: z.number().int().nonnegative(),
      onTheWay: z.number().int().nonnegative(),
      notYet: z.number().int().nonnegative(),
      /** The teams still missing first. */
      teams: z.array(
        z.object({
          id,
          name: z.string(),
          state: z.enum(["here", "on-the-way", "not-yet"]),
          /** The latest of its members still on the way. */
          etaMinutes: z.number().int().positive().optional(),
          checkedIn: z.number().int().nonnegative(),
          size: z.number().int().nonnegative(),
        }),
      ),
      /** Pools or rounds whose every team is checked in. */
      readyToStart: z.array(z.string()),
      /** A draft for the existing message path, naming who is missing. */
      missingMessage: z.string().optional(),
    }),
  ),
  /** Every team in the event is checked in. */
  everyoneHere: z.boolean(),
  asOf: dateTime,
});

/* ---------------------------------------------------------------- nearby */

export const nearbyAreaInputSchema = z.object({
  /** A quarter-degree cell (`<lat>:<lng>`), about a city across. Never a position. */
  cell: z.string().regex(/^-?\d{1,3}:-?\d{1,3}$/),
  /** `open`: the app was opened. `background`: a significant move. */
  source: z.enum(["open", "background"]),
  /** The phone's time zone, for "tonight" and the once-a-day rule. */
  timezone: z.string().min(1).max(64),
});

const nearbySuggestionsShape = z.object({
  /** `off`: nearby suggestions are not on for this person. */
  status: z.enum(["ok", "off"]),
  /** A town from the clubs near there; absent when none is known. */
  areaName: z.string().optional(),
  /** The area differs from the last one Duna knew. */
  newArea: z.boolean(),
  counts: z.object({
    games: z.number().int().nonnegative(),
    openPlay: z.number().int().nonnegative(),
    events: z.number().int().nonnegative(),
  }),
  items: z.array(
    z.object({
      kind: z.enum(["game", "open-play", "event"]),
      title: z.string(),
      startsAt: dateTime.optional(),
      path: z.string(),
    }),
  ),
  /** Present when the phone should show one notification about this area. */
  notice: z.object({ title: z.string(), body: z.string() }).optional(),
});

/*
 * The large outputs are named interfaces, and their schemas are typed by
 * them, so the app router's declaration refers to each by name instead of
 * writing its whole shape out (the router's type is near the compiler's
 * limit for a declaration).
 */
export type ArrivalTarget = z.infer<typeof arrivalTargetSchema>;
export type ArrivalCommitment = z.infer<typeof arrivalCommitmentSchema>;
export type LocationPreference = z.infer<typeof locationPreferenceSchema>;

/* eslint-disable @typescript-eslint/no-empty-object-type */
export interface LocationPreferences extends z.infer<
  typeof locationPreferencesShape
> {}
export const locationPreferencesSchema: z.ZodType<LocationPreferences> =
  locationPreferencesShape;

export interface ArrivalToday extends z.infer<typeof arrivalTodayShape> {}
export const arrivalTodaySchema: z.ZodType<ArrivalToday> = arrivalTodayShape;

export interface WhoIsComing extends z.infer<typeof whoIsComingShape> {}
export const whoIsComingSchema: z.ZodType<WhoIsComing> = whoIsComingShape;

export interface EventDeskArrivals extends z.infer<
  typeof eventDeskArrivalsShape
> {}
export const eventDeskArrivalsSchema: z.ZodType<EventDeskArrivals> =
  eventDeskArrivalsShape;

export interface NearbySuggestions extends z.infer<
  typeof nearbySuggestionsShape
> {}
export const nearbySuggestionsSchema: z.ZodType<NearbySuggestions> =
  nearbySuggestionsShape;
