/**
 * Demo fixtures: shared court bookings, join requests and open-match court
 * holds (docs/product/shared-bookings.md). Served when no database is
 * configured (CI, Playwright, layout work). Times are relative to `now`, so
 * the countdowns always read naturally. Writes change this in-memory state
 * only, so a flow can be walked end to end.
 */
import {
  FINAL_REMINDER_MINUTES_BEFORE_DEADLINE,
  LATE_SHARE_WINDOW_DAYS,
  SHARED_BOOKING_DEFAULTS,
  SHARE_DEADLINE_HOURS_AFTER_END,
  formatMoneyMinor,
  formatVenueDateTime,
  normalizeSharedBookingSettings,
  openMatchCourtLine,
  ownerGuaranteeConsentText,
  type SharedBookingSettings,
} from "../shared-bookings";

const TZ = "America/Los_Angeles";
const HOUR = 3_600_000;
const id = (suffix: string) =>
  `5b000000-0000-4000-8000-${suffix.padStart(12, "0")}`;

export const demoSharedIds = {
  ownerBooking: id("a1"),
  playerBooking: id("a2"),
  balanceBooking: id("a3"),
  match: id("b1"),
  requestToDecide: id("c1"),
  ownRequest: id("c2"),
  inviteToken: id("d1"),
} as const;

type ShareState = "paid" | "unpaid" | "paying" | "removed" | "covered";
interface Money {
  readonly amounts: boolean;
  readonly paidState: boolean;
}
const FULL: Money = { amounts: true, paidState: true };

const state = {
  nudged: false,
  removed: new Set<string>(),
  balancePaid: false,
  waived: new Set<string>(),
  votes: new Map<string, "approve" | "decline">(),
  requested: new Set<string>(),
  noticesRead: new Set<string>(),
  settings: { ...SHARED_BOOKING_DEFAULTS } as SharedBookingSettings,
  /** Shared bookings made in the demo court checkout, by booking id. */
  created: new Map<string, DemoCreatedSharedBooking>(),
};

/** A shared booking the demo court checkout just made (no real charge). */
export interface DemoCreatedSharedBooking {
  readonly bookingId: string;
  readonly courtName: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly shareMinor: number;
  readonly totalMinor: number;
  readonly capMinor: number;
  readonly players: readonly string[];
}

/** The participant id of a share in a demo booking (key "1" is the owner). */
export function demoShareParticipantId(bookingId: string, key: string) {
  return id(`e${bookingId.slice(-2)}${key}`);
}

/** Remember a booking from the demo court checkout so its state can be read. */
export function demoAddSharedBooking(created: DemoCreatedSharedBooking): void {
  state.created.set(created.bookingId, created);
}

/** Tests reset the walk-through state. */
export function resetDemoSharedBookings(): void {
  state.nudged = false;
  state.removed.clear();
  state.balancePaid = false;
  state.waived.clear();
  state.votes.clear();
  state.requested.clear();
  state.noticesRead.clear();
  state.settings = { ...SHARED_BOOKING_DEFAULTS };
  state.created.clear();
}

const iso = (now: Date, hours: number) =>
  new Date(now.getTime() + hours * HOUR).toISOString();

