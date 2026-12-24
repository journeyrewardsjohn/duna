/**
 * Central map of every Duna HQ path, in the information architecture of
 * docs/design/tideline-4.1.1/ia-hq.md (work package S2; the old-to-new table
 * is docs/plan/s2-route-map.md).
 *
 * Each template mirrors a `page.tsx` under apps/hq/app exactly: `[param]` is a
 * dynamic segment and `[[...param]]` an optional catch-all. `hq-routes.test.ts`
 * fails if a template stops matching a real page, if a page is missing from the
 * map, or if a module slug is no longer served, so the map cannot rot.
 *
 * New code builds HQ addresses with `hqHref(...)` instead of string literals.
 */
export const hqRoutes = {
  // Run the day.
  home: "/",
  inbox: "/inbox",
  inboxCreate: "/inbox/create",
  ask: "/ask/[[...conversation]]",
  /** Old address, retired by the IA (its cards have homes): opens Offerings. */
  activities: "/activities",

  /** Schedule (H-SCHEDULE): the club calendar, its filters in the query string. */
  schedule: "/schedule",
  /** The front desk's scan station (CHECKIN): scan a pass, check someone in. */
  scheduleCheckIn: "/schedule/check-in",

  // People and play.
  /** People (H-PEOPLE): the list, adding, importing, merging, each person. */
  people: "/people",
  /** Add a person (the old "Invite a person" address). */
  memberInvite: "/people/invite",
  peopleImport: "/people/import",
  peopleMerge: "/people/merge",
  /** The fields a club adds to its player profiles. */
  peopleFields: "/people/fields",
  member: "/people/[personId]",
  memberMemberships: "/people/[personId]/memberships",
  memberBookings: "/people/[personId]/bookings",
  memberPayments: "/people/[personId]/payments",
  memberFamily: "/people/[personId]/family",
  memberDocuments: "/people/[personId]/documents",
  memberNotes: "/people/[personId]/notes",
  /** The club's own page about this player. */
  memberClubProfile: "/people/[personId]/club-profile",
  memberHealth: "/people/[personId]/health",
  /** Recruiting (docs/product/recruiting.md): a club's board, or a college's players. */
  recruiting: "/recruiting",
  recruitingPlayer: "/recruiting/players/[personId]",
  recruitingTrips: "/recruiting/trips",
  recruitingRules: "/recruiting/rules",
  recruitingAccount: "/recruiting/account",
  /** Team (H-TEAM): the roster, coverage, pay, and each member as an object. */
  team: "/team",
  teamInvite: "/team/invite",
  teamCoverage: "/team/coverage",
  teamPay: "/team/pay",
  teamPayRun: "/team/pay/[payRunId]",
  teamMember: "/team/[personId]",
  teamMemberAvailability: "/team/[personId]/availability",
  teamMemberSessions: "/team/[personId]/sessions",
  teamMemberPay: "/team/[personId]/pay",
  teamMemberAccess: "/team/[personId]/access",
  /** Training (H-TRAIN): Programs, Practice plans, Drill library. Opens on Programs. */
  training: "/training",
  trainingProgramCreate: "/training/programs/create",
  trainingProgram: "/training/programs/[programId]",
  trainingProgramCalendar: "/training/programs/[programId]/calendar",
  trainingProgramAthletes: "/training/programs/[programId]/athletes",
  /** Tryouts (TEAMS-HQ): sessions, sign-ups, attendance, coach scores and notes. */
  trainingProgramTryouts: "/training/programs/[programId]/tryouts",
  /** The team builder (TEAMS-HQ): draft, publish, and changes after publishing. */
  trainingProgramTeams: "/training/programs/[programId]/teams",
  trainingProgramPlans: "/training/programs/[programId]/plans",
  trainingProgramSettings: "/training/programs/[programId]/settings",
  /** One practice or event: coaches, plan or focus, cancel, after practice. */
  /** The club's standing teams, with or without a program (CLUB-TEAMS). */
  clubTeams: "/training/teams",
  clubTeamsImport: "/training/teams/import",
  clubTeam: "/training/teams/[teamId]",
  trainingPractice: "/training/practices/[eventId]",
  trainingPracticePlans: "/training/practice-plans",
  trainingPracticePlanCreate: "/training/practice-plans/create",
  trainingPracticePlan: "/training/practice-plans/[planId]",
  trainingPracticePlanPrint: "/training/practice-plans/[planId]/print",
  trainingDrills: "/training/drills",
  trainingDrillCreate: "/training/drills/create",
  /** Old advanced editor address: opens New drill (the drill editor). */
  trainingDrillCreateAdvanced: "/training/drills/create/advanced",
  /**
   * Old addresses of the classic Drill Studio and its court editor, which
   * the drill editor (H-DRILL) replaced: both open New drill.
   */
  trainingDrillClassic: "/training/drills/classic",
  trainingDrillClassicAdvanced: "/training/drills/classic/advanced",
  trainingDrill: "/training/drills/[drillId]",
  trainingDrillEdit: "/training/drills/[drillId]/edit",
  /** A drill's steps on a printable sheet (replaces the AI storyboard image). */
  trainingDrillPrint: "/training/drills/[drillId]/print",
  /** Old address: opens Training › Programs. */
  programs: "/programs",
  /** Events (H-EVENTS): live, upcoming, past and drafts; `?type=` filters. */
  events: "/events",
  /** The event studio (create and full edit), not rebuilt yet. */
  eventCreate: "/events/create",
  event: "/events/[sessionId]",
  eventEntries: "/events/[sessionId]/entries",
  eventDesk: "/events/[sessionId]/desk",
  eventSchedule: "/events/[sessionId]/schedule",
  eventBrackets: "/events/[sessionId]/brackets",
  eventMoney: "/events/[sessionId]/money",
  eventNotes: "/events/[sessionId]/notes",
  eventSettings: "/events/[sessionId]/settings",
  /** A division's advanced controls (draw, format, pool swaps), not rebuilt yet. */
  eventDivision: "/events/[sessionId]/divisions/[divisionId]",
  /** Opens the booking in Schedule's side panel (the old operations page). */
  eventCourtBooking: "/events/court-bookings/[activityId]",
  eventMatch: "/events/matches/[activityId]",
  /** Old type pages: redirect to the Events list's `?type=` filter. */
  eventType: "/events/types/[eventType]",
  /** League seasons (docs/product/leagues.md): a season's lifecycle, schedule, results. */
  leagues: "/events/leagues",
  leagueCreate: "/events/leagues/create",
  league: "/events/leagues/[seasonId]",
  /** Offerings (H-OFFER): every offering as an object, filtered in-page by kind. */
  offerings: "/offerings",
  offeringCreate: "/offerings/create",
  /** Sessions that need players this week, and coaches' requests to cancel. */
  offeringsAtRisk: "/offerings/at-risk",
  /** The club's booking rule every offering inherits, and rules to review. */
  offeringsSettings: "/offerings/settings",
  offering: "/offerings/[itemId]",
  offeringSchedule: "/offerings/[itemId]/schedule",
  offeringPrice: "/offerings/[itemId]/price",
  offeringGroupSize: "/offerings/[itemId]/group-size",
  offeringPeople: "/offerings/[itemId]/people",
  offeringSettings: "/offerings/[itemId]/settings",
  /** Old builder address: opens the offering. */
  offeringBuilder: "/offerings/[itemId]/builder",
  /** Old "draft saved" address: opens the offering. */
  offeringDraftReady: "/offerings/[itemId]/draft-ready",
  /** Old type pages: the list filtered by kind (`/offerings?kind=…`). */
  offeringType: "/offerings/types/[productType]",

  // Money and setup.
  money: "/money",
  moneyTransactions: "/money/transactions",
  moneyTransaction: "/money/transactions/[transactionId]",
  moneyPayouts: "/money/payouts",
  moneyPayout: "/money/payouts/[payoutId]",
  /** The old "Configure money" address; it opens Duna Pay setup. */
  moneySetup: "/money/setup",
  moneyRefundPolicies: "/money/refund-policies",
  moneyDisputes: "/money/disputes",
  moneyDispute: "/money/disputes/[disputeId]",
  moneyHolds: "/money/holds",
  moneyTax: "/money/tax",
  /** Duna Pay setup (H10); the backend's publish gate links to these. */
  moneyDunaPay: "/money/duna-pay",
  moneyDunaPayBusiness: "/money/duna-pay/business",
  moneyDunaPayVerify: "/money/duna-pay/verify",
  moneyDunaPayPayouts: "/money/duna-pay/payouts",

  /** Reports (H-REPORTS): the club's answers for a period (`?period=`). */
  reports: "/reports",
  /** The rows behind one report's number (activity, filling, new-people, slipping, earnings). */
  reportsDetail: "/reports/[report]",
  setup: "/setup",
  setupStart: "/setup/start",
  /** A college or university sets its recruiting account up. */
  setupStartCollege: "/setup/start/college",
  setupStartComplete: "/setup/start/complete",
  setupIdentity: "/setup/identity",
  setupReview: "/setup/review",
  places: "/setup/places",
  placeCreate: "/setup/places/create",
  place: "/setup/places/[venueId]",
  placeLayout: "/setup/places/[venueId]/layout",
  placeDetails: "/setup/places/[venueId]/details",
  placeCourtCreate: "/setup/places/[venueId]/courts/create",
  placeCourt: "/setup/places/[venueId]/courts/[courtId]",
  /** Duna Pay (Stripe Connect) return and refresh address; never rename. */
  stripeReturn: "/stripe/return",

  // Grow.
  website: "/website",
  /** Sign-in for the on-site editor: checks the role, then returns to the club's site. */
  websiteOnSite: "/website/on-site",
  /** What a club's own site frames for `?preview=<code>`: that version, with Ask Duna. */
  siteEditor: "/site-editor/[code]",
  /** Marketing (H-MARKETING): campaigns; audiences and promo codes are its tabs. */
  marketing: "/marketing",
  /** Write, review and confirm a campaign (`?audience=`, `?from=` a draft). */
  marketingCreate: "/marketing/create",
  /** One campaign: its open review, or each person's delivery. */
  marketingCampaign: "/marketing/campaigns/[campaignId]",
  marketingAudiences: "/marketing/audiences",
  marketingAudienceCreate: "/marketing/audiences/create",
  marketingAudience: "/marketing/audiences/[audienceId]",
  marketingPromoCodes: "/marketing/promo-codes",
  /** A new promo code, or a new version of one (`?revise=<id>`). */
  marketingPromoCodeCreate: "/marketing/promo-codes/create",

  // Account menu.
  /** Settings (H-SETTINGS): the overview of every club setting and where it lives. */
  settings: "/settings",
  /** What Duna costs the club; payments readers only (`?billing=` on return). */
  settingsPlan: "/settings/plan",
  /** Time zone, legal name and address. */
  settingsBusiness: "/settings/business",
  /** The waiver library. */
  settingsWaivers: "/settings/waivers",
  /** Club website sign-in (CONNECT): the website origins allowed to receive Duna sign-in. */
  settingsSites: "/settings/sites",
  /** Add a waiver, or a new version of one (`?revise=<id>`). */
  settingsWaiverNew: "/settings/waivers/new",
  account: "/account",
  /** A demo club's sample people: open duna.coach as one, or preview them. */
  demoViewAs: "/demo/view-as",

  // Duna Admin. Every page is on the design system (`app/(next)/admin`).
  admin: "/admin",
  adminOrganizations: "/admin/organizations",
  adminTrust: "/admin/trust",
  adminRatings: "/admin/ratings",
  /** Change or void a match result, with the Duna Rating effect (Super Admin). */
  adminMatchResults: "/admin/match-results",
  adminPayments: "/admin/payments",
  adminAudit: "/admin/audit",
  adminHealth: "/admin/health",
  adminAskDuna: "/admin/ask-duna",
  adminMessagingSafety: "/admin/messaging-safety",
  adminOrganization: "/admin/organizations/[organizationId]",
  adminSupport: "/admin/support",
  /** The services a pasted live-stream link may come from (Super Admin). */
  adminStreamServices: "/admin/stream-services",
  /** The video generation service's pasted connection (Super Admin). */
  adminVideoService: "/admin/video-service",
  adminVideo: "/admin/video",
  adminFlags: "/admin/flags",
  adminPeople: "/admin/people",
  adminRecruiting: "/admin/recruiting",
  adminSandData: "/admin/sand-data",
  adminProTour: "/admin/pro-tour",
  adminPlayerIntelligence: "/admin/player-intelligence",
  adminPlayerMapping: "/admin/player-mapping",
  /** Redirects to Player mapping's merge section. */
  adminProfileMerge: "/admin/profile-merge",
  adminRatingsLab: "/admin/ratings-lab",
  adminPredictions: "/admin/predictions",
  adminVision: "/admin/vision",
} as const;

