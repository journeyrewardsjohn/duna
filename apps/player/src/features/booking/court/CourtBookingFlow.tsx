/**
 * Book a court, ONE flow (M-P3; owner feedback 28 Nov, points 2 to 5,
 * images 37 to 42). Replaces the legacy `VenueBookingModal`, which asked for
 * the time a second time. The choice made on the court-times screen arrives
 * here and is never asked for again:
 *
 *   pick time and court → who's playing → pay → confirming → confirmed
 *
 * Everything the legacy modal did, on the same procedures: the person's own
 * quote (member rate and Duna Plus wording from the backend), pay everything
 * or pay your part (shares from the backend's quote), the roster from Duna
 * players (Sand Rating, reliability) and people outside Duna, the venue's
 * cancellation policy (read, to the end when required), Apple Pay or card
 * through the existing payment sheet, an open match with invitations, the
 * checkout status polled to the end, and errors with a reference. Open
 * matches at the chosen time, "I'm looking to play" and a priority alert live
 * on the time step (`CourtTimePicker`).
 *
 * Three ways to book on the pay step (SPLIT): pay everything, share the cost
 * (the booker agrees to the server's words: at most the cap, in total), or
 * start an open match where every player pays a place. An open match is
 * created, not paid for here: the server's quote says what a place costs and
 * Duna's own rule words say when the court is held, released and the match
 * cancelled; then the host goes straight on to pay their own place in the
 * match's checkout.
 *
 * Design (feedback standard a to g): grounds beyond Salt (Night Court for
 * confirming and the confirmed hero), the booker in the roster first with
 * their avatar, haptics on every step, one Jost title per step, back always
 * there until money moves, sheets that close, Dynamic Type, VoiceOver.
 */
