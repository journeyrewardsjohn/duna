/**
 * Sample Health data for preview builds (no account, no Apple Health read).
 * One player, ninety days, and a variant for each state the screen has, so
 * every state can be opened on a simulator:
 *
 *   duna://dev/shell?tab=improve&route=health&step=<variant>
 *
 * Variants: `fresh` (the default), `not-connected`, `declined`, `importing`,
 * `learning`, `no-data`, `paused`, `request`, `consent`, `checked-in`.
 * Append `+<points>` to open scrolled ("fresh+900"). Nothing here is a real
 * person's data.
 */
import type {
  HealthDashboard,
  HealthGuardianOverview,
  HealthPolicyEligibility,
} from "@duna/api";
import { dayIn, type ImportStatus, type PlanBooking } from "./health-model";

export type PreviewVariant =
  | "fresh"
  | "not-connected"
  | "declined"
  | "importing"
  | "learning"
  | "no-data"
  | "paused"
  | "request"
  | "consent"
  | "checked-in";

const VARIANTS: readonly PreviewVariant[] = [
  "fresh",
  "not-connected",
  "declined",
  "importing",
  "learning",
  "no-data",
  "paused",
  "request",
  "consent",
  "checked-in",
];

export function previewVariant(step: string | undefined): PreviewVariant {
  return VARIANTS.find((variant) => variant === step) ?? "fresh";
}

const PERSON = "41a181e8-8103-49f4-bdeb-a71e693295f2";
const COACH = "41a181e8-8103-49f4-bdeb-a71e693295f3";
const GRANT = "41a181e8-8103-49f4-bdeb-a71e693295f4";
const JUNIOR = "41a181e8-8103-49f4-bdeb-a71e693295f7";
const JUNIOR_GRANT = "41a181e8-8103-49f4-bdeb-a71e693295f8";
const POLICY = "duna-health-v1";
const DAY = 86_400_000;
const WATCH = { name: "Apple Watch", bundleIdentifier: "com.apple.health" };

/** A steady wave with a little texture: the same every run. */
function wave(index: number, base: number, swing: number, seed: number) {
  const slow = Math.sin((index + seed) / 6.5);
  const quick = Math.sin((index + seed * 3) * 1.7);
  return base + slow * swing * 0.6 + quick * swing * 0.4;
}

function series(
  now: number,
  timeZone: string,
  days: number,
  make: (index: number) => number,
  band: readonly [number, number],
  digits: number,
  last?: number,
) {
  const scale = 10 ** digits;
  return Array.from({ length: days }, (_, index) => {
    const age = days - 1 - index;
    const raw = age === 0 && last !== undefined ? last : make(index);
    const value = Math.round(raw * scale) / scale;
    return {
      date: dayIn(now - age * DAY, timeZone),
      value,
      typicalLow: band[0],
      typicalHigh: band[1],
      ...(value < band[0]
        ? { anomaly: "low" as const }
        : value > band[1]
          ? { anomaly: "high" as const }
          : {}),
    };
  });
}

function average(points: readonly { readonly value: number }[]): number {
  return (
    Math.round(
      (points.reduce((sum, point) => sum + point.value, 0) / points.length) *
        10,
    ) / 10
  );
}

const CITATIONS: HealthDashboard["intelligence"]["citations"] = [
  {
    id: "plews-2013-hrv",
    section: "hrv",
    title: "Evaluating training adaptation with heart-rate measures",
    authors: "Plews et al.",
    year: 2013,
    url: "https://pubmed.ncbi.nlm.nih.gov/23479420/",
    takeaway:
      "Rolling HRV and resting-heart-rate trends carry more context than one isolated reading.",
  },
  {
    id: "roberts-2024-sleep",
    section: "sleep",
    title: "Consumer sleep trackers compared with polysomnography",
    authors: "Roberts et al.",
    year: 2024,
    url: "https://pubmed.ncbi.nlm.nih.gov/39460013/",
    takeaway:
      "Wearable sleep-wake estimates can be useful, but stage accuracy varies.",
    caveat: "Duna labels stages as wearable estimates, not clinical staging.",
  },
  {
    id: "dugan-2022-beach-load",
    section: "strain",
    title: "Session RPE training load in Division I beach volleyball",
    authors: "Dugan et al.",
    year: 2022,
    url: "https://pubmed.ncbi.nlm.nih.gov/35916748/",
    takeaway:
      "Session effort was a practical load measure in collegiate beach volleyball.",
  },
];

