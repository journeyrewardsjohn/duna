/**
 * What makes one demo club look like a particular club: its venue, courts and
 * rate, its coaches, the names and prices of its offers, and the names of its
 * clinics, leagues and tournaments. The sample people, the activity and every
 * flow stay the same.
 *
 * Each HQ user's own demo club uses {@link harborSandsProfile}. A showcase
 * demo (the demo copy of one real club, ./showcase.ts) starts from the real
 * club's identity and applies whatever the person who opened it supplied
 * ({@link demoProfileInputSchema}). Nothing here is a fact about a real club
 * unless that person typed it.
 */
import { z } from "zod";
import { DEMO_TIMEZONE } from "./clock";

export interface DemoVenueProfile {
  readonly name: string;
  readonly description: string;
  readonly environment: "indoor" | "outdoor";
  readonly amenities: readonly string[];
  readonly addressLine1?: string;
  readonly locality?: string;
  readonly administrativeArea?: string;
  readonly postalCode?: string;
  readonly countryCode: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly courts: number;
  /** The court rate for one rate unit. */
  readonly rateMinor: number;
  readonly memberRateMinor: number;
  readonly rateUnitMinutes: number;
  /** The lengths a court can be booked for, in minutes. */
  readonly durationsMinutes: readonly number[];
  readonly opensAtHour: number;
  readonly closesAtHour: number;
}