function booking(input: {
  readonly now: Date;
  readonly bookingId: string;
  readonly viewerRole: "owner" | "player" | "staff";
  readonly startsInHours: number;
  readonly shares: readonly {
    readonly key: string;
    readonly name: string;
    readonly owner?: boolean;
    readonly viewer?: boolean;
    readonly state: ShareState;
  }[];
  readonly shareMinor: number;
  readonly settlement?: "action-required" | "owed" | "charged" | "waived";
  readonly money: Money;
  /** A booking from the demo court checkout: its own court, times and cap. */
  readonly created?: DemoCreatedSharedBooking;
}) {
  const { now, money } = input;
  const startsAt =
    input.created?.startsAt ??
    new Date(now.getTime() + input.startsInHours * HOUR);
  const endsAt =
    input.created?.endsAt ?? new Date(startsAt.getTime() + 1.5 * HOUR);
  const deadline = new Date(
    endsAt.getTime() + SHARE_DEADLINE_HOURS_AFTER_END * HOUR,
  );
  const shares = input.shares.map((share) => ({
    ...share,
    state: state.removed.has(share.key) ? ("removed" as const) : share.state,
  }));
  const open = shares.filter(
    (share) => !share.owner && ["unpaid", "paying"].includes(share.state),
  );
  const unpaidMinor = open.length * input.shareMinor;
  const totalMinor =
    input.created?.totalMinor ?? shares.length * input.shareMinor;
  const capMinor = input.created?.capMinor ?? totalMinor - input.shareMinor;
  const cash = (amountMinor: number) => formatMoneyMinor(amountMinor, "USD");
  const when = formatVenueDateTime(deadline, TZ);
  const viewer = shares.find((share) => share.viewer);
  const settlement = input.settlement;
  const owes = settlement === "action-required" || settlement === "owed";
  const afterDeadline = deadline <= now;
  const whatHappensNext = settlement
    ? settlement === "charged"
      ? `The owner was charged ${cash(unpaidMinor || 2 * input.shareMinor)} for unpaid shares.`
      : settlement === "waived"
        ? `The club waived ${cash(2 * input.shareMinor)}.`
        : settlement === "owed"
          ? `The owner owes the club ${cash(2 * input.shareMinor)}. Their new bookings here are paused.`
          : `The owner's card could not be charged ${cash(2 * input.shareMinor)}. They have been asked to pay.`
    : open.length === 0
      ? "Every share is paid. Nothing more will be charged."
      : input.viewerRole === "owner"
        ? `${open.length} ${open.length === 1 ? "share is" : "shares are"} unpaid. At ${when} you are charged ${cash(unpaidMinor)} for ${open.length === 1 ? "it" : "them"}, unless ${open.length === 1 ? "it is" : "they are"} paid first.`
        : input.viewerRole === "player" && viewer?.state === "unpaid"
          ? `Pay your ${cash(input.shareMinor)} by ${when}. After that the owner is charged your share.`
          : `Shares can be paid until ${when}. After that the owner is charged any that are unpaid.`;
  const nextAction =
    input.viewerRole === "owner" && owes
      ? {
          kind: "pay-balance" as const,
          label: `Pay ${cash(2 * input.shareMinor)} now`,
          amountMinor: 2 * input.shareMinor,
        }
      : input.viewerRole === "player" && viewer?.state === "unpaid"
        ? {
            kind: "pay-share" as const,
            label: `Pay my share · ${cash(input.shareMinor)}`,
            amountMinor: input.shareMinor,
            inviteToken: demoSharedIds.inviteToken,
          }
        : input.viewerRole === "owner" &&
            !settlement &&
            !afterDeadline &&
            open.length > 0 &&
            !state.nudged
          ? {
              kind: "nudge" as const,
              label: `Nudge ${open.length} unpaid ${open.length === 1 ? "player" : "players"}`,
            }
          : input.viewerRole === "owner" && startsAt > now
            ? { kind: "invite" as const, label: "Invite players" }
            : { kind: "none" as const, label: "" };
  return {
    bookingId: input.bookingId,
    venueName: "Beach Elite",
    courtName: input.created?.courtName ?? "Court 2",
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    timeZone: TZ,
    bookingStatus: "confirmed",
    rule: "owner-guarantee" as const,
    viewerRole: input.viewerRole,
    currency: "USD",
    shares: shares.map((share) => ({
      participantId: demoShareParticipantId(input.bookingId, share.key),
      displayName: share.name,
      owner: Boolean(share.owner),
      isViewer: Boolean(share.viewer),
      state: money.paidState ? share.state : undefined,
      shareMinor: money.amounts ? input.shareMinor : undefined,
      paidAt:
        money.paidState && share.state === "paid" ? iso(now, -20) : undefined,
    })),
    paidCount: money.paidState
      ? shares.filter((share) => share.state === "paid").length
      : undefined,
    unpaidCount: money.paidState ? open.length : undefined,
    totalMinor: money.amounts ? totalMinor : undefined,
    paidMinor: money.amounts
      ? shares.filter((share) => share.state === "paid").length *
        input.shareMinor
      : undefined,
    unpaidMinor: money.amounts ? unpaidMinor : undefined,
    shareDeadlineAt: deadline.toISOString(),
    latePayUntil: new Date(
      deadline.getTime() + LATE_SHARE_WINDOW_DAYS * 24 * HOUR,
    ).toISOString(),
    afterDeadline,
    ownerGuarantee:
      input.viewerRole === "owner" || money.amounts
        ? {
            consentText: ownerGuaranteeConsentText({
              capMinor,
              currency: "USD",
              deadline,
              timeZone: TZ,
            }),
            capMinor,
            acceptedAt: input.created ? now.toISOString() : iso(now, -26),
          }
        : undefined,
    settlement:
      settlement && money.paidState
        ? {
            status: settlement,
            amountMinor: money.amounts ? 2 * input.shareMinor : undefined,
            chargedMinor: money.amounts
              ? settlement === "charged"
                ? 2 * input.shareMinor
                : 0
              : undefined,
            graceEndsAt: owes ? iso(now, 30) : undefined,
          }
        : undefined,
    whatHappensNext,
    nextAction,
    canNudge: nextAction.kind === "nudge",
    openedToPublic: false,
    match:
      input.bookingId === demoSharedIds.ownerBooking
        ? {
            pickupSessionId: demoSharedIds.match,
            slug: `pickup-${demoSharedIds.match}`,
            title: "Friday doubles",
            visibility: "private",
          }
        : undefined,
  };
}