/** League seasons live under Events. */
export const hqLeaguesPath = "/events/leagues";

export type HqRouteName = keyof typeof hqRoutes;
export type HqRouteTemplate = (typeof hqRoutes)[HqRouteName];

/**
 * Development-only HQ surfaces, deliberately absent from the product map above.
 * `/tideline` is the Tideline component gallery: it exists only when HQ runs
 * with TIDELINE_GALLERY=1, and apps/hq/proxy.ts answers it with a 404 otherwise.
 */
export const hqDevOnlyRoutePrefixes = ["/tideline"] as const;
export type HqDevOnlyRoutePrefix = (typeof hqDevOnlyRoutePrefixes)[number];

/** True for a path or page template inside a development-only surface. */
export function isHqDevOnlyRoute(path: string): boolean {
  return hqDevOnlyRoutePrefixes.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

type PathSegments<T extends string> = T extends `/${infer Head}/${infer Rest}`
  ? Head | PathSegments<`/${Rest}`>
  : T extends `/${infer Last}`
    ? Last
    : never;

type RequiredParam<S> = S extends `[[...${string}]]`
  ? never
  : S extends `[${infer Name}]`
    ? Name
    : never;

type OptionalParam<S> = S extends `[[...${infer Name}]]` ? Name : never;

export type HqRouteParams<T extends string> = {
  readonly [K in RequiredParam<PathSegments<T>>]: string;
} & {
  readonly [K in OptionalParam<PathSegments<T>>]?: string | readonly string[];
};

type HqHrefArgs<T extends string> = [RequiredParam<PathSegments<T>>] extends [
  never,
]
  ? [params?: HqRouteParams<T>]
  : [params: HqRouteParams<T>];

/** Build a concrete HQ path from a named template, encoding every segment. */
export function hqHref<N extends HqRouteName>(
  name: N,
  ...[params]: HqHrefArgs<(typeof hqRoutes)[N]>
): string {
  return fillHqTemplate(
    hqRoutes[name],
    (params ?? {}) as Readonly<
      Record<string, string | readonly string[] | undefined>
    >,
  );
}

export function fillHqTemplate(
  template: string,
  params: Readonly<Record<string, string | readonly string[] | undefined>>,
): string {
  const segments = template
    .split("/")
    .filter(Boolean)
    .flatMap((segment) => {
      const catchAll = segment.match(/^\[\[\.\.\.(.+)\]\]$/);
      if (catchAll) {
        const value = params[catchAll[1]!];
        const parts = value === undefined ? [] : [value].flat();
        return parts.map((part) => encodeURIComponent(part));
      }
      const dynamic = segment.match(/^\[(.+)\]$/);
      if (dynamic) {
        const value = params[dynamic[1]!];
        if (typeof value !== "string" || value.length === 0) {
          throw new TypeError(
            `HQ route ${template} needs a "${dynamic[1]}" parameter.`,
          );
        }
        return [encodeURIComponent(value)];
      }
      return [segment];
    });
  return `/${segments.join("/")}`;
}