import {
  AccessibilityInfo,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from "react-native";
import type { PersonSummary } from "@duna/core";
import { formatMoney, formatMoneyMinor, formatVenueDateTime } from "@duna/core";
import { demoPlayer } from "@duna/core/demo";
import { report } from "@duna/observability";
import {
  Cross,
  Icon,
  LoadingState,
  ErrorState,
  OutcomeMoment,
  Rally,
  Rise,
  Text,
  ThemeOverride,
  Title,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { AdaptiveSheet } from "@duna/ui/native/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { buildBookingShareMessage } from "../../../../booking-share-message";
import { dunaWebUrl } from "../../../../mobile-api";
import { useBillingAddressStep } from "../../payments/BillingAddressStep";
import { payButton } from "../../payments/requirements";
import { usePaymentRunner } from "../../payments/use-payments";
import { usePlayerRuntime } from "../../../../runtime";
import { hapticsAdapter } from "../../../app/haptics-adapter";
import { PersonAvatar } from "../../../shared/PersonAvatar";
import { ActionButton } from "../../find/parts";
import type {
  BookingParticipant,
  CourtBookingRequest,
} from "../../courts/court-types";
import {
  addToCalendar,
  directionsUrl,
  openDirections,
} from "./calendar-and-places";
import {
  canContinue,
  capWords,
  checkoutSettled,
  confirmingPhase,
  courtFlowReducer,
  guaranteeRequired,
  initialFlowState,
  MATCH_FORMATS,
  moneyOutcome,
  MONEY_WORDS,
  openMatchInput,
  openMatchSlot,
  openMatchTerms,
  ownerGuaranteeInput,
  ratingRange,
  sharedChoice,
  type CheckoutStatusLike,
  type CourtFlowState,
  type MoneyOutcome,
  type OpenMatchChoices,
  type OpenMatchQuote,
  type SharedPaymentOffer,
} from "./court-flow";
import { localMinute, slotsAt } from "./court-times";
import { CourtTimePicker } from "./CourtTimePicker";
import {
  bookingInviteUrl,
  INVITE_STATE_WORDS,
  inviteMessage,
  mailtoUrl,
  matchUrl,
  smsUrl,
  whatsappUrl,
  type InviteState,
} from "./invite-links";
import {
  ActionRow,
  Card,
  Fact,
  Seat,
  SectionLabel,
  Segmented,
  WayChoice,
} from "./parts";
import { ReservationCrest } from "./ReservationCrest";
import {
  addGuest,
  guestKey,
  MAX_GUESTS,
  payLines,
  removeGuest,
  rosterSeats,
  withDunaPlayers,
  checkoutParticipants,
  type Booker,
} from "./roster";
import { DunaPlayersSheet, InviteSheet, PolicySheet } from "./sheets";
import {
  useCourtAvailability,
  useCourtInventory,
  useCourtQuote,
} from "./use-court-data";
import { VenueMap } from "./VenueMap";
import type { CourtFlowPreview } from "./preview-fixtures";
import { BackControl, CloseControl } from "../../../shared/BackControl";
import { RequirementAnchor } from "../../payments/RequirementAnchor";
import { ChoiceChips, Label, TextField, ToggleRow } from "../../pickup/parts";
import { ScrollToContext, type ViewInstance } from "../../pickup/sheet";
import { Notice } from "../../score/parts";
import { BalanceOwedSheet } from "../../shared-bookings/BalanceOwedSheet";
import {
  QuietLink,
  Refusal,
  RulesSheet,
  SharedAction,
} from "../../shared-bookings/parts";
import { serverMessage } from "../../shared-bookings/shared-booking-model";
import {
  sharedBookingsChanged,
  useOpenMatchQuote,
  useSharedBookingsApi,
  type CreatedOpenMatch,
  type Loaded,
} from "../../shared-bookings/use-shared-bookings";

type Client = NonNullable<ReturnType<typeof usePlayerRuntime>["client"]>;
type CheckoutStatus = Awaited<
  ReturnType<Client["player"]["courtCheckoutStatus"]["query"]>
>;
type BookingRosterEntry = NonNullable<CheckoutStatus["participants"]>[number];

/** What the confirmed screen shows; built from the checkout's own answer. */
export interface ConfirmedBooking {
  readonly bookingId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  /** False while a split booking waits for the others' shares. */
  readonly complete: boolean;
  readonly awaitingParticipants: boolean;
  readonly paidMinor: number;
  readonly totalMinor: number;
  readonly currency: string;
  readonly paymentMode: "full" | "split";
  /** A shared booking: when the other shares are due (the server's instant). */
  readonly shared?: { readonly shareDeadlineAt: string };
  readonly match?: {
    readonly id: string;
    readonly slug: string;
    readonly title: string;
  };
  readonly participants: readonly BookingRosterEntry[];
}

export type CourtFlowRequest = CourtBookingRequest & {
  readonly localStartsAt?: string;
  readonly courtId?: string;
};

class FlowError extends Error {
  constructor(
    message: string,
    readonly money: MoneyOutcome,
  ) {
    super(message);
  }
}

const POLLS = 24;
const delayFor = (attempt: number) => (attempt < 3 ? 450 : 900);
const SLOW_AFTER_MS = 8_000;
/** What the pay button says is missing while "I agree" is off. */
const AGREE_FIRST = "Agree to cover unpaid shares to continue";
const STEP_TITLES = {
  time: "Pick a time",
  players: "Who's playing",
  pay: "Review and pay",
} as const;

export function CourtBookingFlow({
  request,
  onClose,
  onFinished,
  onOpenMatch,
  onPayPlace,
  onViewBooking,
  preview,
}: {
  readonly request?: CourtFlowRequest;
  readonly onClose: () => void;
  /**
   * The confirmation is being left (Done, a swipe down, Back): the booking
   * is made, so the caller shows it instead of the court times underneath.
   */
  readonly onFinished?: (
    booking: ConfirmedBooking,
    to: "booking" | "match",
  ) => void;
  readonly onOpenMatch?: (matchId: string, matchSlug: string) => void;
  /** A new open match: on to the match's own checkout to pay a place. */
  readonly onPayPlace?: (pickupSessionId: string, matchSlug: string) => void;
  readonly onViewBooking?: (bookingId: string) => void;
  /** Preview builds only: open on a step with fixture data (screenshots). */
  readonly preview?: CourtFlowPreview;
}) {
  const key = request
    ? `${request.venueId}-${request.date}-${request.localStartsAt ?? ""}-${request.courtId ?? ""}`
    : "closed";
  if (!request) return null;
  return (
    <Flow
      key={key}
      onClose={onClose}
      onFinished={onFinished}
      onOpenMatch={onOpenMatch}
      onPayPlace={onPayPlace}
      onViewBooking={onViewBooking}
      preview={preview}
      request={request}
    />
  );
}

function Flow({
  request,
  onClose: onCloseFlow,
  onFinished,
  onOpenMatch,
  onPayPlace,
  onViewBooking,
  preview,
}: {
  readonly request: CourtFlowRequest;
  readonly onClose: () => void;
  readonly onFinished?: (
    booking: ConfirmedBooking,
    to: "booking" | "match",
  ) => void;
  readonly onOpenMatch?: (matchId: string, matchSlug: string) => void;
  readonly onPayPlace?: (pickupSessionId: string, matchSlug: string) => void;
  readonly onViewBooking?: (bookingId: string) => void;
  readonly preview?: CourtFlowPreview;
}) {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const { height, fontScale } = useWindowDimensions();
  // At the largest text sizes the action scrolls with the step instead of
  // covering half the sheet.
  const largeText = fontScale >= 1.6;
  const insets = useSafeAreaInsets();
  const live = runtime.mode === "live" ? runtime.client : undefined;
  const {
    inventory,
    error: inventoryError,
    retry,
  } = useCourtInventory(request.venueId);
  const [state, dispatch] = useReducer(
    courtFlowReducer,
    {
      selection: {
        venueId: request.venueId,
        date: request.date,
        durationMinutes: request.durationMinutes,
        ...(request.localStartsAt
          ? { localStartsAt: request.localStartsAt }
          : {}),
        ...(request.courtId ? { courtId: request.courtId } : {}),
      },
      ...(request.intent ? { intent: request.intent } : {}),
    },
    (input) => {
      const initial = initialFlowState(input);
      return preview ? { ...initial, ...preview.state(initial) } : initial;
    },
  );
  const [confirmed, setConfirmed] = useState<ConfirmedBooking | undefined>(
    preview?.confirmed,
  );
  const [slow, setSlow] = useState(false);
  // Once the booking is made, every way out of the sheet finishes the flow.
  const onClose = () => {
    if (state.step === "confirmed" && confirmed && onFinished)
      onFinished(confirmed, "booking");
    else onCloseFlow();
  };
  const [pendingBookingId, setPendingBookingId] = useState<string>();
  const [playersOpen, setPlayersOpen] = useState(
    preview?.sheet === "duna-players",
  );
  const [inviteOpen, setInviteOpen] = useState(
    preview?.sheet === "invite" || preview?.sheet === "invite-manual",
  );
  const [policyOpen, setPolicyOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [matchRulesOpen, setMatchRulesOpen] = useState(false);
  // The pay button points at what is missing; a new number points again.
  const [consentPointed, setConsentPointed] = useState<number>();
  const [ratingPointed, setRatingPointed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedOpenMatch>();
  const [matchRefusal, setMatchRefusal] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const scroller = useRef<ScrollViewInstance | null>(null);
  const scrollToView = useCallback((target: ViewInstance | null) => {
    const page = scroller.current;
    const inner = page?.getInnerViewRef();
    if (!target || !page || !inner) return;
    target.measureLayout(inner, (_x: number, y: number) =>
      page.scrollTo({ y: Math.max(0, y - 24), animated: true }),
    );
  }, []);
  const idempotency = useRef<{ attempt: number; key: string } | null>(null);
  const stepRef = useRef(state.step);

  // A designed response to every step change.
  useEffect(() => {
    if (stepRef.current !== state.step) haptics.selection();
    stepRef.current = state.step;
  }, [haptics, state.step]);

  useEffect(() => {
    if (state.step !== "confirming") {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state.step]);

  const { availability } = useCourtAvailability({
    venueId: request.venueId,
    date: state.selection.date,
    durationMinutes: state.selection.durationMinutes,
    enabled:
      state.step === "players" || state.step === "pay" || state.step === "time",
  });
  const minute = state.selection.localStartsAt
    ? localMinute(state.selection.localStartsAt)
    : null;
  const slot =
    slotsAt(availability, minute).find(
      (entry) => entry.courtId === state.selection.courtId,
    ) ?? preview?.slot;
  const court = inventory?.courts.find(
    (entry) => entry.id === state.selection.courtId,
  );
  const policy = court?.cancellationPolicy;
  const venue = inventory?.venue;

  const quoteState = useCourtQuote({
    courtId: state.selection.courtId,
    localStartsAt: state.selection.localStartsAt,
    durationMinutes: state.selection.durationMinutes,
    paymentMode: state.paymentMode,
    guests: state.guests,
    enabled: (state.step === "players" || state.step === "pay") && !preview,
  });
  const quote =
    preview?.quote ??
    (quoteState.kind === "ready"
      ? quoteState.quote
      : quoteState.kind === "loading"
        ? quoteState.previous
        : undefined);

  // Sharing the cost: the server's offer for this exact quote.
  const offer: SharedPaymentOffer | undefined = quote?.sharedPayment;
  const needsAgreement = guaranteeRequired({
    paymentMode: state.paymentMode,
    totalMinor: quote?.totalMinor,
    offer,
  });
  // A club that does not offer sharing: the booker pays everything.
  const sharingRefused =
    offer !== undefined && !offer.offered && state.paymentMode === "split";
  useEffect(() => {
    if (sharingRefused) dispatch({ type: "set-payment-mode", mode: "full" });
  }, [sharingRefused]);

  // An agreement given clears the outline the pay button drew.
  useEffect(() => {
    if (state.guaranteeAccepted || !needsAgreement)
      setConsentPointed(undefined);
  }, [needsAgreement, state.guaranteeAccepted]);

  // An open match: the server's quote for this court, time and format.
  const sharedApi = useSharedBookingsApi();
  const openMatch = state.way === "open-match";
  const matchSlot =
    openMatch && state.step === "pay" ? openMatchSlot(state) : undefined;
  const matchQuote = useOpenMatchQuote(matchSlot);
  const range = ratingRange(state.openMatch);
  useEffect(() => {
    if (range.ok) setRatingPointed(false);
  }, [range.ok]);

  const startMatch = async () => {
    const input = openMatchInput(state, matchQuote.data, Crypto.randomUUID());
    if (!sharedApi || !input || creating) return;
    setMatchRefusal(undefined);
    setCreating(true);
    try {
      const result = await sharedApi.createOpenMatch(input);
      haptics.confirmed(2);
      setCreated(result);
      sharedBookingsChanged();
      void runtime.refresh();
    } catch (reason) {
      haptics.refused();
      setMatchRefusal({
        message: serverMessage(
          reason,
          "Duna couldn't start the match. Nothing was created or charged.",
        ),
        reference: report(reason, {
          event: "player.court.open_match_failed",
        }),
      });
      // The price or the court may have changed: show what is true now.
      matchQuote.reload();
    } finally {
      setCreating(false);
    }
  };

  // Preview builds have no signed-in person: the demo player stands in.
  const player = (runtime.dashboard?.player ??
    (runtime.mode === "preview" ? demoPlayer : undefined)) as
    PersonSummary | undefined;
  const booker: Booker = {
    ...(player?.id ? { personId: player.id } : {}),
    name: player?.displayName ?? preview?.bookerName ?? "You",
    ...(player?.avatarUrl ? { photoUrl: player.avatarUrl } : {}),
  };

  const whenText = slot
    ? `${new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: venue?.timezone ?? "UTC",
      }).format(
        new Date(slot.startsAt),
      )}, ${timeRange(slot.startsAt, slot.endsAt, venue?.timezone)}`
    : "";

  const payments = usePaymentRunner();
  const billing = useBillingAddressStep();
  const keyFor = (attempt: number) => {
    if (idempotency.current?.attempt !== attempt)
      idempotency.current = { attempt, key: Crypto.randomUUID() };
    return idempotency.current.key;
  };

  const pay = async () => {
    if (!live || !slot || !quote || !state.selection.localStartsAt) return;
    const attempt = state.attempt + 1;
    const intent = state.intent;
    dispatch({ type: "pay" });
    let charged = false;
    let lastStatus: CheckoutStatusLike | undefined;
    try {
      const localStartsAt = state.selection.localStartsAt.slice(0, 16);
      const result = await billing.run((billingAddress) =>
        live.player.startCourtCheckout.mutate({
          billingAddress,
          courtId: slot.courtId,
          localStartsAt,
          durationMinutes: state.selection.durationMinutes,
          paymentMode: state.paymentMode,
          paymentSurface: Platform.OS === "web" ? "hosted" : "native",
          createMatch: intent === "host",
          // The booker sends each invitation from their own phone (owner, 28 Nov).
          inviteDelivery: "self",
          participants: [...checkoutParticipants(state.guests)],
          expectedPayNowMinor: quote.payNowMinor,
          expectedTotalMinor: quote.totalMinor,
          ...(ownerGuaranteeInput(state, offer)
            ? { ownerGuarantee: ownerGuaranteeInput(state, offer) }
            : {}),
          policyAccepted: state.policyAccepted,
          policyFullScrollConfirmed:
            state.policyRead || !policy?.requireFullScroll,
          successUrl: `${dunaWebUrl}/app?court_checkout=success`,
          cancelUrl: `${dunaWebUrl}/app?court_checkout=cancelled`,
          idempotencyKey: keyFor(attempt),
        }),
      );
      if (result.mode === "unavailable" || !result.bookingId)
        throw new FlowError(
          "That court was taken a moment ago. Pick another time.",
          "not-charged",
        );
      setPendingBookingId(result.bookingId);

      const readStatus = (): Promise<CheckoutStatus> =>
        result.paymentSheet
          ? live.player.courtCheckoutStatus.query({
              paymentIntentId: result.paymentSheet.paymentIntentId,
            })
          : live.player.courtCheckoutStatus.query({
              checkoutSessionId: result.checkoutSessionId!,
            });

      let status: CheckoutStatus | undefined;
      if (result.paymentSheet) {
        // The sheet opens only for the server's total; closing it tells the
        // server, which releases the court at once.
        const paid = await payments.pay({
          title: "Court reservation",
          sheet: result.paymentSheet,
          quote: result.charge,
          confirmTax: true,
          ...(player?.displayName ? { customerName: player.displayName } : {}),
        });
        if (paid.kind === "not-charged") {
          dispatch({ type: "payment-cancelled" });
          return;
        }
        charged = true;
        dispatch({ type: "progress", phase: 1 });
      } else if (result.checkoutUrl) {
        if (Platform.OS !== "web")
          throw new FlowError(
            "Duna couldn't open the in-app payment. Your court isn't booked; try again.",
            "not-charged",
          );
        await WebBrowser.openBrowserAsync(result.checkoutUrl);
        charged = true;
      } else if (result.mode !== "free") {
        throw new FlowError(
          "That court is no longer available. Pick another time.",
          "not-charged",
        );
      }

      if (
        result.mode !== "free" &&
        (result.paymentSheet || result.checkoutSessionId)
      ) {
        for (let poll = 0; poll < POLLS; poll += 1) {
          status = await readStatus();
          lastStatus = status;
          dispatch({
            type: "progress",
            phase: confirmingPhase(status, intent),
          });
          if (checkoutSettled(status, intent)) break;
          await new Promise<void>((resolve) =>
            setTimeout(resolve, delayFor(poll)),
          );
        }
        if (!status || !checkoutSettled(status, intent)) {
          // The payment sheet finished: unless the order says it failed,
          // the money is with Duna and the booking is still settling.
          const orderFailed = ["failed", "cancelled"].includes(
            status?.orderStatus ?? "",
          );
          throw new FlowError(
            "Still confirming",
            orderFailed ? moneyOutcome(status) : "received-pending",
          );
        }
        if (confirmingPhase(status, intent) < 2 && !status.awaitingParticipants)
          throw new FlowError(
            "The court couldn't be held.",
            moneyOutcome(status),
          );
      }

      let match = status?.match ?? result.match;
      // The booker's own payment confirms the court, even while other
      // shares are still open.
      const secured =
        result.mode === "free"
          ? result.bookingStatus === "confirmed"
          : Boolean(status?.complete) || status?.bookingStatus === "confirmed";
      if (intent === "host" && secured && !match) {
        const recovered = await live.player.ensureCourtBookingMatch.mutate({
          bookingId: result.bookingId,
          idempotencyKey: Crypto.randomUUID(),
        });
        match = recovered.match;
      }
      dispatch({ type: "progress", phase: 3 });
      haptics.confirmed(2);
      setConfirmed({
        bookingId: result.bookingId,
        startsAt: result.startsAt,
        endsAt: result.endsAt,
        complete: secured,
        awaitingParticipants: Boolean(status?.awaitingParticipants),
        paidMinor: result.pricing?.payNowMinor ?? quote.payNowMinor,
        totalMinor: result.pricing?.totalMinor ?? quote.totalMinor,
        currency: result.pricing?.currency ?? quote.currency,
        paymentMode: state.paymentMode,
        ...(state.paymentMode === "split" && offer?.offered
          ? { shared: { shareDeadlineAt: offer.shareDeadlineAt } }
          : {}),
        ...(match ? { match } : {}),
        participants: status?.participants ?? result.participants ?? [],
      });
      dispatch({ type: "confirmed", bookingId: result.bookingId });
      void runtime.refresh();
    } catch (reason) {
      haptics.refused();
      const money =
        reason instanceof FlowError
          ? reason.money
          : charged
            ? moneyOutcome(lastStatus)
            : "not-charged";
      const reference = report(reason, {
        event: "player.court.checkout_failed",
      });
      const message =
        reason instanceof FlowError
          ? reason.message
          : reason instanceof Error && reason.message
            ? reason.message
            : "Duna couldn't finish the booking.";
      dispatch({ type: "failed", failure: { message, money, reference } });
    }
  };

  const busy = state.step === "confirming";
  // Confirming and its outcome sit on Night Court (owner feedback 4).
  const dark =
    state.step === "confirming" || state.step === "failed" || Boolean(created);
  // Fills the sheet without passing its frame (bottom sheet or centred).
  const sheetHeight = Math.min(height - insets.top - insets.bottom - 64, 940);

  let body: ReactNode;
  if (!inventory || !venue) {
    body = (
      <View style={[styles.center, { padding: tokens.space["6"] }]}>
        {inventoryError ? (
          <ErrorState
            onRetry={retry}
            reference={inventoryError}
            text="Check your connection and try again."
            title="Couldn't load this venue"
          />
        ) : (
          <LoadingState label="Loading courts" loading skeleton="card" />
        )}
      </View>
    );
  } else if (created) {
    body = (
      <MatchCreatedStep
        created={created}
        onClose={onClose}
        onPayPlace={
          onPayPlace
            ? () => onPayPlace(created.pickupSessionId, created.slug)
            : undefined
        }
        whenText={whenText}
      />
    );
  } else if (state.step === "confirming") {
    body = (
      <ConfirmingStep
        phase={state.phase}
        slow={slow}
        intent={state.intent}
        venueName={venue.name}
      />
    );
  } else if (state.step === "failed" && state.failure) {
    body = (
      <FailedStep
        failure={state.failure}
        onClose={onClose}
        onPlans={
          state.failure.money === "received-pending" &&
          onViewBooking &&
          pendingBookingId
            ? () => onViewBooking(pendingBookingId)
            : undefined
        }
        onRetry={() => dispatch({ type: "retry" })}
        onNewTime={() => {
          dispatch({ type: "retry" });
          dispatch({ type: "back" });
          dispatch({ type: "back" });
        }}
      />
    );
  } else if (state.step === "confirmed" && confirmed) {
    body = (
      <ConfirmedStep
        booker={booker}
        booking={confirmed}
        courtName={slot?.courtName ?? court?.name ?? "Court"}
        guests={state.guests}
        intent={state.intent}
        onDone={onClose}
        onOpenMatch={
          onFinished ? () => onFinished(confirmed, "match") : onOpenMatch
        }
        onViewBooking={onViewBooking}
        venue={venue}
      />
    );
  } else {
    const step =
      state.step === "time" || state.step === "players" || state.step === "pay"
        ? state.step
        : "pay";
    const stepNumber = step === "time" ? 1 : step === "players" ? 2 : 3;
    const lines = quote ? payLines(quote, state.paymentMode) : undefined;
    const policyRequired = Boolean(policy);
    const free = quote?.totalMinor === 0;
    const paymentsReady = venue.paymentsReady || free;
    const ready = canContinue(state, {
      policyRequired,
      requireFullScroll: policy?.requireFullScroll ?? false,
    });
    const agreementMissing = needsAgreement && !state.guaranteeAccepted;
    const policyButton = payButton({
      requirements: [
        // "I agree" comes first: the button points at it while it is off.
        ...(needsAgreement
          ? [
              {
                id: "guarantee",
                name: "cover unpaid shares",
                kind: "agreement" as const,
                satisfied: state.guaranteeAccepted,
              },
            ]
          : []),
        ...(policy
          ? [
              {
                id: "policy",
                name: `the ${policy.title.toLowerCase()}`,
                kind: "agreement" as const,
                mustRead: policy.requireFullScroll ?? false,
                read: state.policyRead,
                satisfied: ready,
              },
            ]
          : []),
      ],
      readyLabel: !lines
        ? "Confirming your price…"
        : free
          ? "Reserve, no charge"
          : `Pay ${formatMoney(lines.payNowMinor, quote!.currency)}`,
    });
    const payLabel = !lines
      ? "Confirming your price…"
      : free
        ? "Reserve, no charge"
        : `Pay ${formatMoney(lines.payNowMinor, quote!.currency)}`;
    const terms = matchQuote.data ? openMatchTerms(matchQuote.data) : undefined;
    const footer =
      step === "time" ? (
        <ActionButton
          disabled={!ready}
          label={
            slot
              ? `Continue · ${slot.courtName}, ${timeOf(slot.startsAt, venue.timezone)}`
              : "Choose a time and a court"
          }
          onPress={() => dispatch({ type: "continue" })}
          testID="flow-continue-time"
        />
      ) : step === "players" ? (
        <ActionButton
          disabled={!ready || !slot}
          label="Continue to payment"
          onPress={() => dispatch({ type: "continue" })}
          testID="flow-continue-players"
        />
      ) : openMatch ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Text
            tone={ratingPointed && !range.ok ? "danger" : "text-2"}
            variant="phone-meta"
          >
            {!sharedApi
              ? "Sign in to start a match."
              : !range.ok
                ? range.message
                : matchQuote.error && !terms
                  ? "The price of a place didn't load. Try again to see it."
                  : "Nothing is charged yet. You pay your own place next."}
          </Text>
          <ActionButton
            busy={creating || (matchQuote.loading && !terms)}
            disabled={!sharedApi}
            label={
              terms
                ? `Start open match · ${terms.place} a place`
                : matchQuote.error
                  ? "Try again"
                  : "Confirming the price of a place…"
            }
            onPress={() => {
              if (!range.ok) {
                hapticsAdapter.notification("warning");
                setRatingPointed(true);
                return;
              }
              if (!terms) {
                matchQuote.reload();
                return;
              }
              void startMatch();
            }}
            testID="flow-start-match"
          />
        </View>
      ) : (
        <View style={{ gap: tokens.space["2"] }}>
          {!live && !preview ? (
            <Text tone="text-2" variant="phone-meta">
              Sign in to book. Preview builds can't take payments.
            </Text>
          ) : !paymentsReady ? (
            <Text tone="warning" variant="phone-meta">
              {`${venue.organizationName} hasn't finished setting up Duna Pay, so this court can't be paid for in the app yet.`}
            </Text>
          ) : agreementMissing ? (
            <Text
              tone={consentPointed === undefined ? "text-2" : "danger"}
              variant="phone-meta"
            >
              {AGREE_FIRST}
            </Text>
          ) : policyButton.remaining ? (
            <Text tone="text-2" variant="phone-meta">
              {`${policyButton.remaining} · ${
                policyButton.openTarget
                  ? "Open to read, then agree"
                  : "Required · to agree"
              }`}
            </Text>
          ) : null}
          <ActionButton
            busy={quoteState.kind === "loading" && !preview}
            // Never off because of the policy: the button says what is
            // missing and a tap opens the policy.
            // Nor because "I agree" is off: it stays tappable, and a tap
            // goes to the consent, outlines it and says what is missing.
            disabled={
              !canContinue({ ...state, step: "players" }) ||
              !quote ||
              !paymentsReady ||
              (!live && !preview)
            }
            label={
              !lines
                ? "Confirming your price…"
                : agreementMissing
                  ? payLabel
                  : policyButton.label
            }
            onPress={() => {
              // Never a payment without the agreement.
              if (agreementMissing) {
                hapticsAdapter.notification("warning");
                setConsentPointed((count) => (count ?? 0) + 1);
                return;
              }
              if (!ready || !policyButton.ready) {
                haptics.selection();
                setPolicyOpen(true);
                return;
              }
              void pay();
            }}
            testID="flow-pay"
          />
        </View>
      );
    body = (
      <>
        <FlowHeader
          onBack={
            step === "time" ? undefined : () => dispatch({ type: "back" })
          }
          backTo={`Step ${stepNumber - 1}`}
          onClose={onClose}
          stepLabel={`Step ${stepNumber} of 3`}
        />
        <ScrollView
          contentContainerStyle={{
            padding: tokens.space["4"],
            paddingBottom: tokens.space["8"],
            gap: tokens.space["4"],
          }}
          keyboardShouldPersistTaps="handled"
          ref={scroller}
        >
          <Cross
            crossKey={step}
            direction={stepNumber >= 2 ? "forward" : "back"}
          >
            <View style={{ gap: tokens.space["4"] }}>
              <View style={{ gap: tokens.space["1"] }}>
                <Title>{STEP_TITLES[step]}</Title>
                <Text tone="text-2" variant="phone-meta">
                  {[venue.name, venue.city].filter(Boolean).join(" · ")}
                </Text>
              </View>
              {step !== "time" && slot ? (
                <ChosenTime
                  courtName={slot.courtName}
                  onChange={() => {
                    dispatch({ type: "back" });
                    if (step === "pay") dispatch({ type: "back" });
                  }}
                  whenText={whenText}
                />
              ) : null}
              {step === "time" ? (
                <CourtTimePicker
                  inventory={inventory}
                  onCourt={(courtId) =>
                    dispatch({ type: "choose-court", courtId })
                  }
                  onDate={(date) => dispatch({ type: "set-date", date })}
                  onDuration={(minutes) =>
                    dispatch({ type: "set-duration", durationMinutes: minutes })
                  }
                  onOpenMatch={onOpenMatch}
                  onTime={(localStartsAt, openCourtIds) =>
                    dispatch({
                      type: "choose-time",
                      localStartsAt,
                      openCourtIds,
                    })
                  }
                  selection={state.selection}
                />
              ) : step === "players" ? (
                <PlayersStep
                  booker={booker}
                  capacity={court?.capacity}
                  onChoosePlayers={() => setPlayersOpen(true)}
                  onIntent={(intent) =>
                    dispatch({ type: "set-intent", intent })
                  }
                  onInvite={() => setInviteOpen(true)}
                  onRemove={(key) =>
                    dispatch({
                      type: "set-guests",
                      guests: removeGuest(state.guests, key),
                    })
                  }
                  state={state}
                />
              ) : (
                <PayStep
                  booker={booker}
                  consentPointed={consentPointed}
                  matchQuote={matchQuote}
                  matchRefusal={matchRefusal}
                  onMatchRules={() => setMatchRulesOpen(true)}
                  onOpenMatchChoices={(choices) =>
                    dispatch({ type: "set-open-match", choices })
                  }
                  onPlayers={() => dispatch({ type: "back" })}
                  onWay={(way) => dispatch({ type: "set-way", way })}
                  ratingProblem={
                    ratingPointed && !range.ok ? range.message : undefined
                  }
                  courtCapacity={court?.capacity}
                  listedMinor={slot?.price?.amountMinor}
                  listedCurrency={slot?.price?.currency}
                  onMode={(mode) =>
                    dispatch({ type: "set-payment-mode", mode })
                  }
                  offer={offer}
                  onGuarantee={(accepted) =>
                    dispatch({ type: "set-guarantee", accepted })
                  }
                  onPayBalance={() => setBalanceOpen(true)}
                  onPolicy={() => setPolicyOpen(true)}
                  onRules={() => setRulesOpen(true)}
                  organizationName={venue.organizationName}
                  policy={policy}
                  timeZone={venue.timezone}
                  quoteError={
                    quoteState.kind === "error"
                      ? quoteState.reference
                      : undefined
                  }
                  quote={quote}
                  quoteRetry={quoteState.retry}
                  signedOut={!live && !preview}
                  state={state}
                />
              )}
            </View>
          </Cross>
          {largeText ? footer : null}
        </ScrollView>
        {largeText ? null : (
          <View
            style={{
              paddingHorizontal: tokens.space["4"],
              paddingTop: tokens.space["3"],
              paddingBottom: tokens.space["3"],
              borderTopColor: colors.line,
              borderTopWidth: StyleSheet.hairlineWidth,
              backgroundColor: colors.surface,
            }}
          >
            {footer}
          </View>
        )}
      </>
    );
  }

  const content = (
    <ScrollToContext.Provider value={scrollToView}>
      <View
        style={{
          height: sheetHeight,
          backgroundColor: dark ? tokens.brand["night-court"] : colors.ground,
        }}
      >
        {body}
      </View>
    </ScrollToContext.Provider>
  );

  return (
    <AdaptiveSheet
      accessibilityLabel="Book a court"
      kind="dialog"
      onClose={() => {
        // Money may be moving: the sheet stays until the checkout answers.
        if (!busy && !creating) onClose();
      }}
      testID="court-booking-flow"
      theme={{ sheet: dark ? tokens.brand["night-court"] : colors.ground }}
      visible
    >
      {dark ? <ThemeOverride theme="dark">{content}</ThemeOverride> : content}
      <DunaPlayersSheet
        excludedPersonIds={booker.personId ? [booker.personId] : []}
        maxSelected={
          MAX_GUESTS - state.guests.filter((guest) => !guest.personId).length
        }
        onChange={(players) =>
          dispatch({
            type: "set-guests",
            guests: withDunaPlayers(state.guests, players, booker),
          })
        }
        onClose={() => setPlayersOpen(false)}
        selected={state.guests.flatMap((guest) =>
          guest.person ? [guest.person] : [],
        )}
        visible={playersOpen}
      />
      <InviteSheet
        onAdd={(guest) => {
          const result = addGuest(state.guests, guest, booker);
          if (!result.ok) return result.message;
          dispatch({ type: "set-guests", guests: result.guests });
          return undefined;
        }}
        onClose={() => setInviteOpen(false)}
        startManual={preview?.sheet === "invite-manual"}
        shareNote={
          state.paymentMode === "split" && quote
            ? `They pay their share (about ${formatMoney(quote.participantShareMinor, quote.currency)})`
            : undefined
        }
        visible={inviteOpen}
      />
      {policy ? (
        <PolicySheet
          accepted={state.policyAccepted}
          markdown={policy.markdown}
          onAccept={(read) => {
            haptics.confirmed(0);
            dispatch({ type: "accept-policy", read });
            setPolicyOpen(false);
          }}
          onClose={() => setPolicyOpen(false)}
          requireFullScroll={policy.requireFullScroll}
          title={policy.title}
          visible={policyOpen}
        />
      ) : null}
      <RulesSheet
        onClose={() => setRulesOpen(false)}
        sections={["shared-payment", "reminders", "failed-charge"]}
        visible={rulesOpen}
      />
      <RulesSheet
        onClose={() => setMatchRulesOpen(false)}
        sections={["open-matches", "join-requests"]}
        visible={matchRulesOpen}
      />
      <BalanceOwedSheet
        onClose={() => {
          setBalanceOpen(false);
          // The balance may be paid now: ask for the offer again.
          quoteState.retry();
        }}
        visible={balanceOpen}
      />
      {billing.element}
    </AdaptiveSheet>
  );
}

function timeOf(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timeZone ?? "UTC",
  }).format(new Date(iso));
}

function timeRange(
  startsAt: string,
  endsAt: string,
  timeZone?: string,
): string {
  return `${timeOf(startsAt, timeZone)}–${timeOf(endsAt, timeZone)}`;
}

function shortDay(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: timeZone ?? "UTC",
  })
    .format(new Date(iso))
    .replace(",", "");
}