function bookings(now: Date, viewer: "player" | "staff", money: Money) {
  const me = viewer === "player";
  return [
    booking({
      now,
      bookingId: demoSharedIds.ownerBooking,
      viewerRole: me ? "owner" : "staff",
      startsInHours: 3,
      shareMinor: 2000,
      money,
      shares: [
        {
          key: "1",
          name: me ? "You" : "Alex Morgan",
          owner: true,
          viewer: me,
          state: "paid",
        },
        { key: "2", name: "Maya Reyes", state: "paid" },
        { key: "3", name: "Jonah Kim", state: "unpaid" },
        { key: "4", name: "Priya Shah", state: "unpaid" },
      ],
    }),
    booking({
      now,
      bookingId: demoSharedIds.playerBooking,
      viewerRole: me ? "player" : "staff",
      startsInHours: -2.9,
      shareMinor: 1800,
      money,
      shares: [
        { key: "1", name: "Sam Torres", owner: true, state: "paid" },
        {
          key: "2",
          name: me ? "You" : "Alex Morgan",
          viewer: me,
          state: "unpaid",
        },
        { key: "3", name: "Dana Lee", state: "paid" },
        { key: "4", name: "Chris Okafor", state: "paid" },
      ],
    }),
    ...(state.balancePaid || state.waived.has(demoSharedIds.balanceBooking)
      ? []
      : [
          booking({
            now,
            bookingId: demoSharedIds.balanceBooking,
            viewerRole: me ? "owner" : "staff",
            startsInHours: -30,
            shareMinor: 2000,
            money,
            settlement: "action-required",
            shares: [
              {
                key: "1",
                name: me ? "You" : "Alex Morgan",
                owner: true,
                viewer: me,
                state: "paid",
              },
              { key: "2", name: "Maya Reyes", state: "paid" },
              { key: "3", name: "Theo Park", state: "unpaid" },
              { key: "4", name: "Ines Costa", state: "unpaid" },
            ],
          }),
        ]),
  ];
}

export function demoMySharedBookings(now: Date) {
  return bookings(now, "player", FULL);
}

export function demoMySharedBooking(bookingId: string, now: Date) {
  const created = state.created.get(bookingId);
  if (created) {
    return booking({
      now,
      bookingId,
      viewerRole: "owner",
      startsInHours: 0,
      shareMinor: created.shareMinor,
      money: FULL,
      created,
      shares: [
        { key: "1", name: "You", owner: true, viewer: true, state: "paid" },
        ...created.players.map((name, index) => ({
          key: String(index + 2),
          name,
          state: "unpaid" as const,
        })),
      ],
    });
  }
  return (
    bookings(now, "player", FULL).find((row) => row.bookingId === bookingId) ??
    bookings(now, "player", FULL)[0]!
  );
}

export function demoOperatorSharedBookings(now: Date, money: Money) {
  return bookings(now, "staff", money);
}

export function demoOperatorSharedBooking(
  bookingId: string,
  now: Date,
  money: Money,
) {
  const all = bookings(now, "staff", money);
  return all.find((row) => row.bookingId === bookingId) ?? all[0]!;
}

export function demoBalancesOwed(now: Date) {
  return [
    {
      bookingId: demoSharedIds.balanceBooking,
      status: state.waived.has(demoSharedIds.balanceBooking)
        ? ("waived" as const)
        : ("action-required" as const),
      amountMinor: 4000,
      currency: "USD",
      ownerPersonId: id("f1"),
      ownerName: "Alex Morgan",
      unpaidShares: 2,
      bookingStartsAt: iso(now, -30),
      venueName: "Beach Elite",
      courtName: "Court 2",
      timeZone: TZ,
      graceEndsAt: iso(now, 30),
      waiveReason: state.waived.has(demoSharedIds.balanceBooking)
        ? "Waived in demo"
        : undefined,
    },
    {
      bookingId: id("a4"),
      status: state.waived.has(id("a4"))
        ? ("waived" as const)
        : ("owed" as const),
      amountMinor: 1800,
      currency: "USD",
      ownerPersonId: id("f2"),
      ownerName: "Riley Chen",
      unpaidShares: 1,
      bookingStartsAt: iso(now, -100),
      venueName: "Beach Elite",
      courtName: "Court 4",
      timeZone: TZ,
      graceEndsAt: iso(now, -40),
      owedAt: iso(now, -40),
      waiveReason: state.waived.has(id("a4")) ? "Waived in demo" : undefined,
    },
  ];
}