/** A day that went well (`good`) or a short night with heart rate up. */
function dashboardFor(
  now: number,
  timeZone: string,
  tone: "good" | "tired",
  asOfDaysAgo = 0,
): HealthDashboard {
  const at = now - asOfDaysAgo * DAY;
  const today = dayIn(at, timeZone);
  const good = tone === "good";
  const sleepHours = good ? 7.7 : 5.9;
  const resting = good ? 54 : 61;
  const hrv = good ? 58 : 44;
  const score = good ? 8.4 : 5.6;
  const iso = (age: number, hour: number) => {
    const date = new Date(at - age * DAY);
    date.setHours(hour, 0, 0, 0);
    return date.toISOString();
  };
  const readiness = series(
    at,
    timeZone,
    90,
    (index) => wave(index, 7.4, 1.3, 2),
    [6.8, 8.2],
    1,
    score,
  );
  const hrvPoints = series(
    at,
    timeZone,
    90,
    (index) => wave(index, 53, 8, 5),
    [48, 57],
    0,
    hrv,
  );
  const sleepPoints = series(
    at,
    timeZone,
    90,
    (index) => wave(index, 7.3, 1.1, 9),
    [6.8, 7.9],
    1,
    sleepHours,
  );
  const restingPoints = series(
    at,
    timeZone,
    90,
    (index) => wave(index, 56, 4, 13),
    [53, 58],
    0,
    resting,
  );
  const strainPoints = series(
    at,
    timeZone,
    90,
    (index) => wave(index, 5.6, 2.4, 17),
    [4.2, 7.1],
    1,
    6.7,
  );
  const daily = Array.from({ length: 14 }, (_, age) => ({
    date: dayIn(at - age * DAY, timeZone),
    sleepHours: sleepPoints[89 - age]!.value,
    restingHeartRate: restingPoints[89 - age]!.value,
    heartRateVariabilityMs: hrvPoints[89 - age]!.value,
    activeEnergyKcal: Math.round(wave(age, 620, 240, 21)),
    steps: Math.round(wave(age, 9_400, 3_600, 4)),
    ...(age === 0 ? { weightKilograms: 66.4 } : {}),
  }));
  return {
    subject: { id: PERSON, displayName: "Maya Rivera" },
    access: {
      owner: true,
      categories: ["heart", "recovery", "activity", "body"],
      scopes: ["summary", "timeline", "video-overlay"],
    },
    connection: {
      provider: "apple-health",
      status: "active",
      enabledCategories: ["heart", "recovery", "activity", "body"],
      consentVersion: POLICY,
      timezone: timeZone,
      lastSyncedAt: new Date(at - 12 * 60_000).toISOString(),
      importedSampleCount: 48_216,
      earliestSampleAt: new Date(at - 410 * DAY).toISOString(),
    },
    summary: {
      latestHeartRate: 92,
      restingHeartRate: resting,
      heartRateVariabilityMs: hrv,
      lastSleepHours: sleepHours,
      sevenDayActiveEnergyKcal: 4_182,
      weightKilograms: 66.4,
    },
    daily,
    timeline: [
      {
        id: "41a181e8-8103-49f4-bdeb-a71e69329501",
        metric: "heart-rate",
        category: "heart",
        kind: "quantity",
        startedAt: iso(0, 10),
        endedAt: iso(0, 10),
        value: 92,
        unit: "count/min",
        source: WATCH,
      },
      {
        id: "41a181e8-8103-49f4-bdeb-a71e69329502",
        metric: "heart-rate-variability",
        category: "heart",
        kind: "quantity",
        startedAt: iso(0, 7),
        endedAt: iso(0, 7),
        value: hrv,
        unit: "ms",
        source: WATCH,
      },
      {
        id: "41a181e8-8103-49f4-bdeb-a71e69329503",
        metric: "resting-heart-rate",
        category: "heart",
        kind: "quantity",
        startedAt: iso(0, 7),
        endedAt: iso(0, 7),
        value: resting,
        unit: "count/min",
        source: WATCH,
      },
      {
        id: "41a181e8-8103-49f4-bdeb-a71e69329504",
        metric: "sleep",
        category: "recovery",
        kind: "category",
        startedAt: new Date(
          Date.parse(iso(0, 7)) - sleepHours * 3_600_000,
        ).toISOString(),
        endedAt: iso(0, 7),
        categoryValue: "asleep-core",
        source: WATCH,
      },
      {
        id: "41a181e8-8103-49f4-bdeb-a71e69329505",
        metric: "active-energy",
        category: "activity",
        kind: "quantity",
        startedAt: iso(1, 18),
        endedAt: iso(1, 19),
        value: 814,
        unit: "kcal",
        source: WATCH,
      },
      {
        id: "41a181e8-8103-49f4-bdeb-a71e69329506",
        metric: "weight",
        category: "body",
        kind: "quantity",
        startedAt: iso(2, 8),
        endedAt: iso(2, 8),
        value: 66.4,
        unit: "kg",
        source: { name: "Health", bundleIdentifier: "com.apple.Health" },
      },
    ],
    matches: [
      {
        matchId: "41a181e8-8103-49f4-bdeb-a71e69329510",
        label: "Rivera / Park vs Lee / Santos",
        occurredAt: iso(2, 14),
        result: "won",
        sleepHours: 8.1,
        activeEnergyKcalBefore: 286,
        restingHeartRate: 53,
        heartRateVariabilityMs: 62,
        averageMatchHeartRate: 146,
      },
      {
        matchId: "41a181e8-8103-49f4-bdeb-a71e69329511",
        label: "Rivera / Park vs Kim / Evans",
        occurredAt: iso(8, 12),
        result: "lost",
        sleepHours: 5.8,
        activeEnergyKcalBefore: 710,
        restingHeartRate: 61,
        heartRateVariabilityMs: 43,
        averageMatchHeartRate: 158,
      },
    ],
    correlations: [
      {
        metric: "sleep-hours",
        coefficient: 0.46,
        sampleSize: 8,
        interpretation:
          "Your sleep was associated with more wins in this 8-match sample. This is an association, not a cause or medical conclusion.",
      },
    ],
    intelligence: {
      generatedAt: new Date(at).toISOString(),
      modelVersion: "duna-readiness-personal-v1.0.0",
      analysisWindowDays: 90,
      sourceNote:
        "Duna compares encrypted HealthKit signals with your own recent history. Raw Health data is not sent to a generative-AI provider.",
      readiness: {
        date: today,
        score,
        label: good ? "primed" : "recovery-favored",
        confidence: "high",
        dataDays: 62,
        summary: good
          ? "Your HRV balance is supporting you, sleep continuity is inside your usual range, and yesterday's load was meaningful without being unusual for you."
          : "A short night and a resting heart rate above your usual range are both pulling today's number down. Your recent load is typical for you.",
        recommendation: good
          ? "Experiment: keep today's warm-up easy for ten minutes and note whether your energy catches up before adding intensity."
          : "Experiment: swap one hard block for skill work today and see how tomorrow's number responds.",
        factors: [
          {
            id: "hrv-balance",
            label: "HRV balance",
            score: good ? 8.8 : 4.9,
            weight: 0.3,
            status: good ? "supporting" : "watch",
            summary: good
              ? "Your seven-day SDNN median is 9% above your prior baseline."
              : "Your seven-day SDNN median is 11% below your prior baseline.",
            referenceIds: ["plews-2013-hrv"],
          },
          {
            id: "sleep-quality",
            label: "Sleep continuity",
            score: good ? 7.9 : 4.2,
            weight: 0.3,
            status: good ? "supporting" : "watch",
            summary: good
              ? "7.7 hours asleep with timing close to your usual window."
              : "5.9 hours asleep, shorter than your usual range.",
            referenceIds: ["roberts-2024-sleep"],
          },
          {
            id: "resting-heart-rate",
            label: "Resting heart rate",
            score: good ? 8.1 : 4.6,
            weight: 0.15,
            status: good ? "supporting" : "watch",
            summary: good
              ? "54 bpm versus your 56 bpm recent baseline."
              : "61 bpm versus your 56 bpm recent baseline.",
            referenceIds: ["plews-2013-hrv"],
          },
          {
            id: "strain-balance",
            label: "Recent load",
            score: 6.8,
            weight: 0.15,
            status: "typical",
            summary: "Your three-day load is 106% of your prior daily average.",
            referenceIds: ["dugan-2022-beach-load"],
          },
          {
            id: "self-report",
            label: "How you feel",
            score: 7.5,
            weight: 0.1,
            status: "typical",
            summary: "Energy 4/5 · stress 2/5 · soreness 3/5.",
            referenceIds: [],
          },
        ],
      },
      sleep: {
        date: today,
        durationHours: sleepHours,
        awakeMinutes: good ? 31 : 48,
        coreMinutes: good ? 253 : 204,
        deepMinutes: good ? 82 : 58,
        remMinutes: good ? 96 : 62,
        efficiencyPercent: good ? 93 : 86,
        interruptions: good ? 3 : 6,
        regularityMinutes: good ? 18 : 54,
        label: good ? "restorative" : "restless",
        summary: good
          ? "7.7 hours asleep with timing close to your usual window."
          : "5.9 hours asleep, later to bed than your usual window.",
        estimateNote:
          "Apple Watch estimated these stages. Duna uses their trend, not clinical sleep staging.",
        referenceIds: ["roberts-2024-sleep"],
      },
      strain: {
        date: today,
        score: 6.7,
        label: "high",
        load: 328,
        recentThreeDayAverage: 281,
        baselineTwentyEightDayAverage: 265,
        source: "heart-rate",
        summary:
          "High for you, based on workout heart rate. Duna does not turn this into an injury-risk prediction.",
        referenceIds: ["dugan-2022-beach-load"],
      },
      trends: [
        {
          metric: "readiness",
          label: "Readiness",
          unit: "score",
          description: "Your score with a personal typical band.",
          average: average(readiness),
          latest: score,
          typicalLow: 6.8,
          typicalHigh: 8.2,
          points: readiness,
          referenceIds: ["plews-2013-hrv"],
        },
        {
          metric: "hrv-sdnn",
          label: "HRV balance",
          unit: "ms SDNN",
          description: "Daily median versus your personal range.",
          average: average(hrvPoints),
          latest: hrv,
          typicalLow: 48,
          typicalHigh: 57,
          points: hrvPoints,
          referenceIds: ["plews-2013-hrv"],
        },
        {
          metric: "resting-heart-rate",
          label: "Resting heart rate",
          unit: "bpm",
          description: "Daily resting value versus your personal range.",
          average: average(restingPoints),
          latest: resting,
          typicalLow: 53,
          typicalHigh: 58,
          points: restingPoints,
          referenceIds: ["plews-2013-hrv"],
        },
        {
          metric: "sleep-duration",
          label: "Sleep duration",
          unit: "hours",
          description: "Compared with your history, not a fixed target.",
          average: average(sleepPoints),
          latest: sleepHours,
          typicalLow: 6.8,
          typicalHigh: 7.9,
          points: sleepPoints,
          referenceIds: ["roberts-2024-sleep"],
        },
        {
          metric: "strain",
          label: "Duna Strain",
          unit: "score",
          description: "Daily load versus your personal range.",
          average: average(strainPoints),
          latest: 6.7,
          typicalLow: 4.2,
          typicalHigh: 7.1,
          points: strainPoints,
          referenceIds: ["dugan-2022-beach-load"],
        },
      ],
      citations: CITATIONS,
    },
    grants: [
      {
        id: GRANT,
        audience: {
          id: `coach:${COACH}`,
          kind: "coach",
          label: "Coach Lena Ortiz",
          detail: "Coach · @lenaortiz",
          personId: COACH,
        },
        categories: ["heart", "recovery"],
        scopes: ["summary", "timeline"],
        expiresAt: new Date(now + 72 * DAY).toISOString(),
        createdAt: new Date(now - 18 * DAY).toISOString(),
      },
    ],
    candidates: [
      {
        id: `coach:${COACH}`,
        kind: "coach",
        label: "Coach Lena Ortiz",
        detail: "Coach · @lenaortiz",
        personId: COACH,
      },
      {
        id: "player:41a181e8-8103-49f4-bdeb-a71e693295f5",
        kind: "player",
        label: "Theo Park",
        detail: "Duna player · @theopark",
        personId: "41a181e8-8103-49f4-bdeb-a71e693295f5",
      },
      {
        id: "organization:41a181e8-8103-49f4-bdeb-a71e693295f6",
        kind: "organization",
        label: "South Beach Volleyball Club",
        detail: "Authorized owner, manager, and coach staff",
        organizationId: "41a181e8-8103-49f4-bdeb-a71e693295f6",
      },
    ],
    disclaimer:
      "Duna shows descriptive performance context, not medical advice or a diagnosis. Correlations describe this player's available sample and do not establish cause.",
  };
}