function dayOf(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: timeZone ?? "UTC",
  }).format(new Date(iso));
}

function FlowHeader({
  stepLabel,
  backTo,
  onBack,
  onClose,
}: {
  readonly stepLabel: string;
  /** The step Back returns to ("Step 1"). */
  readonly backTo?: string;
  readonly onBack?: () => void;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={[
        styles.headerRow,
        {
          paddingHorizontal: tokens.space["2"],
          borderBottomColor: colors.line,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      {onBack && backTo ? (
        <BackControl onPress={onBack} testID="flow-back" to={backTo} />
      ) : (
        <View style={styles.headerButton} />
      )}
      <Text
        family="mono"
        maxFontSizeMultiplier={1.4}
        numberOfLines={1}
        style={styles.fillCenter}
        tone="text-2"
        variant="micro"
      >
        {stepLabel.toUpperCase()}
      </Text>
      <CloseControl onPress={onClose} />
    </View>
  );
}

/** The time and court already chosen: shown, never asked again; tap to change. */
function ChosenTime({
  whenText,
  courtName,
  onChange,
}: {
  readonly whenText: string;
  readonly courtName: string;
  readonly onChange: () => void;
}) {
  const { colors, tokens } = useTheme();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.6;
  return (
    <Pressable
      accessibilityHint="Goes back to the times; your players stay"
      accessibilityLabel={`${whenText}, ${courtName}. Change`}
      accessibilityRole="button"
      onPress={onChange}
      style={({ pressed }) => [
        styles.chosen,
        stacked ? styles.chosenStacked : null,
        {
          gap: tokens.space["3"],
          padding: tokens.space["3"],
          borderRadius: tokens.radius.xl,
          backgroundColor: tokens.brand["night-court"],
          opacity: pressed ? 0.85 : 1,
        },
      ]}
      testID="flow-chosen-time"
    >
      {stacked ? null : (
        <Icon color={tokens.brand.dune} name="schedule" size="control" />
      )}
      <View style={stacked ? null : styles.fill}>
        <Text
          style={{ color: tokens.brand.salt }}
          variant="phone-body"
          weight={600}
        >
          {whenText}
        </Text>
        <Text style={{ color: colors["text-3"] }} variant="phone-meta">
          {courtName}
        </Text>
      </View>
      <Text
        style={{ color: tokens.brand.dune }}
        variant="phone-meta"
        weight={600}
      >
        Change
      </Text>
    </Pressable>
  );
}

function PlayersStep({
  state,
  booker,
  capacity,
  onIntent,
  onChoosePlayers,
  onInvite,
  onRemove,
}: {
  readonly state: CourtFlowState;
  readonly booker: Booker;
  readonly capacity?: number;
  readonly onIntent: (intent: "private" | "host") => void;
  readonly onChoosePlayers: () => void;
  readonly onInvite: () => void;
  readonly onRemove: (key: string) => void;
}) {
  const { tokens } = useTheme();
  const seats = rosterSeats({
    booker,
    guests: state.guests,
    ...(capacity ? { capacity } : {}),
  });
  const duna = state.guests.filter((guest) => guest.personId).length;
  return (
    <View style={{ gap: tokens.space["4"] }}>
      <Card testID="roster">
        <View style={styles.rowBetween}>
          <SectionLabel>{`Roster · ${seats.filter((seat) => seat.kind !== "open").length} of ${Math.max(seats.length, 2)}`}</SectionLabel>
        </View>
        <View style={[styles.seats, { gap: tokens.space["2"] }]}>
          <Rally mode="grow" trigger={state.guests.length}>
            {seats.map((seat) => (
              <Seat
                key={seat.key}
                onPress={seat.kind === "open" ? onChoosePlayers : undefined}
                onRemove={
                  seat.kind === "guest" ? () => onRemove(seat.key) : undefined
                }
                seat={seat}
                status={
                  seat.kind === "booker"
                    ? "Booking"
                    : seat.kind === "guest"
                      ? seat.onDuna
                        ? "On Duna"
                        : seat.channel === "text"
                          ? "By text"
                          : "By email"
                      : undefined
                }
              />
            ))}
          </Rally>
        </View>
      </Card>
      <View style={{ gap: tokens.space["2"] }}>
        <ActionRow
          detail="Frequent partners first, with Sand Rating and reliability"
          icon="users"
          onPress={onChoosePlayers}
          selected={duna > 0}
          testID="choose-duna-players"
          title={
            duna
              ? `${duna} Duna player${duna === 1 ? "" : "s"} added`
              : "Choose Duna players"
          }
        />
        <ActionButton
          icon="user-plus"
          kind="secondary"
          label="Invite someone"
          onPress={onInvite}
          testID="invite-someone"
        />
      </View>
      <View style={{ gap: tokens.space["2"] }}>
        <SectionLabel>Make it</SectionLabel>
        <Segmented
          label="Booking kind"
          onChange={onIntent}
          options={[
            {
              value: "private",
              title: "Private court",
              detail: "Just the people you add",
            },
            {
              value: "host",
              title: "Open match",
              detail: "Duna players can find it and ask to join",
            },
          ]}
          value={state.intent}
        />
      </View>
    </View>
  );
}

function PayStep({
  state,
  booker,
  courtCapacity,
  quote,
  quoteError,
  quoteRetry,
  listedMinor,
  listedCurrency,
  policy,
  signedOut,
  offer,
  timeZone,
  organizationName,
  onMode,
  onGuarantee,
  onRules,
  onPayBalance,
  onPolicy,
  consentPointed,
  matchQuote,
  matchRefusal,
  ratingProblem,
  onWay,
  onPlayers,
  onOpenMatchChoices,
  onMatchRules,
}: {
  readonly state: CourtFlowState;
  readonly booker: Booker;
  /** Set while the pay button points at "I agree". */
  readonly consentPointed?: number;
  /** The server's quote for an open match at this court and time. */
  readonly matchQuote: Loaded<OpenMatchQuote>;
  readonly matchRefusal?: {
    readonly message: string;
    readonly reference?: string;
  };
  readonly ratingProblem?: string;
  readonly onWay: (way: "court" | "open-match") => void;
  /** Back to "Who's playing" (sharing needs someone to share with). */
  readonly onPlayers: () => void;
  readonly onOpenMatchChoices: (choices: Partial<OpenMatchChoices>) => void;
  readonly onMatchRules: () => void;
  readonly courtCapacity?: number;
  readonly quote?: Parameters<typeof payLines>[0] & {
    readonly currency: string;
    readonly subtotalMinor: number;
    readonly memberRateApplied: boolean;
    readonly dunaPlusApplied: boolean;
  };
  readonly quoteError?: string;
  readonly quoteRetry: () => void;
  readonly listedMinor?: number;
  readonly listedCurrency?: string;
  readonly policy?: {
    readonly title: string;
    readonly refundBeforeHours?: number;
    readonly lateCancellation?: string;
    readonly requireFullScroll: boolean;
  };
  readonly signedOut: boolean;
  /** The server's shared-payment offer for this quote. */
  readonly offer?: SharedPaymentOffer;
  readonly timeZone: string;
  readonly organizationName: string;
  readonly onMode: (mode: "full" | "split") => void;
  readonly onGuarantee: (accepted: boolean) => void;
  readonly onRules: () => void;
  readonly onPayBalance: () => void;
  readonly onPolicy: () => void;
}) {
  const { colors, tokens } = useTheme();
  const choice = sharedChoice(offer);
  const notOffered = choice.kind === "not-offered";
  const owed =
    choice.kind === "balance-owed"
      ? choice.offer.balanceOwedMinor
      : choice.kind === "not-offered"
        ? choice.balanceOwedMinor
        : 0;
  const seats = rosterSeats({
    booker,
    guests: state.guests,
    ...(courtCapacity ? { capacity: courtCapacity } : {}),
  });
  const playing = seats.filter((seat) => seat.kind !== "open").length;
  const lines = quote ? payLines(quote, state.paymentMode) : undefined;
  const money = (minor: number) =>
    formatMoney(minor, quote?.currency ?? listedCurrency ?? "USD");
  const openMatch = state.way === "open-match";
  const court = !openMatch;
  return (
    <View style={{ gap: tokens.space["4"] }}>
      <Card>
        <SectionLabel>{`Who's playing · ${playing}`}</SectionLabel>
        <View style={[styles.avatarRow, { gap: tokens.space["2"] }]}>
          {seats.map((seat) =>
            seat.kind === "open" ? null : (
              <PersonAvatar
                key={seat.key}
                label={seat.kind === "booker" ? `${seat.name}, you` : seat.name}
                name={seat.name}
                photoUrl={seat.photoUrl}
                ring={seat.kind === "booker"}
                size={44}
              />
            ),
          )}
        </View>
        <Text tone="text-2" variant="phone-meta">
          {openMatch
            ? state.guests.length
              ? "In an open match nobody is in until they pay a place, you included. Share the match with the players you added so they can pay theirs."
              : "In an open match nobody is in until they pay a place, you included."
            : state.intent === "host"
              ? "An open match: Duna players can find it and ask to join. Invitations go out when you pay."
              : state.guests.length
                ? "Invitations go out when you pay."
                : "Just you for now. You can invite people after booking too."}
        </Text>
      </Card>
      <View
        accessibilityLabel="How to book"
        accessibilityRole="radiogroup"
        style={{ gap: tokens.space["2"] }}
      >
        <WayChoice
          detail={
            court && state.paymentMode === "full" && lines
              ? `${money(lines.payNowMinor)}, the whole court`
              : "You pay for the whole court"
          }
          onPress={() => onMode("full")}
          selected={court && state.paymentMode === "full"}
          testID="way-full"
          title="Pay everything"
        />
        <WayChoice
          detail={
            notOffered
              ? "Not offered by this club"
              : !state.guests.length
                ? "Add players first, then share with them"
                : court && state.paymentMode === "split" && lines
                  ? `${money(lines.payNowMinor)} now, split ${state.guests.length + 1} ways`
                  : `Split ${state.guests.length + 1} ways`
          }
          disabled={notOffered}
          onPress={() =>
            // Sharing needs someone to share with: back to the roster.
            state.guests.length === 0 ? onPlayers() : onMode("split")
          }
          selected={court && state.paymentMode === "split"}
          testID="way-split"
          title="Share the cost"
        />
        <WayChoice
          detail="Every player pays a place. Anyone on Duna can join."
          onPress={() => onWay("open-match")}
          selected={openMatch}
          testID="way-open-match"
          title="Start an open match"
        />
      </View>
      {openMatch ? (
        <OpenMatchCard
          choices={state.openMatch}
          onChoices={onOpenMatchChoices}
          onRules={onMatchRules}
          quote={matchQuote}
          ratingProblem={ratingProblem}
          refusal={matchRefusal}
        />
      ) : null}
      {court && notOffered && state.guests.length > 0 ? (
        <Notice title="Shared payment isn't offered here" tone="info">
          {`${organizationName} doesn't offer shared payment, so the booker pays for the whole court.`}
        </Notice>
      ) : null}
      {court && owed > 0 && quote ? (
        <Card testID="shared-balance-owed">
          <Notice
            title={`You owe ${formatMoneyMinor(owed, quote.currency)} at ${organizationName}`}
            tone="warning"
          >
            It is from an earlier shared booking. Pay it to keep sharing the
            cost here.
          </Notice>
          <SharedAction
            icon="pay"
            kind="secondary"
            label={`Pay ${formatMoneyMinor(owed, quote.currency)} balance`}
            onPress={onPayBalance}
            testID="shared-balance-pay"
          />
        </Card>
      ) : null}
      {court &&
      state.paymentMode === "split" &&
      quote &&
      (choice.kind === "offered" || choice.kind === "balance-owed") ? (
        <Rise>
          <RequirementAnchor
            message={AGREE_FIRST}
            pointedAt={state.guaranteeAccepted ? undefined : consentPointed}
            testID="shared-consent-anchor"
          >
            <Card testID="shared-payment">
              <SectionLabel>Sharing the cost</SectionLabel>
              <Text testID="shared-consent" variant="phone-body">
                {choice.offer.consentText}
              </Text>
              <View style={{ gap: tokens.space["2"] }}>
                <PriceLine
                  label="The most you could be charged"
                  value={capWords(choice.offer.capMinor, quote.currency)}
                  wrap
                />
                <PriceLine
                  label="Shares are due"
                  value={formatVenueDateTime(
                    new Date(choice.offer.shareDeadlineAt),
                    timeZone,
                  )}
                  wrap
                />
              </View>
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: colors.line,
                }}
              />
              <ToggleRow
                body="Required to share the cost"
                onChange={onGuarantee}
                title="I agree"
                value={state.guaranteeAccepted}
              />
              <View
                style={[styles.sharedLinks, { columnGap: tokens.space["4"] }]}
              >
                <QuietLink
                  label="How shared payment works"
                  onPress={onRules}
                  testID="shared-rules"
                />
                <QuietLink
                  icon="pay"
                  label="Pay in full instead"
                  onPress={() => onMode("full")}
                  testID="shared-pay-full"
                />
              </View>
            </Card>
          </RequirementAnchor>
        </Rise>
      ) : null}
      {openMatch ? null : (
        <Card testID="price">
          <SectionLabel>Price</SectionLabel>
          {quote && lines ? (
            <View style={{ gap: tokens.space["2"] }}>
              <PriceLine
                label={`Court · ${state.selection.durationMinutes} min`}
                value={money(quote.subtotalMinor)}
              />
              {lines.feeMinor > 0 ? (
                <PriceLine
                  label="Duna service fee"
                  value={money(lines.feeMinor)}
                />
              ) : null}
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: colors.line,
                }}
              />
              <PriceLine
                label="Court total"
                strong
                value={money(lines.totalMinor)}
              />
              {state.paymentMode === "split" &&
              lines.eachGuestMinor !== undefined ? (
                <>
                  <PriceLine
                    label="You pay now"
                    strong
                    value={money(lines.payNowMinor)}
                  />
                  <PriceLine
                    label={`Each of the other ${lines.shareCount - 1} pays`}
                    value={money(lines.eachGuestMinor)}
                  />
                </>
              ) : null}
              {quote.subtotalMinor > 0 &&
              (quote.memberRateApplied || quote.dunaPlusApplied) ? (
                <View style={[styles.row, { gap: tokens.space["2"] }]}>
                  <Icon color={colors.positive} name="verified" size="inline" />
                  <Text
                    style={styles.fill}
                    tone="positive"
                    variant="phone-meta"
                  >
                    {[
                      quote.memberRateApplied
                        ? "Member rate applied."
                        : undefined,
                      quote.dunaPlusApplied
                        ? "Duna Plus waives the service fee."
                        : undefined,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </Text>
                </View>
              ) : null}
              {listedMinor && listedMinor !== quote.subtotalMinor ? (
                <Text tone="text-2" variant="phone-meta">
                  {`The venue lists ${formatMoney(listedMinor, listedCurrency ?? quote.currency)} for this time. Your price above is what Duna charges.`}
                </Text>
              ) : null}
            </View>
          ) : quoteError ? (
            <ErrorState
              onRetry={quoteRetry}
              reference={quoteError}
              text="Duna couldn't confirm your price for this court."
              title="Price didn't load"
            />
          ) : (
            <View style={{ gap: tokens.space["2"] }}>
              {listedMinor ? (
                <PriceLine
                  label="The venue lists this time at"
                  value={formatMoney(listedMinor, listedCurrency ?? "USD")}
                />
              ) : null}
              <Text tone="text-2" variant="phone-meta">
                {signedOut
                  ? "Sign in to see your own price, with any member rate or Duna Plus benefit."
                  : "Confirming your price for this court…"}
              </Text>
            </View>
          )}
        </Card>
      )}
      {court && policy ? (
        <Card testID="policy">
          <ActionRow
            detail={[
              state.policyAccepted ? "Accepted" : "Required: read and accept",
              policy.refundBeforeHours !== undefined
                ? `Refund until ${policy.refundBeforeHours} hours before`
                : undefined,
              policy.lateCancellation,
            ]
              .filter(Boolean)
              .join(" · ")}
            icon={state.policyAccepted ? "success" : "policy"}
            onPress={onPolicy}
            selected={state.policyAccepted}
            testID="policy-open"
            title={policy.title}
          />
        </Card>
      ) : null}
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <Icon color={colors["text-2"]} name="pay" size="inline" />
        <Text style={styles.fill} tone="text-2" variant="phone-meta">
          {openMatch
            ? "Starting the match charges nothing. You pay your own place next, with Apple Pay or a card."
            : "Pay with Apple Pay or a card on the next sheet. Nothing is charged until you confirm there."}
        </Text>
      </View>
    </View>
  );
}

/**
 * "Start an open match": the format, the match type and an optional Sand
 * Rating range, then the server's quote (what a place costs, how many
 * players it needs) and Duna's own rule words for when the court is held,
 * released and the match cancelled, with this club's hours.
 */
function OpenMatchCard({
  choices,
  quote,
  ratingProblem,
  refusal,
  onChoices,
  onRules,
}: {
  readonly choices: OpenMatchChoices;
  readonly quote: Loaded<OpenMatchQuote>;
  readonly ratingProblem?: string;
  readonly refusal?: { readonly message: string; readonly reference?: string };
  readonly onChoices: (choices: Partial<OpenMatchChoices>) => void;
  readonly onRules: () => void;
}) {
  const { colors, tokens } = useTheme();
  const terms = quote.data ? openMatchTerms(quote.data) : undefined;
  return (
    <Rise>
      <Card testID="open-match">
        <SectionLabel>Open match</SectionLabel>
        <ChoiceChips
          label="Format"
          onChange={(format) => onChoices({ format })}
          options={MATCH_FORMATS}
          value={choices.format}
        />
        <ChoiceChips
          label="Match type"
          onChange={(matchType) => onChoices({ matchType })}
          options={[
            { value: "competitive", label: "Competitive" },
            { value: "casual", label: "Casual" },
          ]}
          value={choices.matchType}
        />
        <View style={{ gap: tokens.space["2"] }}>
          <Label>Sand Rating range (optional)</Label>
          <View style={[styles.ratingRow, { gap: tokens.space["3"] }]}>
            <View style={styles.ratingField}>
              <TextField
                keyboardType="decimal-pad"
                label="Lowest"
                maxLength={4}
                onChangeText={(ratingMinimum) => onChoices({ ratingMinimum })}
                placeholder="Any"
                testID="open-match-rating-min"
                value={choices.ratingMinimum}
              />
            </View>
            <View style={styles.ratingField}>
              <TextField
                keyboardType="decimal-pad"
                label="Highest"
                maxLength={4}
                onChangeText={(ratingMaximum) => onChoices({ ratingMaximum })}
                placeholder="Any"
                testID="open-match-rating-max"
                value={choices.ratingMaximum}
              />
            </View>
          </View>
          <Text
            accessibilityLiveRegion={ratingProblem ? "polite" : "none"}
            tone={ratingProblem ? "danger" : "text-2"}
            variant="phone-meta"
            weight={ratingProblem ? 600 : 400}
          >
            {ratingProblem ??
              "Players outside the range can still ask to join; you decide."}
          </Text>
        </View>
        <View
          style={{
            height: StyleSheet.hairlineWidth,
            backgroundColor: colors.line,
          }}
        />
        {terms && quote.data ? (
          <Rise trigger={`${choices.format}:${terms.place}`}>
            <View style={{ gap: tokens.space["3"] }} testID="open-match-quote">
              <View style={{ gap: tokens.space["2"] }}>
                <PriceLine label="A place" strong value={terms.place} />
                <PriceLine
                  label="Players needed"
                  value={String(quote.data.requiredPlayers)}
                />
                <Text tone="text-2" variant="phone-meta">
                  Every player, you included, pays a place to join.
                </Text>
              </View>
              {terms.rules.map((rule) => (
                <View key={rule.question} style={{ gap: tokens.space["1"] }}>
                  <Text
                    accessibilityRole="header"
                    variant="phone-meta"
                    weight={600}
                  >
                    {rule.question}
                  </Text>
                  <Text tone="text-2" variant="phone-meta">
                    {rule.answer}
                  </Text>
                </View>
              ))}
            </View>
          </Rise>
        ) : quote.error ? (
          <Refusal
            action={{ label: "Try again", onPress: quote.reload }}
            message={quote.error}
            reference={quote.reference}
          />
        ) : (
          <Text tone="text-2" variant="phone-meta">
            Confirming the price of a place…
          </Text>
        )}
        {refusal ? (
          <Refusal
            action={{ label: "See the price now", onPress: quote.reload }}
            message={refusal.message}
            reference={refusal.reference}
          />
        ) : null}
        <QuietLink
          label="How open matches work"
          onPress={onRules}
          testID="open-match-rules"
        />
      </Card>
    </Rise>
  );
}

/**
 * The match is listed: one moment on Night Court (the mark builds once, a
 * haptic lands with it), then straight on to the match's own checkout so
 * the host pays their place. The button stays for anyone who comes back.
 */
function MatchCreatedStep({
  created,
  whenText,
  onPayPlace,
  onClose,
}: {
  readonly created: CreatedOpenMatch;
  readonly whenText: string;
  readonly onPayPlace?: () => void;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const place = formatMoneyMinor(created.placePriceMinor, created.currency);
  const went = useRef(false);
  const goOn = useCallback(() => {
    if (went.current || !onPayPlace) return;
    went.current = true;
    onPayPlace();
  }, [onPayPlace]);
  // Straight on once the moment has landed; a tap goes sooner. With a
  // screen reader on nothing moves by itself: the button is the way on.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .catch(() => false)
      .then((reading) => {
        if (active && !reading) timer = setTimeout(goOn, 1_600);
      });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [goOn]);
  return (
    <ScrollView
      contentContainerStyle={{
        padding: tokens.space["4"],
        gap: tokens.space["4"],
      }}
      testID="flow-match-created"
    >
      <OutcomeMoment
        kind="done"
        onMarkBuilt={() => haptics.confirmed(1)}
        radius="card"
        size="hero"
        style={{ padding: tokens.space["5"] }}
      >
        <View style={{ gap: tokens.space["2"], alignItems: "center" }}>
          <Title>Your match is listed</Title>
          {whenText ? (
            <Text
              style={[styles.centreText, { color: colors["on-sf-muted"] }]}
              tabular
              variant="phone-body"
            >
              {whenText}
            </Text>
          ) : null}
          <Text
            style={[styles.centreText, { color: colors["on-sf-muted"] }]}
            variant="phone-body"
          >
            {`It needs ${created.requiredPlayers} players. Nobody is in until they pay a place, you included.`}
          </Text>
        </View>
      </OutcomeMoment>
      {onPayPlace ? (
        <ActionButton
          icon="pay"
          label={`Pay your place · ${place}`}
          onPress={() => {
            went.current = false;
            goOn();
          }}
          testID="flow-pay-place"
        />
      ) : null}
      <ActionButton kind="quiet" label="Close" onPress={onClose} />
    </ScrollView>
  );
}

function PriceLine({
  label,
  value,
  strong = false,
  wrap = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
  /** A long value (a date and time) goes under its label. */
  readonly wrap?: boolean;
}) {
  return (
    <View style={wrap ? styles.stacked : styles.rowBetween}>
      <Text
        style={wrap ? undefined : styles.fill}
        tone={strong ? "text" : "text-2"}
        variant="phone-body"
        weight={strong ? 600 : 400}
      >
        {label}
      </Text>
      <Text
        tabular
        variant={strong ? "phone-heading" : "phone-body"}
        weight={600}
      >
        {value}
      </Text>
    </View>
  );
}

const CONFIRMING_STEPS = [
  "Payment received",
  "Securing your court",
  "Creating the match and invitations",
] as const;

function ConfirmingStep({
  phase,
  slow,
  intent,
  venueName,
}: {
  readonly phase: number;
  readonly slow: boolean;
  readonly intent: "private" | "host";
  readonly venueName: string;
}) {
  const { colors, tokens } = useTheme();
  const steps = [
    CONFIRMING_STEPS[0],
    CONFIRMING_STEPS[1],
    intent === "host" ? CONFIRMING_STEPS[2] : "Sending invitations",
  ];
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.confirming,
        { padding: tokens.space["6"], gap: tokens.space["6"] },
      ]}
      testID="flow-confirming"
    >
      <ReservationCrest done={phase} size={120} />
      <View style={{ alignItems: "center", gap: tokens.space["2"] }}>
        <Title>Confirming your court</Title>
        <Text style={styles.centerText} tone="text-2" variant="phone-body">
          {`Duna is holding your time at ${venueName}.`}
        </Text>
      </View>
      <View style={{ gap: tokens.space["3"], alignSelf: "stretch" }}>
        {steps.map((label, index) => {
          const done = index < phase;
          const current = index === phase;
          return (
            <View
              accessibilityLabel={`${label}${done ? ", done" : current ? ", in progress" : ", waiting"}`}
              accessible
              key={label}
              style={[styles.row, { gap: tokens.space["3"], minHeight: 32 }]}
            >
              <View
                style={[
                  styles.stepMark,
                  {
                    backgroundColor: done ? tokens.brand.dune : "transparent",
                    borderColor:
                      done || current
                        ? tokens.brand.dune
                        : colors["line-strong"],
                  },
                ]}
              >
                {done ? (
                  <Icon
                    color={tokens.brand["night-court"]}
                    name="check"
                    size="chip"
                  />
                ) : null}
              </View>
              <Text
                tone={done || current ? "text" : "text-3"}
                variant="phone-body"
                weight={current ? 600 : 400}
              >
                {label}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={styles.centerText} tone="text-2" variant="phone-meta">
        {slow
          ? "This is taking longer than usual, probably a slow connection. Keep Duna open; your payment won't be taken twice."
          : "Keep Duna open for a moment."}
      </Text>
    </View>
  );
}

function FailedStep({
  failure,
  onRetry,
  onClose,
  onPlans,
  onNewTime,
}: {
  readonly onNewTime: () => void;
  readonly failure: {
    readonly message: string;
    readonly money: MoneyOutcome;
    readonly reference?: string;
  };
  readonly onRetry: () => void;
  readonly onClose: () => void;
  readonly onPlans?: () => void;
}) {
  const { colors, tokens } = useTheme();
  const pending = failure.money === "received-pending";
  return (
    <ScrollView
      contentContainerStyle={{
        padding: tokens.space["6"],
        gap: tokens.space["4"],
      }}
      testID="flow-failed"
    >
      <ReservationCrest done={pending ? 1 : 0} failed={!pending} size={88} />
      <Title>{pending ? "Still confirming" : "That didn't go through"}</Title>
      {!pending ? (
        <Text tone="text-2" variant="phone-body">
          {failure.message}
        </Text>
      ) : null}
      <View
        style={{
          gap: tokens.space["1"],
          padding: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          backgroundColor:
            failure.money === "not-charged" || failure.money === "refunded"
              ? colors["positive-wash"]
              : colors["warning-wash"],
        }}
      >
        <SectionLabel>Your money</SectionLabel>
        <Text variant="phone-body" weight={600}>
          {MONEY_WORDS[failure.money]}
        </Text>
      </View>
      {failure.reference ? (
        <Text selectable tone="text-2" variant="phone-meta">
          {`Reference ${failure.reference}`}
        </Text>
      ) : null}
      {pending ? (
        onPlans ? (
          <ActionButton label="See it in Plans" onPress={onPlans} />
        ) : null
      ) : failure.money === "not-charged" ? (
        <>
          <ActionButton
            label="Try again"
            onPress={onRetry}
            testID="flow-retry"
          />
          <ActionButton
            kind="secondary"
            label="Choose another time"
            onPress={onNewTime}
          />
        </>
      ) : null}
      <ActionButton
        kind={pending ? "primary" : "quiet"}
        label="Close"
        onPress={onClose}
      />
    </ScrollView>
  );
}

const STATUS_WORDS: Readonly<Record<string, string>> = {
  organizer: "Booked it",
  invited: "Invited",
  accepted: "In",
  "payment-pending": "Share to pay",
  paid: "Paid",
  declined: "Declined",
  cancelled: "Cancelled",
};

function ConfirmedStep({
  booking,
  booker,
  guests,
  intent,
  venue,
  courtName,
  onDone,
  onOpenMatch,
  onViewBooking,
}: {
  readonly booking: ConfirmedBooking;
  readonly booker: Booker;
  readonly guests: readonly BookingParticipant[];
  readonly intent: "private" | "host";
  readonly venue: {
    readonly id: string;
    readonly name: string;
    readonly city: string;
    readonly region: string;
    readonly timezone: string;
    readonly organizationName: string;
    readonly address?: string;
    readonly latitude?: number;
    readonly longitude?: number;
  };
  readonly courtName: string;
  readonly onDone: () => void;
  readonly onOpenMatch?: (matchId: string, matchSlug: string) => void;
  readonly onViewBooking?: (bookingId: string) => void;
}) {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const [note, setNote] = useState<string>();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [toInvite, setToInvite] = useState<readonly PersonSummary[]>([]);
  const [invitedIds, setInvitedIds] = useState<readonly string[]>([]);
  const [sending, setSending] = useState(false);
  const day = dayOf(booking.startsAt, venue.timezone);
  const time = timeRange(booking.startsAt, booking.endsAt, venue.timezone);
  const place = [venue.address ?? `${venue.city}, ${venue.region}`].join("");
  const link = booking.match
    ? matchUrl(dunaWebUrl, booking.match.slug)
    : `${dunaWebUrl}/venues/${venue.id}`;
  const directions = directionsUrl({
    name: venue.name,
    ...(venue.latitude !== undefined ? { latitude: venue.latitude } : {}),
    ...(venue.longitude !== undefined ? { longitude: venue.longitude } : {}),
    ...(venue.address ? { address: venue.address } : {}),
  });
  const title = booking.match
    ? "Match ready"
    : booking.complete
      ? "Court booked"
      : "Your share is paid";
  // Other players' shares still to pay, as the checkout's roster has them.
  const sharesOpen = booking.participants.filter(
    (entry) => entry.status === "payment-pending" && entry.shareAmountMinor > 0,
  ).length;

  // The checkout's roster has names, not numbers: the booker's own entry
  // (still on this phone) supplies the number or email to address it to.
  const contactFor = (displayName: string) => {
    const guest = guests.find(
      (entry) =>
        !entry.personId &&
        (entry.name ?? entry.phoneE164 ?? entry.email) === displayName,
    );
    return guest
      ? {
          ...(guest.phoneE164 ? { phone: guest.phoneE164 } : {}),
          ...(guest.email ? { email: guest.email } : {}),
        }
      : undefined;
  };
  const [inviteStates, setInviteStates] = useState<
    Readonly<Record<string, InviteState>>
  >({});

  const people = useMemo(() => {
    const byPerson = new Map(
      guests.flatMap((guest) =>
        guest.personId ? [[guest.personId, guest] as const] : [],
      ),
    );
    const rows = booking.participants
      .filter((entry) => entry.role !== "organizer")
      .map((entry) => ({
        key: entry.id,
        name: entry.displayName,
        photoUrl: entry.personId
          ? byPerson.get(entry.personId)?.person?.avatarUrl
          : undefined,
        status:
          entry.status === "payment-pending" && entry.shareAmountMinor > 0
            ? `${formatMoney(entry.shareAmountMinor, booking.currency)} to pay`
            : (STATUS_WORDS[entry.status] ?? "Invited"),
        inviteToken: entry.personId ? undefined : entry.inviteToken,
        contact: entry.personId ? undefined : contactFor(entry.displayName),
        shareMinor: entry.shareAmountMinor,
      }));
    // The checkout's own roster when it sent one; else the people added.
    if (rows.length > 0 || guests.length === 0) return rows;
    return guests.map((guest) => ({
      key: guestKey(guest) ?? guest.name ?? "guest",
      name:
        guest.person?.displayName ??
        guest.name ??
        guest.phoneE164 ??
        guest.email ??
        "Player",
      photoUrl: guest.person?.avatarUrl,
      status: "Invited",
      inviteToken: undefined,
      contact: undefined,
      shareMinor: 0,
    }));
  }, [booking.currency, booking.participants, guests]);

  const share = async () => {
    haptics.selection();
    try {
      await Share.share({
        title: `${venue.name} · ${day}`,
        message: buildBookingShareMessage({
          title: booking.match?.title ?? `Court at ${venue.name}`,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          timezone: venue.timezone,
          organizationName: venue.organizationName,
          locationName: venue.name,
          ...(venue.address ? { address: venue.address } : {}),
          courtName,
          playerNames: [booker.name, ...people.map((person) => person.name)],
          detailsUrl: link,
        }),
        url: link,
      });
    } catch (reason) {
      setNote(
        `Sharing didn't open. Reference ${report(reason, { event: "player.court.share_failed" })}.`,
      );
    }
  };

  type Invitee = (typeof people)[number];
  const messageFor = (person: Invitee) =>
    person.inviteToken
      ? inviteMessage({
          organizerName: booker.name,
          what: booking.match ? "a beach volleyball match" : "a beach court",
          place: venue.name,
          when: `${shortDay(booking.startsAt, venue.timezone)} ${timeOf(booking.startsAt, venue.timezone)}`,
          url: bookingInviteUrl(dunaWebUrl, person.inviteToken),
        })
      : undefined;

  /** Opens the person's own app; Duna can say it opened, never that it sent. */
  const openInvite = async (
    person: Invitee,
    how: "messages" | "whatsapp" | "mail" | "share",
  ) => {
    const body = messageFor(person);
    if (!body) return;
    haptics.selection();
    try {
      if (how === "share") {
        const result = await Share.share({ message: body });
        if (result.action === Share.sharedAction)
          setInviteStates((current) => ({
            ...current,
            [person.key]: "shared",
          }));
        return;
      }
      const url =
        how === "messages"
          ? person.contact?.phone
            ? smsUrl([person.contact.phone], body, Platform.OS)
            : undefined
          : how === "whatsapp"
            ? person.contact?.phone
              ? whatsappUrl(person.contact.phone, body)
              : undefined
            : person.contact?.email
              ? mailtoUrl(
                  person.contact.email,
                  `${venue.name}, ${shortDay(booking.startsAt, venue.timezone)}`,
                  body,
                )
              : undefined;
      if (!url) return;
      await Linking.openURL(url);
      setInviteStates((current) => ({
        ...current,
        [person.key]:
          how === "messages"
            ? "opened-messages"
            : how === "whatsapp"
              ? "opened-whatsapp"
              : "opened-mail",
      }));
    } catch (reason) {
      setNote(
        how === "messages"
          ? "Messages isn't available on this device. Try WhatsApp or Share another way."
          : `That app didn't open. Reference ${report(reason, { event: "player.court.invite_open_failed" })}.`,
      );
    }
  };

  /** One group message, only when the person chooses it. */
  const textEveryone = async () => {
    const phones = people.flatMap((person) =>
      person.inviteToken && person.contact?.phone ? [person] : [],
    );
    if (phones.length < 2) return;
    // One shared link per person would mix up claims: the group message
    // carries the booking link; each person still has their own seat.
    const body = inviteMessage({
      organizerName: booker.name,
      what: booking.match ? "a beach volleyball match" : "a beach court",
      place: venue.name,
      when: `${shortDay(booking.startsAt, venue.timezone)} ${timeOf(booking.startsAt, venue.timezone)}`,
      url: link,
    });
    const url = smsUrl(
      phones.map((person) => person.contact!.phone!),
      body,
      Platform.OS,
    );
    if (!url) return;
    haptics.selection();
    try {
      await Linking.openURL(url);
      setInviteStates((current) => ({
        ...current,
        ...Object.fromEntries(
          phones.map((person) => [person.key, "opened-messages" as const]),
        ),
      }));
    } catch {
      setNote(
        "Messages isn't available on this device. Try WhatsApp or Share another way.",
      );
    }
  };

  const calendar = async () => {
    haptics.selection();
    try {
      const outcome = await addToCalendar({
        title: booking.match?.title ?? `Beach court · ${venue.name}`,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        location: [venue.name, venue.address].filter(Boolean).join(", "),
        notes: `${courtName}. Booked on Duna.`,
        url: link,
      });
      if (outcome === "saved") {
        haptics.confirmed(0);
        setNote("Added to your calendar.");
      } else if (outcome === "denied")
        setNote(
          "Calendar access is off for Duna. Turn it on in Settings to add bookings.",
        );
      else if (outcome === "unavailable")
        setNote("No calendar on this phone takes new events.");
    } catch (reason) {
      setNote(
        `The calendar didn't open. Reference ${report(reason, { event: "player.court.calendar_failed" })}.`,
      );
    }
  };

  const sendInvites = async () => {
    const client = runtime.mode === "live" ? runtime.client : undefined;
    if (!client || !booking.match || toInvite.length === 0) return;
    setSending(true);
    try {
      const result = await client.player.invitePickupPlayers.mutate({
        pickupSessionId: booking.match.id,
        personIds: toInvite.map((person) => person.id),
        idempotencyKey: Crypto.randomUUID(),
      });
      haptics.confirmed(1);
      setInvitedIds((current) => [...current, ...result.invitedPersonIds]);
      setNote(
        `${result.invitedPersonIds.length} invitation${result.invitedPersonIds.length === 1 ? "" : "s"} sent.${result.alreadyActivePersonIds.length ? ` ${result.alreadyActivePersonIds.length} already in.` : ""}`,
      );
      setToInvite([]);
    } catch (reason) {
      haptics.refused();
      setNote(
        `Invitations didn't send. Reference ${report(reason, { event: "player.court.invite_more_failed" })}.`,
      );
    } finally {
      setSending(false);
    }
  };

  const actions: readonly {
    readonly icon: GlyphName;
    readonly label: string;
    readonly onPress?: () => void;
    readonly testID: string;
  }[] = [
    {
      icon: "send",
      label: "Share",
      onPress: () => void share(),
      testID: "confirmed-share",
    },
    {
      icon: "calendar",
      label: "Calendar",
      onPress: () => void calendar(),
      testID: "confirmed-calendar",
    },
    {
      icon: "directions",
      label: "Directions",
      ...(directions ? { onPress: () => void openDirections(directions) } : {}),
      testID: "confirmed-directions",
    },
    {
      icon: "user-plus",
      label: "Invite more",
      onPress: () => {
        haptics.selection();
        if (booking.match) setInviteOpen(true);
        else void share();
      },
      testID: "confirmed-invite",
    },
  ];

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: tokens.space["8"] }}
      testID="flow-confirmed"
    >
      <ThemeOverride theme="dark">
        <View
          style={{
            backgroundColor: tokens.brand["night-court"],
            paddingHorizontal: tokens.space["5"],
            paddingTop: tokens.space["6"],
            paddingBottom: tokens.space["6"],
            gap: tokens.space["3"],
          }}
        >
          <View style={styles.rowBetween}>
            <ReservationCrest done={3} size={56} />
            <Pressable
              accessibilityLabel="Done"
              accessibilityRole="button"
              hitSlop={8}
              onPress={onDone}
              style={({ pressed }) => [
                styles.headerButton,
                { opacity: pressed ? 0.6 : 1 },
              ]}
              testID="confirmed-done"
            >
              <Text
                style={{ color: tokens.brand.dune }}
                variant="phone-body"
                weight={600}
              >
                Done
              </Text>
            </Pressable>
          </View>
          <Rise>
            <View style={{ gap: tokens.space["1"] }}>
              <Text
                family="mono"
                style={{ color: tokens.brand.dune }}
                variant="micro"
              >
                {booking.match
                  ? "CONFIRMED · OPEN MATCH"
                  : booking.complete && booking.shared && sharesOpen > 0
                    ? "CONFIRMED · SHARES OPEN"
                    : booking.complete
                      ? "CONFIRMED"
                      : "HELD FOR YOUR PLAYERS"}
              </Text>
              <Title>{title}</Title>
              <Text variant="phone-body" weight={600}>
                {`${day} · ${time}`}
              </Text>
              <Text tone="text-2" variant="phone-body">
                {`${venue.name} · ${courtName}`}
              </Text>
            </View>
          </Rise>
        </View>
      </ThemeOverride>
      <View style={{ padding: tokens.space["4"], gap: tokens.space["4"] }}>
        <View style={[styles.actions, { gap: tokens.space["2"] }]}>
          {actions.map((action) => (
            <Pressable
              accessibilityLabel={
                action.label === "Calendar" ? "Add to calendar" : action.label
              }
              accessibilityRole="button"
              accessibilityState={{ disabled: !action.onPress }}
              disabled={!action.onPress}
              key={action.label}
              onPress={action.onPress}
              style={({ pressed }) => [
                styles.action,
                {
                  borderRadius: tokens.radius.xl,
                  backgroundColor: colors.surface,
                  borderColor: colors.line,
                  gap: tokens.space["1"],
                  opacity: !action.onPress ? 0.45 : pressed ? 0.7 : 1,
                },
              ]}
              testID={action.testID}
            >
              <Icon color={colors.text} name={action.icon} size="nav" />
              <Text numberOfLines={1} variant="phone-meta" weight={600}>
                {action.label}
              </Text>
            </Pressable>
          ))}
        </View>
        {note ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="text-2"
            variant="phone-meta"
          >
            {note}
          </Text>
        ) : null}
        <Card testID="confirmed-players">
          <SectionLabel>{`Playing · ${people.length + 1}`}</SectionLabel>
          <PersonLine
            name={booker.name}
            photoUrl={booker.photoUrl}
            ring
            status="You booked it"
          />
          {people.map((person) => (
            <View key={person.key} style={{ gap: tokens.space["2"] }}>
              <PersonLine
                name={person.name}
                photoUrl={person.photoUrl}
                status={
                  person.inviteToken
                    ? `${INVITE_STATE_WORDS[inviteStates[person.key] ?? "ready"]}${person.shareMinor > 0 ? ` · pays ${formatMoney(person.shareMinor, booking.currency)}` : ""}`
                    : person.status
                }
              />
              {person.inviteToken ? (
                <View
                  style={[styles.inviteActions, { gap: tokens.space["2"] }]}
                >
                  {person.contact?.phone ? (
                    <InvitePill
                      icon="phone-bubble"
                      label="Message"
                      name={person.name}
                      onPress={() => void openInvite(person, "messages")}
                      primary
                    />
                  ) : person.contact?.email ? (
                    <InvitePill
                      icon="mail"
                      label="Email"
                      name={person.name}
                      onPress={() => void openInvite(person, "mail")}
                      primary
                    />
                  ) : null}
                  {person.contact?.phone &&
                  whatsappUrl(person.contact.phone, "x") ? (
                    <InvitePill
                      icon="message"
                      label="WhatsApp"
                      name={person.name}
                      onPress={() => void openInvite(person, "whatsapp")}
                    />
                  ) : null}
                  <InvitePill
                    icon="send"
                    label="Share another way"
                    name={person.name}
                    onPress={() => void openInvite(person, "share")}
                  />
                </View>
              ) : null}
            </View>
          ))}
          {invitedIds.length ? (
            <Text tone="positive" variant="phone-meta">
              {`${invitedIds.length} more invited from Duna.`}
            </Text>
          ) : null}
          {toInvite.length ? (
            <View style={{ gap: tokens.space["2"] }}>
              <View style={[styles.avatarRow, { gap: tokens.space["2"] }]}>
                {toInvite.map((person) => (
                  <PersonAvatar
                    key={person.id}
                    label={person.displayName}
                    name={person.displayName}
                    photoUrl={person.avatarUrl}
                    size={36}
                  />
                ))}
              </View>
              <ActionButton
                busy={sending}
                label={`Send ${toInvite.length} invitation${toInvite.length === 1 ? "" : "s"}`}
                onPress={() => void sendInvites()}
                testID="confirmed-send-invites"
              />
            </View>
          ) : null}
          {people.some((person) => person.inviteToken) ? (
            <Text tone="text-2" variant="phone-meta">
              You send each invitation from your own phone: Duna opens the app
              with the words and their link filled in, and you press Send.
            </Text>
          ) : null}
          {people.filter(
            (person) => person.inviteToken && person.contact?.phone,
          ).length > 1 ? (
            <ActionButton
              icon="users"
              kind="secondary"
              label="Message everyone in one group"
              onPress={() => void textEveryone()}
            />
          ) : null}
        </Card>
        <Card>
          <SectionLabel>Booking</SectionLabel>
          <Fact icon="calendar" label="When" value={`${day}, ${time}`} />
          <Fact
            icon="court"
            label="Court"
            value={`${courtName} · ${venue.name}`}
          />
          <Fact icon="pin" label="Where" value={place} />
          <Fact icon="venue" label="Club" value={venue.organizationName} />
          <Fact
            icon="pay"
            label={
              booking.paymentMode === "split" ? "You paid (your share)" : "Paid"
            }
            value={
              booking.paidMinor === 0
                ? "No charge"
                : booking.paymentMode === "split"
                  ? `${formatMoney(booking.paidMinor, booking.currency)} of ${formatMoney(booking.totalMinor, booking.currency)}`
                  : formatMoney(booking.paidMinor, booking.currency)
            }
          />
          {booking.shared ? (
            <View
              style={[styles.row, { gap: tokens.space["2"] }]}
              testID="confirmed-shared"
            >
              <Icon color={colors["text-2"]} name="schedule" size="inline" />
              <Text style={styles.fill} tone="text-2" variant="phone-meta">
                {`Your court is confirmed. ${
                  sharesOpen > 0
                    ? `${sharesOpen} ${sharesOpen === 1 ? "share is" : "shares are"} still open. `
                    : ""
                }Shares are due ${formatVenueDateTime(new Date(booking.shared.shareDeadlineAt), venue.timezone)}; you are charged any share still unpaid then. Each person has their own secure link.`}
              </Text>
            </View>
          ) : booking.awaitingParticipants ? (
            <Text tone="warning" variant="phone-meta">
              Each person has their own secure link to pay their share.
            </Text>
          ) : null}
        </Card>
        {venue.latitude !== undefined && venue.longitude !== undefined ? (
          <VenueMap
            latitude={venue.latitude}
            longitude={venue.longitude}
            name={venue.name}
            {...(directions
              ? { onPress: () => void openDirections(directions) }
              : {})}
          />
        ) : null}
        {booking.match && onOpenMatch ? (
          <ActionButton
            kind="secondary"
            label="Open the match"
            onPress={() => onOpenMatch(booking.match!.id, booking.match!.slug)}
          />
        ) : null}
        {onViewBooking ? (
          <ActionButton
            kind="secondary"
            label="View booking"
            onPress={() => onViewBooking(booking.bookingId)}
            testID="confirmed-view-booking"
          />
        ) : null}
        <Text style={styles.centerText} tone="text-2" variant="phone-meta">
          {`It's in Play, under Plans${intent === "host" ? ", with the match" : ""}.`}
        </Text>
        <ActionButton label="Done" onPress={onDone} />
      </View>
      {booking.match ? (
        <DunaPlayersSheet
          excludedPersonIds={[
            ...(booker.personId ? [booker.personId] : []),
            ...guests.flatMap((guest) =>
              guest.personId ? [guest.personId] : [],
            ),
            ...invitedIds,
          ]}
          maxSelected={10}
          onChange={setToInvite}
          onClose={() => setInviteOpen(false)}
          selected={toInvite}
          visible={inviteOpen}
        />
      ) : null}
    </ScrollView>
  );
}