/** One weekly window a coach takes lessons, in the club's time zone. */
export interface DemoAvailabilityWindow {
  /** 0 is Sunday. */
  readonly weekday: number;
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface DemoCoachProfile {
  readonly given: string;
  readonly family: string;
  readonly bio?: string;
  /** A public https photo the person opening the showcase supplied. */
  readonly photoUrl?: string;
  /** How the club engages the coach: a 1099 contractor or a W-2 employee. */
  readonly workerClassification?: "1099-contractor" | "w2-employee";
  /** The weekly hours the coach takes lessons; none means open hours. */
  readonly availability?: readonly DemoAvailabilityWindow[];
}

export interface DemoProductProfile {
  readonly title: string;
  readonly shortSummary: string;
  readonly priceMinor: number;
}

export type DemoProductKey =
  | "adultMembership"
  | "juniorMembership"
  | "creditPack"
  | "lessonPack"
  | "membersPass";

export interface DemoSessionOverride {
  readonly title?: string;
  readonly description?: string;
  readonly priceMinor?: number;
}

export interface DemoClubProfile {
  readonly timezone: string;
  readonly venue: DemoVenueProfile;
  /**
   * The club's public coaches (one or two), in the order of the sample
   * roster's coaches. A sample coach without one here stays on the roster
   * for the sample clinics and gets no public profile.
   */
  readonly coaches: readonly [DemoCoachProfile, ...DemoCoachProfile[]];
  /** Give the coaches public profiles on the club's own pages. */
  readonly coachProfiles: boolean;
  /** The bookable private lesson the coaches offer (with coach profiles). */
  readonly privateLesson: DemoProductProfile & {
    readonly minutes: number;
    /** Players in one lesson (a small-group lesson above one). */
    readonly capacity: number;
  };
  readonly products: Readonly<Record<DemoProductKey, DemoProductProfile>>;
  /** Junior membership and the junior academy. */
  readonly juniors: boolean;
  /** Clinics and open play, by the sample club's title. */
  readonly sessions: Readonly<Record<string, DemoSessionOverride>>;
  /** Leagues, tournaments and other names, by the sample club's name. */
  readonly names: Readonly<Record<string, string>>;
}

export const harborSandsProfile: DemoClubProfile = {
  timezone: DEMO_TIMEZONE,
  venue: {
    name: "Harbor Sands Courts",
    description:
      "Six lit sand courts a block from the pier, with a shaded deck and rental balls.",
    environment: "outdoor",
    amenities: ["Lights", "Showers", "Ball rental", "Shade deck"],
    addressLine1: "1550 Ocean Front Walk",
    locality: "Santa Monica",
    administrativeArea: "CA",
    postalCode: "90401",
    countryCode: "US",
    latitude: 34.0083,
    longitude: -118.4988,
    courts: 6,
    rateMinor: 4_000,
    memberRateMinor: 3_000,
    rateUnitMinutes: 60,
    durationsMinutes: [60, 90, 120],
    opensAtHour: 7,
    closesAtHour: 22,
  },
  coaches: [
    { given: "Maya", family: "Torres" },
    { given: "Daniel", family: "Kim" },
  ],
  coachProfiles: false,
  privateLesson: {
    title: "Private lesson",
    shortSummary: "One-on-one coaching on the sand with a club coach.",
    priceMinor: 9_500,
    minutes: 60,
    capacity: 1,
  },
  products: {
    adultMembership: {
      title: "Club membership",
      shortSummary:
        "Member court rates, two clinic credits a month and priority booking.",
      priceMinor: 8_900,
    },
    juniorMembership: {
      title: "Junior academy membership",
      shortSummary:
        "For players 6–17: weekly academy sessions at member rates.",
      priceMinor: 5_900,
    },
    creditPack: {
      title: "Ten-credit pack",
      shortSummary: "Ten credits for clinics, open play and court time.",
      priceMinor: 25_000,
    },
    lessonPack: {
      title: "Five-lesson pack",
      shortSummary: "Five private-lesson credits with any club coach.",
      priceMinor: 42_500,
    },
    membersPass: {
      title: "Members' four-clinic pass",
      shortSummary: "Four clinic credits at the member price. Members only.",
      priceMinor: 9_600,
    },
  },
  juniors: true,
  sessions: {},
  names: {},
};

const money = z.number().int().min(0).max(1_000_000);
const text = (max: number) => z.string().trim().min(1).max(max);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const productInputSchema = z
  .object({
    title: text(80),
    shortSummary: text(240),
    priceMinor: money,
  })
  .partial();

/** What the person opening a showcase may set (all optional). */
export const demoProfileInputSchema = z
  .object({
    venue: z
      .object({
        name: text(80),
        description: text(400),
        environment: z.enum(["indoor", "outdoor"]),
        amenities: z.array(text(40)).max(12),
        courts: z.number().int().min(2).max(12),
        rateMinor: money,
        memberRateMinor: money,
        rateUnitMinutes: z.number().int().min(15).max(240),
        durationsMinutes: z
          .array(z.number().int().min(30).max(480))
          .min(1)
          .max(6),
        opensAtHour: z.number().int().min(0).max(22),
        closesAtHour: z.number().int().min(1).max(24),
      })
      .partial()
      .optional(),
    coaches: z
      .array(
        z.object({
          given: text(40),
          family: text(40),
          bio: text(600).optional(),
          photoUrl: z
            .string()
            .url()
            .max(600)
            .refine((value) => value.startsWith("https://"))
            .optional(),
          workerClassification: z
            .enum(["1099-contractor", "w2-employee"])
            .optional(),
          availability: z
            .array(
              z
                .object({
                  weekday: z.number().int().min(0).max(6),
                  startsAt: clockTime,
                  endsAt: clockTime,
                })
                .refine((window) => window.startsAt < window.endsAt),
            )
            .max(14)
            .optional(),
        }),
      )
      .min(1)
      .max(2)
      .optional(),
    products: z
      .object({
        adultMembership: productInputSchema,
        juniorMembership: productInputSchema,
        creditPack: productInputSchema,
        lessonPack: productInputSchema,
        membersPass: productInputSchema,
      })
      .partial()
      .optional(),
    privateLesson: z
      .object({
        title: text(80),
        shortSummary: text(240),
        priceMinor: money,
        minutes: z.number().int().min(30).max(180),
        capacity: z.number().int().min(1).max(12),
      })
      .partial()
      .optional(),
    juniors: z.boolean().optional(),
    sessions: z
      .record(
        text(80),
        z.object({
          title: text(80).optional(),
          description: text(240).optional(),
          priceMinor: money.optional(),
        }),
      )
      .optional(),
    names: z.record(text(80), text(80)).optional(),
  })
  .strict();

export type DemoProfileInput = z.infer<typeof demoProfileInputSchema>;

/** The profile with `input` laid over `base`. */
export function applyDemoProfileInput(
  base: DemoClubProfile,
  input: DemoProfileInput | undefined,
): DemoClubProfile {
  if (!input) return base;
  const products = { ...base.products };
  for (const [key, value] of Object.entries(input.products ?? {})) {
    const productKey = key as DemoProductKey;
    products[productKey] = { ...products[productKey], ...value };
  }
  return {
    ...base,
    venue: { ...base.venue, ...input.venue },
    coaches: input.coaches
      ? [input.coaches[0]!, ...input.coaches.slice(1)]
      : base.coaches,
    products,
    privateLesson: { ...base.privateLesson, ...input.privateLesson },
    juniors: input.juniors ?? base.juniors,
    sessions: { ...base.sessions, ...input.sessions },
    names: { ...base.names, ...input.names },
  };
}

/** A name from the sample club, as this club calls it. */
export function profileName(profile: DemoClubProfile, name: string): string {
  return profile.names[name] ?? name;
}

/** A sample clinic or open-play session, as this club runs it. */
export function profileSession<
  T extends { title: string; description: string; priceMinor: number },
>(profile: DemoClubProfile, session: T): T {
  const override = profile.sessions[session.title];
  return override ? { ...session, ...override } : session;
}

/**
 * The coach who teaches a sample private lesson, as this club's coach: the
 * club's own coach at that place, or its first when it has only one.
 */
export function profileCoachName(
  profile: DemoClubProfile,
  index: 0 | 1,
): string {
  const coach = profile.coaches[index] ?? profile.coaches[0];
  return `${coach.given} ${coach.family}`;
}