export function demoWaiveBalance(bookingId: string) {
  state.waived.add(bookingId);
  return { status: "waived" as const, amountMinor: 4000, currency: "USD" };
}

export function demoNudge() {
  state.nudged = true;
  return { nudged: 2 };
}

export function demoRemovePlayer(participantId: string) {
  state.removed.add(participantId.slice(-1));
  return { removed: true as const, ownerNowCoversMinor: 2000 };
}

export function demoPayBalance() {
  state.balancePaid = true;
  return {
    mode: "hosted" as const,
    amountMinor: 4000,
    currency: "USD",
    capMinor: 6000,
    checkoutUrl: "https://duna.coach/app/play?demo-paid=1",
    checkoutSessionId: "cs_demo_shared_balance",
  };
}

export function demoSharedNotices(now: Date) {
  const rows = [
    {
      id: id("91"),
      kind: "share-final",
      title: "30 minutes left to pay your $18.00",
      body: "At 9:30 PM, Sam is charged your share of Beach Elite, Fri, Dec 4 at 6:00 PM.",
      hours: -0.2,
      bookingId: demoSharedIds.playerBooking,
    },
    {
      id: id("92"),
      kind: "join-requested",
      title: "Leo Marin asked to join your match",
      body: "Sand Rating 2.4 is outside the match's 3.0 to 4.0 range. The owner, or two players, can approve.",
      hours: -1,
      pickupSessionId: demoSharedIds.match,
      joinRequestId: demoSharedIds.requestToDecide,
    },
    {
      id: id("93"),
      kind: "owner-action-required",
      title: "We could not charge $40.00 for unpaid shares",
      body: "Beach Elite, Thu, Dec 3 at 6:00 PM. Pay now to keep booking at this club.",
      hours: -3,
      bookingId: demoSharedIds.balanceBooking,
    },
    {
      id: id("94"),
      kind: "court-held",
      title: "Court held until 6:00 AM",
      body: "Friday doubles: 1 more player to lock it.",
      hours: -5,
      pickupSessionId: demoSharedIds.match,
    },
  ];
  return rows.map(({ hours, ...row }) => ({
    ...row,
    at: iso(now, hours),
    read: state.noticesRead.has(row.id),
    deepLink: row.bookingId
      ? `duna://booking/${row.bookingId}`
      : `duna://match/pickup-${row.pickupSessionId}`,
  }));
}

export function demoMarkNoticesRead(noticeIds: readonly string[]) {
  for (const noticeId of noticeIds) state.noticesRead.add(noticeId);
  return { ok: true as const };
}

function request(input: {
  readonly now: Date;
  readonly requestId: string;
  readonly own: boolean;
}) {
  const mine = state.votes.get(input.requestId);
  const approvals = input.own ? 2 : 1 + (mine === "approve" ? 1 : 0);
  const declines = mine === "decline" ? 1 : 0;
  const status = input.own
    ? ("approved" as const)
    : approvals >= 2
      ? ("approved" as const)
      : ("requested" as const);
  return {
    id: input.requestId,
    pickupSessionId: demoSharedIds.match,
    matchTitle: "Friday doubles",
    matchSlug: `pickup-${demoSharedIds.match}`,
    startsAt: iso(input.now, 3),
    status,
    decidedBy: status === "approved" ? ("players" as const) : undefined,
    requester: {
      personId: input.own ? id("f0") : id("f3"),
      displayName: input.own ? "You" : "Leo Marin",
      junior: false,
    },
    note: input.own ? undefined : "Played up all summer, happy to sub in.",
    rating: input.own ? 4.3 : 2.4,
    ratingRange: [3, 4] as const,
    approvals,
    declines,
    votesNeeded: 2,
    tally: `${approvals} of 2 approvals`,
    myVote: input.own ? undefined : mine,
    mayDecide: !input.own && status === "requested" && !mine,
    viewerIsOwner: false,
    viewerIsRequester: input.own,
    createdAt: iso(input.now, -1),
  };
}