function InvitePill({
  icon,
  label,
  name,
  onPress,
  primary = false,
}: {
  readonly icon: GlyphName;
  readonly label: string;
  readonly name: string;
  readonly onPress: () => void;
  readonly primary?: boolean;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Pressable
      accessibilityHint="Opens the app with the invitation filled in; you press Send"
      accessibilityLabel={`${label}: invite ${name}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        {
          flexDirection: "row",
          gap: tokens.space["1"],
          borderRadius: tokens.radius.pill,
          borderColor: primary ? colors.action : colors["line-strong"],
          backgroundColor: primary ? colors.action : "transparent",
          paddingHorizontal: tokens.space["3"],
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Icon
        color={primary ? colors["on-action"] : colors.text}
        name={icon}
        size="inline"
      />
      <Text
        style={primary ? { color: colors["on-action"] } : undefined}
        variant="phone-meta"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function PersonLine({
  name,
  photoUrl,
  status,
  ring = false,
  action,
}: {
  readonly name: string;
  readonly photoUrl?: string;
  readonly status: string;
  readonly ring?: boolean;
  readonly action?: { readonly label: string; readonly onPress: () => void };
}) {
  const { colors, tokens } = useTheme();
  return (
    <View style={[styles.row, { gap: tokens.space["3"], minHeight: 52 }]}>
      <PersonAvatar name={name} photoUrl={photoUrl} ring={ring} size={44} />
      <View style={styles.fill}>
        <Text numberOfLines={1} variant="phone-body" weight={600}>
          {name}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {status}
        </Text>
      </View>
      {action ? (
        <Pressable
          accessibilityLabel={`${action.label} to ${name}`}
          accessibilityRole="button"
          onPress={action.onPress}
          style={({ pressed }) => [
            styles.pill,
            {
              borderRadius: tokens.radius.pill,
              borderColor: colors["line-strong"],
              paddingHorizontal: tokens.space["3"],
              opacity: pressed ? 0.6 : 1,
            },
          ]}
        >
          <Text variant="phone-meta" weight={600}>
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stacked: { gap: 2 },
  sharedLinks: { flexDirection: "row", flexWrap: "wrap" },
  ratingRow: { flexDirection: "row", flexWrap: "wrap" },
  ratingField: { flexGrow: 1, flexBasis: 120 },
  centreText: { textAlign: "center" },
  fillCenter: { flex: 1, textAlign: "center" },
  center: { flex: 1, justifyContent: "center" },
  centerText: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headerRow: { flexDirection: "row", alignItems: "center", minHeight: 52 },
  headerButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  chosen: { flexDirection: "row", alignItems: "center", minHeight: 56 },
  chosenStacked: { flexDirection: "column", alignItems: "flex-start" },
  seats: { flexDirection: "row", flexWrap: "wrap" },
  avatarRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  confirming: { flex: 1, alignItems: "center", justifyContent: "center" },
  stepMark: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: { flexDirection: "row", flexWrap: "wrap" },
  action: {
    flexGrow: 1,
    flexBasis: 72,
    minHeight: 72,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 4,
  },
  inviteActions: { flexDirection: "row", flexWrap: "wrap", paddingLeft: 56 },
  pill: {
    minHeight: 36,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