/** A dashboard with no connection and nothing read. */
function emptyDashboard(now: number, timeZone: string): HealthDashboard {
  const full = dashboardFor(now, timeZone, "good");
  return {
    ...full,
    connection: undefined,
    summary: {},
    daily: [],
    timeline: [],
    matches: [],
    correlations: [],
    grants: [],
    latestCheckIn: undefined,
    intelligence: {
      ...full.intelligence,
      readiness: {
        date: dayIn(now, timeZone),
        label: "limited-data",
        confidence: "low",
        dataDays: 0,
        summary: "Duna needs a few days of readings before it can compare.",
        factors: [],
      },
      sleep: undefined,
      strain: {
        date: dayIn(now, timeZone),
        label: "limited-data",
        source: "limited",
        summary: "No workouts to compare yet.",
        referenceIds: [],
      },
      trends: [],
    },
  };
}

function eligibility(
  teen: boolean,
): HealthPolicyEligibility & { readonly hasConnection: boolean } {
  const yes = { allowed: true };
  return {
    policyVersion: POLICY,
    band: teen ? "teen" : "adult",
    minor: teen,
    juniorsEnabled: true,
    storefront: { reported: "USA", allowed: true },
    actions: {
      "view-own": yes,
      "opt-in": yes,
      sync: teen
        ? {
            allowed: false,
            reason: "teen-opt-in-required",
            message: "Turn on Duna Health first.",
          }
        : yes,
      "check-in": yes,
      "create-grant": yes,
      "revoke-grant": yes,
      withdraw: yes,
      disconnect: yes,
    },
    allowedMetrics: [],
    allowedCategories: teen
      ? ["heart", "activity"]
      : ["heart", "recovery", "activity", "body"],
    grantAudiences: ["player", "coach", "organization"],
    maxGrantDays: 90,
    consent: {
      required: teen,
      teenOptedIn: false,
      guardianApproved: false,
      linkedGuardian: true,
    },
    ...(teen
      ? {
          disclosure: {
            policyVersion: POLICY,
            text: "Duna Health reads only heart rate, workouts, active energy and exercise minutes from Apple Health, to show how ready you are to train. Your parent or guardian must also approve. They can see that it is on and who it is shared with, never your numbers. You can turn it off at any time and Duna deletes what it imported.",
          },
        }
      : {}),
    hasConnection: false,
  };
}