export function demoJoinRequests(now: Date) {
  return [
    request({ now, requestId: demoSharedIds.requestToDecide, own: false }),
    ...(state.requested.size > 0
      ? [request({ now, requestId: demoSharedIds.ownRequest, own: true })]
      : []),
  ];
}

export function demoVoteOnJoinRequest(
  requestId: string,
  vote: "approve" | "decline",
  now: Date,
) {
  if (!state.votes.has(requestId)) state.votes.set(requestId, vote);
  return request({ now, requestId, own: false });
}

export function demoRequestToJoin(pickupSessionId: string) {
  state.requested.add(pickupSessionId);
  return { id: demoSharedIds.ownRequest, status: "requested" };
}

export function demoMatchStatus(pickupSessionId: string, now: Date) {
  const holdUntil = new Date(now.getTime() + 9 * HOUR);
  const decision = {
    state: "held" as const,
    holdUntil,
    cancelAt: new Date(now.getTime() + 20 * HOUR),
    playersNeeded: 1,
  };
  const joinRequests = demoJoinRequests(now).filter(
    (row) => row.pickupSessionId === pickupSessionId,
  );
  const toDecide = joinRequests.find((row) => row.mayDecide);
  return {
    pickupSessionId,
    court: {
      pickupSessionId,
      origin: "open" as const,
      state: decision.state,
      requiredPlayers: 4,
      confirmedPlayers: 3,
      playersNeeded: 1,
      holdUntil: holdUntil.toISOString(),
      cancelAt: decision.cancelAt.toISOString(),
      courtName: "Court 2",
      timeZone: TZ,
      line: openMatchCourtLine({ decision, timeZone: TZ }),
    },
    joinRequests,
    nextAction: toDecide
      ? {
          kind: "decide-request" as const,
          label: `Answer ${toDecide.requester.displayName}'s request`,
          joinRequestId: toDecide.id,
        }
      : { kind: "invite" as const, label: "Invite 1 more" },
  };
}

export function demoSharedBookingSettings() {
  return {
    ...state.settings,
    fixed: {
      shareDeadlineHoursAfterEnd: SHARE_DEADLINE_HOURS_AFTER_END,
      lateShareWindowDays: LATE_SHARE_WINDOW_DAYS,
      finalReminderMinutesBeforeDeadline:
        FINAL_REMINDER_MINUTES_BEFORE_DEADLINE,
    },
    defaults: SHARED_BOOKING_DEFAULTS,
  };
}

export function demoSetSharedBookingSettings(
  settings: Partial<SharedBookingSettings>,
) {
  state.settings = normalizeSharedBookingSettings({
    ...state.settings,
    ...settings,
  });
  return demoSharedBookingSettings();
}

/** The quote's shared-payment block in demo mode. */
export function demoSharedPaymentOffer(input: {
  readonly totalMinor: number;
  readonly ownerShareMinor: number;
  readonly currency: string;
  readonly endsAt: Date;
  readonly timeZone: string;
}) {
  const capMinor = Math.max(0, input.totalMinor - input.ownerShareMinor);
  const deadline = new Date(
    input.endsAt.getTime() + SHARE_DEADLINE_HOURS_AFTER_END * HOUR,
  );
  return {
    offered: state.settings.sharedPaymentEnabled,
    capMinor,
    shareDeadlineAt: deadline.toISOString(),
    consentText: ownerGuaranteeConsentText({
      capMinor,
      currency: input.currency,
      deadline,
      timeZone: input.timeZone,
    }),
    graceHours: state.settings.graceHours,
    balanceOwedMinor: 0,
  };
}

const demoPlayers = { "2s": 4, "3s": 6, "4s": 8, "6s": 12 } as const;

/** A place in a new open match at the demo club: $72.00 court, split evenly. */
export function demoOpenMatchQuote(format: keyof typeof demoPlayers) {
  const requiredPlayers = demoPlayers[format];
  return {
    placePriceMinor: Math.ceil(7200 / requiredPlayers),
    courtRateMinor: 7200,
    currency: "USD",
    requiredPlayers,
    halfHoldHours: state.settings.halfHoldHours,
    lastSeatHoldHours: state.settings.lastSeatHoldHours,
    autoCancelHours: state.settings.autoCancelHours,
  };
}

export function demoCreateOpenMatch(format: keyof typeof demoPlayers) {
  const quote = demoOpenMatchQuote(format);
  return {
    pickupSessionId: demoSharedIds.match,
    slug: `pickup-${demoSharedIds.match}`,
    placePriceMinor: quote.placePriceMinor,
    currency: "USD",
    requiredPlayers: quote.requiredPlayers,
  };
}