function guardianOverview(now: number): HealthGuardianOverview {
  return {
    policyVersion: POLICY,
    approvalDisclosure: {
      policyVersion: POLICY,
      text: "Approving lets your junior connect Apple Health to Duna. You never see their Health values.",
    },
    grantDisclosure: {
      policyVersion: POLICY,
      text: "Approving lets this person see only the categories and views listed, until the date shown.",
    },
    minors: [
      {
        personId: JUNIOR,
        displayName: "Nico Rivera",
        band: "teen",
        eligible: { allowed: true },
        consent: {
          teenOptedIn: true,
          guardianApproved: true,
          approvedByYou: true,
        },
        connection: {
          status: "active",
          enabledCategories: ["heart", "activity"],
          lastSyncedAt: new Date(now - 3 * 3_600_000).toISOString(),
          purgePending: false,
        },
        grants: [
          {
            id: JUNIOR_GRANT,
            audienceKind: "coach",
            audienceLabel: "Coach Lena Ortiz",
            categories: ["heart", "activity"],
            scopes: ["summary"],
            approvalStatus: "pending",
            createdAt: new Date(now - 2 * 3_600_000).toISOString(),
            expiresAt: new Date(now + 30 * DAY).toISOString(),
          },
        ],
      },
    ],
  };
}

export interface PreviewHealth {
  readonly dashboard: HealthDashboard;
  readonly eligibility?: HealthPolicyEligibility & {
    readonly hasConnection: boolean;
  };
  readonly guardianOverview?: HealthGuardianOverview;
  readonly importStatus?: ImportStatus;
  readonly paused?: string;
  /** Local history state: records this phone has processed. */
  readonly records: number;
  readonly historyComplete: boolean;
}

export function previewHealth(
  variant: PreviewVariant,
  now: number,
  timeZone: string,
): PreviewHealth {
  const good = dashboardFor(now, timeZone, "good");
  const connectedEmpty: HealthDashboard = {
    ...emptyDashboard(now, timeZone),
    connection: {
      ...good.connection!,
      importedSampleCount: 0,
      earliestSampleAt: undefined,
      lastSyncedAt: new Date(now - 4 * 60_000).toISOString(),
    },
  };
  switch (variant) {
    case "not-connected":
      return {
        dashboard: emptyDashboard(now, timeZone),
        eligibility: eligibility(false),
        records: 0,
        historyComplete: false,
      };
    case "consent":
      return {
        dashboard: emptyDashboard(now, timeZone),
        eligibility: eligibility(true),
        records: 0,
        historyComplete: false,
      };
    case "declined":
      return { dashboard: connectedEmpty, records: 0, historyComplete: true };
    case "importing":
      return {
        dashboard: connectedEmpty,
        importStatus: {
          phase: "protecting",
          imported: 2_400,
          deleted: 0,
          recordsFound: 2_800,
          pages: 6,
          totalRecordsProcessed: 2_800,
          remainingMetrics: ["heart-rate", "active-energy", "steps"],
        },
        records: 2_800,
        historyComplete: false,
      };
    case "learning": {
      const few = dashboardFor(now, timeZone, "good");
      return {
        dashboard: {
          ...few,
          daily: few.daily.slice(0, 2),
          intelligence: {
            ...few.intelligence,
            readiness: {
              date: dayIn(now, timeZone),
              label: "limited-data",
              confidence: "low",
              dataDays: 2,
              summary:
                "Two days of readings so far. Duna compares you with your own history, so it needs a little more of it.",
              factors: [],
            },
            trends: [],
          },
          matches: [],
          correlations: [],
        },
        records: 1_180,
        historyComplete: false,
      };
    }
    case "no-data":
      return {
        dashboard: {
          ...dashboardFor(now, timeZone, "tired", 1),
          connection: {
            ...good.connection!,
            lastSyncedAt: new Date(now - 26 * 3_600_000).toISOString(),
          },
        },
        records: 48_216,
        historyComplete: true,
      };
    case "paused":
      return {
        dashboard: {
          ...good,
          connection: {
            ...good.connection!,
            lastSyncedAt: new Date(now - 5 * 3_600_000).toISOString(),
          },
        },
        paused:
          "Duna could not reach the secure Health service. Your Apple Health data stayed on this iPhone; check your connection and try again.",
        records: 48_216,
        historyComplete: true,
      };
    case "request":
      return {
        dashboard: good,
        guardianOverview: guardianOverview(now),
        records: 48_216,
        historyComplete: true,
      };
    case "checked-in":
      return {
        dashboard: {
          ...good,
          latestCheckIn: {
            date: dayIn(now, timeZone),
            perceivedRecovery: 4,
            energy: 4,
            stress: 2,
            soreness: 3,
            practiceRpe: 6,
            practiceMinutes: 75,
            updatedAt: new Date(now - 40 * 60_000).toISOString(),
          },
        },
        records: 48_216,
        historyComplete: true,
      };
    default:
      return { dashboard: good, records: 48_216, historyComplete: true };
  }
}

/**
 * A plan for the sample player later today, so the hero can name it. None
 * late in the evening: there is nothing left to be ready for.
 */
export function previewPlan(now: number): readonly PlanBooking[] {
  const start = new Date(now);
  start.setHours(18, 0, 0, 0);
  if (start.getTime() <= now) start.setHours(21, 30, 0, 0);
  if (start.getTime() <= now) return [];
  return [
    {
      id: "preview-plan",
      title: "Sunset doubles",
      kind: "open-play",
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 90 * 60_000).toISOString(),
      status: "confirmed",
    },
  ];
}
