"use client";

import { formatPhone, readContact } from "@duna/core/phone";
import { FinishFlow } from "@/components/player/flow/finish-flow-links";
import type {
  CourtAvailability,
  CourtBookingInventory,
  CourtCheckoutQuote,
} from "@duna/api";
import {
  SHARED_BOOKING_DEFAULTS,
  decideOpenMatchCourt,
  formatMoney,
  formatMoneyMinor,
  formatVenueDateTime,
  openMatchCourtLine,
  sharedBookingRules,
  type PersonSummary,
} from "@duna/core";
import { report } from "@duna/observability";
import { priceConsumerOrder } from "@duna/pricing";
import {
  Button,
  buttonClassName,
  Checkbox,
  ContactInput,
  createIdempotencyKey,
  DatePicker,
  DayStrip,
  FloatingBar,
  Icon,
  Input,
  Notice,
  Sheet,
  SheetContent,
} from "@duna/ui/tideline";
import {
  payButton,
  type CheckoutRequirement,
} from "@duna/tideline-core/pay-button";
import {
  calendarHref,
  directionsHref,
} from "@/components/checkout/confirmation-links";
import Link from "@/components/site/site-link";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  courtCheckoutStatusAction,
  createAvailabilityAlertAction,
  createOpenMatchAction,
  loadCourtAvailabilityAction,
  loadSharedBookingAction,
  quoteCourtCheckoutAction,
  quoteOpenMatchAction,
  startCourtCheckoutAction,
} from "./court-actions";
import {
  OPEN_MATCH_FORMATS,
  openMatchRatingRange,
  type OpenMatchFormat,
} from "./open-match-model";
import { groupWords } from "./results";
import {
  BookingInvites,
  type BookingInviteSeat,
} from "../player/invite/booking-invites";
import { RulesLink } from "../player/shared/rules-dialog";
import { DemoPaymentNote } from "../checkout/demo-payment-note";
import { SharedBookingCard } from "../player/shared/shared-booking-card";
import type { SharedBooking } from "../player/shared/shared-model";

type InvitedPlayer = {
  readonly key: string;
  readonly personId?: string;
  readonly name: string;
  readonly email?: string;
  readonly phoneE164?: string;
};

function displayDate(date: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

function displayTime(localDateTime: string) {
  const [hours, minutes] = localDateTime.slice(11).split(":").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2020, 0, 1, hours ?? 0, minutes ?? 0)));
}

function instantTime(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(instant));
}

function zoneWords(timeZone: string) {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "short",
  })
    .formatToParts(new Date())
    .find((part) => part.type === "timeZoneName")?.value;
  return name ? `Times are local (${name})` : "Times are local";
}

function fahrenheit(celsius: number) {
  return Math.round((celsius * 9) / 5 + 32);
}

type OpenMatchQuote = Extract<
  Awaited<ReturnType<typeof quoteOpenMatchAction>>,
  { readonly ok: true }
>["quote"];

/** The two answers of Duna's open-match rules a host reads before creating. */
const OPEN_MATCH_QUESTIONS = [
  "When is the court held, and when is it released?",
  "When is an open match cancelled?",
];

export interface CourtBookingProps {
  readonly inventory: CourtBookingInventory;
  /** YYYY-MM-DDTHH:mm at the venue. */
  readonly defaultLocalStartsAt: string;
  readonly defaultDurationMinutes?: number;
  /** Signed out: browse days, times and prices, then sign in to book here. */
  readonly guest?: boolean;
  readonly bookingSubjects?: readonly PersonSummary[];
  readonly suggestedPlayers?: readonly PersonSummary[];
  readonly isDunaPlus?: boolean;
  readonly initialCheckoutSessionId?: string;
  readonly initialNotice?: string;
  readonly initialCheckoutIntent?: "host";
}

/**
 * Book a court: a day, a length and an open start, the courts free then and
 * any open match already forming at that time (in the shared group words).
 * Signed out, every choice travels through sign-in and back to this same
 * place; signed in, the review restates the court, the time, who pays what
 * and the venue's cancellation policy, and checkout holds the court with an
 * idempotency key before the person pays on the secure payment page. The
 * third way to book is an open match: public, no court held yet, and every
 * player (the host too) pays a place on the match page.
 */
export function CourtBooking({
  inventory,
  defaultLocalStartsAt,
  defaultDurationMinutes,
  guest = false,
  bookingSubjects = [],
  suggestedPlayers = [],
  isDunaPlus = false,
  initialCheckoutSessionId,
  initialNotice,
  initialCheckoutIntent,
}: CourtBookingProps) {
  const venue = inventory.venue;
  const firstCourt =
    inventory.courts.find((court) => court.pricing) ?? inventory.courts[0];
  const firstDuration =
    firstCourt?.durationOptionsMinutes[0] ??
    firstCourt?.minimumDurationMinutes ??
    60;
  const durationOptions = useMemo(
    () =>
      [
        ...new Set(
          inventory.courts.flatMap((court) => court.durationOptionsMinutes),
        ),
      ].sort((left, right) => left - right),
    [inventory.courts],
  );
  const [selectedDate, setSelectedDate] = useState(
    defaultLocalStartsAt.slice(0, 10),
  );
  const [durationMinutes, setDurationMinutes] = useState(
    defaultDurationMinutes && durationOptions.includes(defaultDurationMinutes)
      ? defaultDurationMinutes
      : firstDuration,
  );
  const [availability, setAvailability] = useState<CourtAvailability>();
  const [loadFailed, setLoadFailed] = useState<string>();
  const [selectedLocalStart, setSelectedLocalStart] = useState("");
  const [courtId, setCourtId] = useState("");
  const [subjectPersonId, setSubjectPersonId] = useState(
    bookingSubjects[0]?.id ?? "",
  );
  const [paymentMode, setPaymentMode] = useState<"full" | "split">("full");
  const [players, setPlayers] = useState<readonly InvitedPlayer[]>([]);
  const [inviteValue, setInviteValue] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  // The review sheet takes about half a second to slide away, and until it
  // has gone a press on the page beneath counts as a press on its scrim and
  // does nothing. So what follows the review (the confirmation and its
  // links) is shown once the sheet has left, never while it is leaving.
  const [reviewMounted, setReviewMounted] = useState(false);
  const reviewRef = useCallback(
    (node: HTMLElement | null) => setReviewMounted(node !== null),
    [],
  );
  const reviewGone = !reviewOpen && !reviewMounted;
  // The third way to book: an open match where every player pays a place.
  const [openWay, setOpenWay] = useState(false);
  const [format, setFormat] = useState<OpenMatchFormat>("2s");
  const [matchType, setMatchType] = useState<"casual" | "competitive">(
    "casual",
  );
  const [ratingLow, setRatingLow] = useState("");
  const [ratingHigh, setRatingHigh] = useState("");
  const [openQuote, setOpenQuote] = useState<OpenMatchQuote>();
  const [openQuoteError, setOpenQuoteError] = useState<string>();
  const [chargeLines, setChargeLines] = useState<
    readonly { readonly label: string; readonly amountMinor: number }[]
  >([]);
  const [policyAccepted, setPolicyAccepted] = useState(false);
  // Sharing: the owner's agreement to cover unpaid shares, up to the cap.
  const [guaranteeAccepted, setGuaranteeAccepted] = useState(false);
  const [sharedBooking, setSharedBooking] = useState<SharedBooking>();
  const [pointed, setPointed] = useState<string>();
  // The confirmed court, so the page ends on the booking.
  const [confirmed, setConfirmed] = useState<{
    readonly bookingId?: string;
    readonly startsAt?: string;
    readonly endsAt?: string;
    readonly demoPaymentSimulated?: boolean;
  }>();
  const [policyScrolled, setPolicyScrolled] = useState(false);
  const [notice, setNotice] = useState(initialNotice ?? "");
  const [checkoutSessionId] = useState(initialCheckoutSessionId);
  const [inviteSeats, setInviteSeats] = useState<readonly BookingInviteSeat[]>(
    [],
  );
  const [inviteWhen, setInviteWhen] = useState<string>();
  const [quote, setQuote] = useState<CourtCheckoutQuote>();
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [refreshes, setRefreshes] = useState(0);
  const [showAllCourts, setShowAllCourts] = useState(false);
  const [isPending, startTransition] = useTransition();
  const policyRef = useRef<HTMLDivElement>(null);
  const hostReviewOpened = useRef(false);
  const idempotencyKey = useRef(createIdempotencyKey());
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const uniqueStarts = useMemo(
    () =>
      [
        ...new Set([
          ...(availability?.slots ?? []).map((slot) => slot.localStartsAt),
          ...(availability?.openMatches ?? []).map(
            (match) => match.localStartsAt,
          ),
        ]),
      ].sort(),
    [availability],
  );
  const selectedSlots = useMemo(
    () =>
      (availability?.slots ?? []).filter(
        (slot) => slot.localStartsAt === selectedLocalStart,
      ),
    [availability, selectedLocalStart],
  );
  const selectedCourt = inventory.courts.find((court) => court.id === courtId);
  const selectedSlot = selectedSlots.find((slot) => slot.courtId === courtId);
  const forecastDay = availability?.forecast?.days.find(
    (day) => day.date === selectedDate,
  );
  const subject =
    bookingSubjects.find((person) => person.id === subjectPersonId) ??
    bookingSubjects[0];
  const policy = selectedCourt?.cancellationPolicy;

  useEffect(() => {
    let cancelled = false;
    setLoadingSlots(true);
    setLoadFailed(undefined);
    void loadCourtAvailabilityAction({
      venueId: venue.id,
      date: selectedDate,
      durationMinutes,
    }).then((response) => {
      if (cancelled) return;
      setLoadingSlots(false);
      if (!response.ok) {
        setAvailability(undefined);
        setLoadFailed(
          report(new Error(response.error), {
            event: "web.venue.availability_failed",
            level: "warning",
          }),
        );
        return;
      }
      setAvailability(response.availability);
      const starts = [
        ...response.availability.slots.map((slot) => slot.localStartsAt),
        ...response.availability.openMatches.map(
          (match) => match.localStartsAt,
        ),
      ].sort();
      const requested = defaultLocalStartsAt.slice(0, 16);
      const start = starts.includes(requested) ? requested : (starts[0] ?? "");
      setSelectedLocalStart(start);
      setCourtId(
        response.availability.slots.find((slot) => slot.localStartsAt === start)
          ?.courtId ?? "",
      );
    });
    return () => {
      cancelled = true;
    };
  }, [
    defaultLocalStartsAt,
    durationMinutes,
    venue.id,
    selectedDate,
    refreshes,
  ]);

  useEffect(() => {
    if (!selectedSlots.some((slot) => slot.courtId === courtId)) {
      setCourtId(selectedSlots[0]?.courtId ?? "");
    }
  }, [courtId, selectedSlots]);

  // A shared booking ends on its state: who has paid, and the deadline.
  const showSharedBooking = async (bookingId: string | undefined) => {
    if (!bookingId) return;
    const answer = await loadSharedBookingAction(bookingId);
    if (answer.ok && answer.booking.rule !== "full") {
      setSharedBooking(answer.booking);
    }
  };

  // Back from the payment page: follow the booking until it is confirmed.
  useEffect(() => {
    if (!checkoutSessionId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const response = await courtCheckoutStatusAction(checkoutSessionId);
      if (cancelled) return;
      if (!response.ok) {
        setNotice(response.error);
        return;
      }
      if (response.status.complete) {
        if (initialCheckoutIntent === "host") {
          if (!response.status.match) {
            setNotice("Payment received. Creating your match…");
            timer = setTimeout(check, 1_500);
            return;
          }
          window.location.replace(
            `/events/${encodeURIComponent(response.status.match.slug)}`,
          );
          return;
        }
        const seats = response.status.participants ?? [];
        setInviteSeats(seats);
        setNotice(
          seats.length > 0
            ? "Payment received. Your court is confirmed. The other shares stay open until the deadline below."
            : "Payment received. Your court is confirmed.",
        );
        setConfirmed({ bookingId: response.status.bookingId });
        void showSharedBooking(response.status.bookingId);
        return;
      }
      if (response.status.awaitingParticipants) {
        setInviteSeats(response.status.participants ?? []);
        setNotice(
          "Your share is paid and your court is confirmed. Send each player their link; their shares stay open until the deadline below.",
        );
        setConfirmed({ bookingId: response.status.bookingId });
        void showSharedBooking(response.status.bookingId);
        return;
      }
      setNotice("Payment received. Confirming your reservation…");
      timer = setTimeout(check, 1_500);
    };
    void check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [checkoutSessionId, initialCheckoutIntent]);

  useEffect(() => {
    if (!reviewOpen || !policy?.requireFullScroll) return;
    const element = policyRef.current;
    if (element && element.scrollHeight <= element.clientHeight + 2) {
      setPolicyScrolled(true);
    }
  }, [policy?.requireFullScroll, reviewOpen]);

  const publicEstimate = useMemo(() => {
    if (!selectedCourt || !selectedSlot?.price) return undefined;
    return priceConsumerOrder({
      currency: selectedSlot.price.currency,
      isDunaPlus,
      items: [
        {
          id: selectedCourt.id,
          kind: "booking",
          description: selectedCourt.name,
          quantity: 1,
          unitAmountMinor: selectedSlot.price.amountMinor,
        },
      ],
    });
  }, [isDunaPlus, selectedCourt, selectedSlot?.price]);

  // Signed in, the price is the server's quote that checkout verifies.
  useEffect(() => {
    if (guest || !selectedCourt || !selectedSlot) {
      setQuote(undefined);
      setQuoteLoading(false);
      return;
    }
    let cancelled = false;
    setQuote(undefined);
    setQuoteLoading(true);
    void quoteCourtCheckoutAction({
      courtId: selectedCourt.id,
      subjectPersonId: subject?.id,
      localStartsAt: selectedSlot.localStartsAt,
      durationMinutes,
      paymentMode,
      participants: players.map((player) => ({
        personId: player.personId,
        name: player.name,
        email: player.email,
        phoneE164: player.phoneE164,
      })),
    })
      .then((response) => {
        if (cancelled) return;
        if (!response.ok) setNotice(response.error);
        else setQuote(response.result);
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // The quote follows the choices, not the object identities.
  }, [
    guest,
    durationMinutes,
    paymentMode,
    players,
    selectedCourt?.id,
    selectedSlot?.courtId,
    selectedSlot?.localStartsAt,
    subject?.id,
  ]);

  // The server's price of a place in an open match at this court and time.
  useEffect(() => {
    if (!reviewOpen || !openWay || !selectedCourt || !selectedSlot) {
      setOpenQuote(undefined);
      setOpenQuoteError(undefined);
      return;
    }
    let cancelled = false;
    setOpenQuote(undefined);
    setOpenQuoteError(undefined);
    void quoteOpenMatchAction({
      courtId: selectedCourt.id,
      localStartsAt: selectedSlot.localStartsAt,
      durationMinutes,
      format,
    }).then((response) => {
      if (cancelled) return;
      if (response.ok) setOpenQuote(response.quote);
      else setOpenQuoteError(response.error);
    });
    return () => {
      cancelled = true;
    };
  }, [
    durationMinutes,
    format,
    openWay,
    reviewOpen,
    selectedCourt?.id,
    selectedSlot?.localStartsAt,
  ]);

  // The server's shared-payment terms for this court and time.
  const shared = quote?.sharedPayment;
  const sharingOff = shared?.offered === false;
  const sharing = !openWay && paymentMode === "split" && !sharingOff;
  const guaranteeNeeded = Boolean(
    sharing && shared && (quote?.totalMinor ?? 0) > 0,
  );
  useEffect(() => {
    if (sharingOff && paymentMode === "split") setPaymentMode("full");
  }, [paymentMode, sharingOff]);
  // A new cap is a new agreement.
  useEffect(() => {
    setGuaranteeAccepted(false);
  }, [shared?.capMinor, shared?.shareDeadlineAt, paymentMode]);

  const estimate = quote ?? publicEstimate;
  const priceReady = Boolean(guest || quote);
  const splitCount = players.length + 1;
  const payNowMinor =
    quote?.payNowMinor ??
    (estimate
      ? paymentMode === "split"
        ? Math.floor(estimate.totalMinor / splitCount) +
          (estimate.totalMinor % splitCount)
        : estimate.totalMinor
      : undefined);

  const openReview = (openMatch: boolean) => {
    setOpenWay(openMatch);
    if (openMatch) setPaymentMode("full");
    idempotencyKey.current = createIdempotencyKey();
    setPolicyAccepted(false);
    setGuaranteeAccepted(false);
    setPolicyScrolled(!policy?.requireFullScroll);
    setReviewOpen(true);
  };

  useEffect(() => {
    if (
      initialCheckoutIntent !== "host" ||
      initialCheckoutSessionId ||
      hostReviewOpened.current ||
      !selectedSlot ||
      !estimate ||
      !priceReady ||
      guest
    ) {
      return;
    }
    hostReviewOpened.current = true;
    openReview(true);
    // Opens once, when the returning host's price is known.
  }, [priceReady, estimate, selectedSlot]);

  const returnHref = (next: "private" | "host") => {
    const query = new URLSearchParams({
      date: selectedDate,
      duration: String(durationMinutes),
    });
    if (selectedLocalStart) query.set("start", selectedLocalStart);
    if (next === "host") query.set("intent", "host");
    return `/sign-in?returnTo=${encodeURIComponent(
      `/app/venues/${venue.id}?${query.toString()}`,
    )}`;
  };

  const addPlayer = (person: PersonSummary) => {
    if (players.some((player) => player.personId === person.id)) return;
    setPlayers((current) => [
      ...current,
      { key: person.id, personId: person.id, name: person.displayName },
    ]);
  };

  const invite = () => {
    const contact = readContact(inviteValue);
    if (contact.kind === "none") return;
    if (contact.kind === "invalid") {
      setNotice(contact.problem);
      return;
    }
    const email = contact.kind === "email" ? contact.email : undefined;
    const phoneE164 = contact.kind === "phone" ? contact.phoneE164 : undefined;
    if (
      players.some(
        (player) =>
          (email && player.email === email) ||
          (phoneE164 && player.phoneE164 === phoneE164),
      )
    ) {
      setInviteValue("");
      return;
    }
    setPlayers((current) => [
      ...current,
      {
        key: createIdempotencyKey(),
        name: email ?? (phoneE164 ? formatPhone(phoneE164) : "Invited player"),
        email,
        phoneE164,
      },
    ]);
    setInviteValue("");
    setNotice("");
  };

  const createAlert = () => {
    startTransition(async () => {
      const response = await createAvailabilityAlertAction({
        venueId: venue.id,
        courtId: courtId || undefined,
        targetDate: selectedDate,
        durationMinutes,
      });
      if (!response.ok) {
        setNotice(response.error);
        return;
      }
      setNotice(
        response.result.premiumRequired
          ? "Your free alert is already watching another court. Premium watches as many as you like."
          : response.result.created
            ? "Alert set. We’ll tell you when a court opens at this time."
            : "You already have this alert.",
      );
    });
  };

  // The open match's own terms: the club's hold and cancel times as the
  // server quoted them, in Duna's rule words.
  const openSettings = openQuote
    ? {
        ...SHARED_BOOKING_DEFAULTS,
        halfHoldHours: openQuote.halfHoldHours,
        lastSeatHoldHours: openQuote.lastSeatHoldHours,
        autoCancelHours: openQuote.autoCancelHours,
      }
    : undefined;
  const openDecision =
    openQuote && openSettings && selectedSlot
      ? decideOpenMatchCourt({
          now: new Date(),
          startsAt: new Date(selectedSlot.startsAt),
          required: openQuote.requiredPlayers,
          confirmed: 0,
          holdsCourt: false,
          everHeld: false,
          courtAvailable: true,
          settings: openSettings,
        })
      : undefined;
  const openRules = openSettings
    ? (sharedBookingRules(openSettings)
        .find((section) => section.id === "open-matches")
        ?.questions.filter((entry) =>
          OPEN_MATCH_QUESTIONS.includes(entry.question),
        ) ?? [])
    : [];
  const ratingRange = openMatchRatingRange(ratingLow, ratingHigh);

  // What the booker still has to do in the review. The button is never
  // silently off for these: its helper names the first one and a press
  // leads to it.
  const requirements: readonly CheckoutRequirement[] = openWay
    ? [
        {
          id: "rating",
          name: "the Duna Rating range",
          kind: "choice" as const,
          prompt: ratingRange.ok
            ? "Set the Duna Rating range to continue"
            : ratingRange.message,
          satisfied: ratingRange.ok,
        },
      ]
    : [
        ...(paymentMode === "split"
          ? [
              {
                id: "players",
                name: "the players sharing the court",
                kind: "choice" as const,
                prompt: "Add a player to split the court",
                satisfied: players.length > 0,
              },
            ]
          : []),
        ...(guaranteeNeeded
          ? [
              {
                id: "guarantee",
                name: "cover unpaid shares",
                kind: "agreement" as const,
                satisfied: guaranteeAccepted,
              },
            ]
          : []),
        {
          id: "policy",
          name: "the cancellation policy",
          kind: "agreement" as const,
          mustRead: Boolean(policy?.requireFullScroll),
          read: policyScrolled,
          satisfied: policyAccepted,
        },
      ];
  const readyLabel = openWay
    ? "Create the open match"
    : "Continue to secure payment";
  const pay = payButton({ requirements, readyLabel });
  const pointedProps = (id: string) => ({
    id: `vn-required-${id}`,
    "data-pointed": pointed === id && pay.target === id ? "" : undefined,
    tabIndex: -1,
  });
  const needed = (id: string) =>
    pointed === id && pay.target === id ? (
      <p className="ck-needed" role="alert">
        {pay.label}
      </p>
    ) : null;

  /**
   * Outline what is missing, bring the control that answers it to the
   * middle of the sheet and put the keyboard on it.
   */
  const pointAt = (id: string) => {
    setPointed(id);
    const target = document.getElementById(`vn-required-${id}`);
    const control =
      target?.querySelector<HTMLElement>(
        '[role="checkbox"]:not([aria-disabled="true"]), input:not([disabled])',
      ) ?? target;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)")
      .matches
      ? "auto"
      : "smooth";
    // Scroll the sheet itself, and only it: on a phone the sheet sits in a
    // snapping container that a wider scroll would move (and so close).
    const sheet = control?.closest<HTMLElement>(".td-sheet");
    if (control && sheet) {
      const box = control.getBoundingClientRect();
      const frame = sheet.getBoundingClientRect();
      sheet.scrollTo({
        top:
          sheet.scrollTop +
          (box.top - frame.top) -
          (sheet.clientHeight - box.height) / 2,
        behavior,
      });
    } else {
      control?.scrollIntoView({ block: "center", behavior });
    }
    control?.focus({ preventScroll: true });
  };

  const createOpenMatch = () => {
    if (!selectedCourt || !selectedSlot || !openQuote || !ratingRange.ok) {
      return;
    }
    startTransition(async () => {
      const response = await createOpenMatchAction({
        courtId: selectedCourt.id,
        localStartsAt: selectedSlot.localStartsAt,
        durationMinutes,
        format,
        matchType,
        ...(ratingRange.minimum !== undefined
          ? { ratingMinimum: ratingRange.minimum }
          : {}),
        ...(ratingRange.maximum !== undefined
          ? { ratingMaximum: ratingRange.maximum }
          : {}),
        expectedPlacePriceMinor: openQuote.placePriceMinor,
        idempotencyKey: idempotencyKey.current,
      });
      if (!response.ok) {
        // A refusal used the key: the next try is a new request.
        idempotencyKey.current = createIdempotencyKey();
        setNotice(response.error);
        return;
      }
      // Straight to the match, where the host pays their own place.
      window.location.assign(
        `/events/${encodeURIComponent(response.match.slug)}`,
      );
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pay.ready && pay.target) {
      pointAt(pay.target);
      return;
    }
    if (openWay) {
      if (!openQuote) {
        setNotice(
          openQuoteError ??
            "We’re confirming the price of a place. Try again in a moment.",
        );
        return;
      }
      setPointed(undefined);
      setNotice("");
      createOpenMatch();
      return;
    }
    if (!selectedCourt || !selectedSlot || !quote) {
      setNotice(
        quote
          ? "Choose an open time and a court first."
          : "We’re confirming your exact price. Try again in a moment.",
      );
      return;
    }
    setPointed(undefined);
    setNotice("");
    startTransition(async () => {
      const response = await startCourtCheckoutAction({
        venueId: venue.id,
        courtId: selectedCourt.id,
        subjectPersonId: subject?.id,
        localStartsAt: selectedSlot.localStartsAt,
        durationMinutes,
        paymentMode,
        participants: players.map((player) => ({
          personId: player.personId,
          name: player.name,
          email: player.email,
          phoneE164: player.phoneE164,
        })),
        expectedPayNowMinor: quote.payNowMinor,
        expectedTotalMinor: quote.totalMinor,
        policyAccepted,
        policyFullScrollConfirmed: !policy?.requireFullScroll || policyScrolled,
        ...(guaranteeNeeded && guaranteeAccepted && shared
          ? { ownerGuarantee: { accepted: true, capMinor: shared.capMinor } }
          : {}),
        checkoutIntent: "private",
        idempotencyKey: idempotencyKey.current,
      });
      if (!response.ok) {
        idempotencyKey.current = createIdempotencyKey();
        setNotice(response.error);
        return;
      }
      if (response.result.mode === "unavailable") {
        setNotice("Someone just took that time. The times are refreshed.");
        setReviewOpen(false);
        setRefreshes((count) => count + 1);
        return;
      }
      if (response.result.mode === "stripe" && response.result.checkoutUrl) {
        window.location.assign(response.result.checkoutUrl);
        return;
      }
      setInviteSeats(response.result.participants ?? []);
      setInviteWhen(
        `${new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: venue.timezone }).format(new Date(response.result.startsAt))} ${instantTime(response.result.startsAt, venue.timezone)}`,
      );
      setNotice(
        paymentMode === "split"
          ? "Your court is confirmed. The other shares stay open until the deadline below."
          : "Your court is confirmed.",
      );
      // What was taken, line by line, exactly as the server said it.
      setChargeLines(response.result.charge?.lines ?? []);
      void showSharedBooking(response.result.bookingId);
      setConfirmed({
        ...(response.result.bookingId
          ? { bookingId: response.result.bookingId }
          : {}),
        startsAt: response.result.startsAt,
        endsAt: response.result.endsAt,
        demoPaymentSimulated: response.result.demoPaymentSimulated === true,
      });
      setReviewOpen(false);
    });
  };

  const days = Math.min(14, firstCourt?.maximumAdvanceDays ?? 14);
  const slotWeather = availability?.slots[0]?.weather;
  // The free hours, court by court: every start any court has free, and
  // for each court the ones it has (the rest are struck through).
  const slotStarts = [
    ...new Set((availability?.slots ?? []).map((slot) => slot.localStartsAt)),
  ].sort();
  const freeAt = new Set(
    (availability?.slots ?? []).map(
      (slot) => `${slot.courtId} ${slot.localStartsAt}`,
    ),
  );
  const courtsOpen = inventory.courts.filter((court) =>
    (availability?.slots ?? []).some((slot) => slot.courtId === court.id),
  );
  const courtsShown = showAllCourts ? courtsOpen : courtsOpen.slice(0, 3);
  const dayMatches = availability?.openMatches ?? [];
  const choice =
    selectedCourt && selectedSlot
      ? `${selectedCourt.name}, ${displayTime(selectedLocalStart)}`
      : null;
  const choiceDetail = [
    displayDate(selectedDate),
    `${durationMinutes} min`,
    estimate ? formatMoney(estimate.totalMinor, estimate.currency) : null,
  ]
    .filter(Boolean)
    .join(", ");
  const primaryLabel = guest
    ? estimate
      ? `Sign in to book · ${formatMoney(estimate.totalMinor, estimate.currency)}`
      : "Sign in to book"
    : estimate
      ? `Book · ${formatMoney(estimate.totalMinor, estimate.currency)}`
      : "Price on its way";
  const primary = (className?: string) =>
    guest ? (
      <Button
        className={className}
        href={returnHref("private")}
        variant="primary"
      >
        {primaryLabel}
      </Button>
    ) : (
      <Button
        className={className}
        disabled={!selectedSlot || !estimate || !priceReady}
        onClick={() => openReview(false)}
        variant="primary"
      >
        {primaryLabel}
      </Button>
    );

  return (
    <section aria-labelledby="dv-book-title" className="vn-book" id="book">
      <div className="vn-book__pickers">
        <div className="vn-book__head">
          <h2 className="vn-h2" id="dv-book-title">
            Court time
          </h2>
          <p className="site-meta">{zoneWords(venue.timezone)}</p>
        </div>
        <DayStrip
          aria-label="Day"
          count={days}
          onValueChange={(next) => {
            if (typeof next === "string") setSelectedDate(next);
          }}
          start={today}
          today={today}
          value={selectedDate}
        />
        <div className="vn-book__row">
          <DatePicker
            aria-label="Another date"
            min={today}
            onValueChange={(next) => {
              if (next) setSelectedDate(next);
            }}
            value={selectedDate}
          />
        </div>

        <h3 className="vn-book__label" id="vn-times">
          Free on {displayDate(selectedDate)}
        </h3>
        {loadingSlots ? (
          <div aria-busy="true" aria-labelledby="vn-times" className="vn-times">
            {Array.from({ length: 8 }, (_, index) => (
              <span
                aria-hidden="true"
                className="vn-times__ghost"
                key={index}
              />
            ))}
          </div>
        ) : (
          <div aria-labelledby="vn-times" className="vn-grid" role="group">
            {courtsShown.map((court) => (
              <div className="vn-grid__court" key={court.id}>
                <span className="vn-grid__name" id={`vn-court-${court.id}`}>
                  {court.name}
                </span>
                <div
                  aria-labelledby={`vn-court-${court.id}`}
                  className="vn-times"
                  role="group"
                >
                  {slotStarts.map((start) =>
                    freeAt.has(`${court.id} ${start}`) ? (
                      <button
                        aria-pressed={
                          start === selectedLocalStart && court.id === courtId
                        }
                        className="vn-time td-num"
                        key={start}
                        onClick={() => {
                          setSelectedLocalStart(start);
                          setCourtId(court.id);
                        }}
                        type="button"
                      >
                        {displayTime(start)}
                      </button>
                    ) : (
                      <span
                        className="vn-time td-num"
                        data-taken=""
                        key={start}
                      >
                        <s>{displayTime(start)}</s>
                        <span className="td-sr"> not free</span>
                      </span>
                    ),
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {!loadingSlots && courtsOpen.length > courtsShown.length ? (
          <button
            className="site-textbutton vn-book__all"
            onClick={() => setShowAllCourts(true)}
            type="button"
          >
            Show all {courtsOpen.length} courts
          </button>
        ) : null}
        {loadFailed ? (
          <Notice role="status" tone="warning" title="Times didn’t load">
            Choose another day, or try again in a moment. Reference {loadFailed}
            .
          </Notice>
        ) : null}
        {!loadingSlots && !loadFailed && uniqueStarts.length === 0 ? (
          <div className="vn-book__empty">
            <p>
              <strong>
                No court is open for {durationMinutes} minutes then.
              </strong>{" "}
              Try another day or a shorter time
              {guest
                ? "."
                : ", or set an alert and we’ll tell you if one opens."}
            </p>
            {guest ? null : (
              <Button
                loading={isPending}
                onClick={createAlert}
                size="sm"
                variant="secondary"
              >
                Tell me if a court opens
              </Button>
            )}
          </div>
        ) : null}
        {!loadingSlots && (availability?.excludedAfterDarkCount ?? 0) > 0 ? (
          <p className="site-meta">
            {availability!.excludedAfterDarkCount} after-dark{" "}
            {availability!.excludedAfterDarkCount === 1
              ? "start is"
              : "starts are"}{" "}
            hidden: those courts have no lights.
          </p>
        ) : null}

        {dayMatches.length > 0 ? (
          <div className="vn-forming">
            <h3 className="vn-book__label">Open matches forming</h3>
            <ul className="vn-forming__list">
              {dayMatches.map((match) => {
                const group = groupWords(
                  match.spotsRemaining,
                  Date.parse(match.startsAt),
                  new Date(),
                );
                return (
                  <li className="vn-forming__item" key={match.id}>
                    <span className="vn-forming__time td-num">
                      {displayTime(match.localStartsAt)}
                    </span>
                    <div>
                      <p className="vn-forming__title">{match.title}</p>
                      <p className="site-meta">
                        {match.matchType === "competitive"
                          ? "Competitive"
                          : "Casual"}{" "}
                        · {match.format} · hosted by {match.host.displayName}
                        {match.ratingRange
                          ? ` · Duna Rating ${match.ratingRange[0].toFixed(1)} to ${match.ratingRange[1].toFixed(1)}`
                          : ""}
                        {" · "}
                        <span className="td-num">
                          {match.price.amountMinor
                            ? formatMoney(
                                match.price.amountMinor,
                                match.price.currency,
                              )
                            : "Free"}
                        </span>
                        {group ? ` · ${group.words}` : ""}
                      </p>
                    </div>
                    <Button
                      href={`/events/${encodeURIComponent(match.slug)}`}
                      size="sm"
                      variant="secondary"
                    >
                      Join
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {inviteSeats.length > 0 ? (
          <BookingInvites
            organizerName={subject?.displayName ?? ""}
            origin={typeof window === "undefined" ? "" : window.location.origin}
            place={venue.name}
            seats={inviteSeats}
            what="a court"
            {...(inviteWhen ? { when: inviteWhen } : {})}
          />
        ) : null}
      </div>

      {/* The booking summary: the one thing on the page that floats. */}
      <aside aria-label="Your court" className="vn-book__card">
        <p className="vn-book__choice">
          {choice ?? (loadingSlots ? "Finding free courts" : "Choose a time")}
        </p>
        <p className="site-meta">
          {displayDate(selectedDate)}
          {selectedCourt
            ? ` · ${selectedCourt.surface} · ${selectedCourt.lit ? "lit" : "daylight only"}`
            : ""}
        </p>
        <div aria-label="How long" className="site-choices" role="group">
          {durationOptions.map((minutes) => (
            <button
              aria-pressed={minutes === durationMinutes}
              className="site-choice"
              key={minutes}
              onClick={() => setDurationMinutes(minutes)}
              type="button"
            >
              {minutes} min
            </button>
          ))}
        </div>
        <dl className="vn-kv">
          {selectedCourt ? (
            <div>
              <dt>Players</dt>
              <dd>Up to {selectedCourt.capacity}</dd>
            </div>
          ) : null}
          <div>
            <dt>Court, {durationMinutes} min</dt>
            <dd className="td-num">
              {selectedSlot?.price
                ? formatMoney(
                    selectedSlot.price.amountMinor,
                    selectedSlot.price.currency,
                  )
                : selectedSlot
                  ? "Not on sale yet"
                  : "Choose a time"}
            </dd>
          </div>
        </dl>
        {availability?.forecast && (slotWeather || forecastDay) ? (
          <p className="site-meta vn-book__weather">
            {slotWeather?.temperatureC !== undefined
              ? `${fahrenheit(slotWeather.temperatureC)}°F · `
              : ""}
            {slotWeather?.condition ?? forecastDay?.condition}
            {forecastDay?.sunsetAt
              ? ` · sunset ${instantTime(forecastDay.sunsetAt, availability.timezone)}`
              : ""}
          </p>
        ) : null}
        {selectedCourt && selectedSlot && !estimate ? (
          <p className="site-meta" role="status">
            {quoteLoading
              ? "Confirming your exact price…"
              : "This court isn’t on sale yet: the venue hasn’t published a price."}
          </p>
        ) : null}
        {notice && reviewGone ? (
          <p aria-live="polite" className="vn-book__notice" role="status">
            {notice}
          </p>
        ) : null}
        {chargeLines.length > 0 && reviewGone ? (
          <ul className="vn-charge" data-testid="court-charge">
            {chargeLines.map((line) => (
              <li key={line.label}>
                <span>{line.label}</span>
                <span className="td-num">
                  {formatMoneyMinor(
                    line.amountMinor,
                    estimate?.currency ?? "USD",
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {sharedBooking && reviewGone ? (
          <SharedBookingCard booking={sharedBooking} headingLevel={3} />
        ) : null}
        {confirmed?.demoPaymentSimulated && reviewGone ? (
          <DemoPaymentNote />
        ) : null}
        {confirmed && reviewGone ? (
          <FinishFlow>
            <div className="vn-book__actions" data-testid="court-confirmed">
              {confirmed.startsAt && confirmed.endsAt ? (
                <a
                  className={buttonClassName({ variant: "primary" })}
                  download="court.ics"
                  href={calendarHref({
                    uid: confirmed.bookingId ?? confirmed.startsAt,
                    title: `Court at ${venue.name}`,
                    startsAt: confirmed.startsAt,
                    endsAt: confirmed.endsAt,
                    location: venue.name,
                  })}
                >
                  <span className="td-btn__label">Add to calendar</span>
                </a>
              ) : null}
              {directionsHref(venue) ? (
                <Button
                  href={directionsHref(venue)}
                  rel="noopener noreferrer"
                  target="_blank"
                  variant="secondary"
                >
                  Directions
                </Button>
              ) : null}
              <Button href="/app/play" variant="secondary">
                Your bookings
              </Button>
            </div>
          </FinishFlow>
        ) : null}
        {selectedSlots.length > 0 ? (
          <div className="vn-book__actions">
            {primary("site-wide-only")}
            {guest ? (
              <Button href={returnHref("host")} variant="secondary">
                Sign in to start an open match
              </Button>
            ) : (
              <Button
                disabled={!selectedSlot || !estimate || !priceReady}
                onClick={() => openReview(true)}
                variant="secondary"
              >
                Start an open match
              </Button>
            )}
          </div>
        ) : null}
        {guest ? (
          <p className="site-meta">
            You’ll come back here after signing in, with this time chosen.
          </p>
        ) : null}
      </aside>

      {/* Phones: once a time is chosen, the bar carries the one action. */}
      <FloatingBar
        action={primary()}
        className="vn-fbar"
        detail={choiceDetail}
        label="Your court"
        open={Boolean(choice) && selectedSlots.length > 0}
        title={choice ?? ""}
      />

      <Sheet onOpenChange={setReviewOpen} open={reviewOpen}>
        <SheetContent
          className="vn-review"
          closeLabel="Close review"
          ref={reviewRef}
          title={openWay ? "Start an open match" : "Your court"}
        >
          {selectedCourt && selectedSlot && estimate ? (
            <form onSubmit={submit}>
              <dl className="vn-review__facts">
                <div>
                  <dt>When</dt>
                  <dd>
                    {displayDate(selectedDate)} ·{" "}
                    {displayTime(selectedLocalStart)} · {durationMinutes} min
                  </dd>
                </div>
                <div>
                  <dt>Where</dt>
                  <dd>
                    {venue.name} · {selectedCourt.name} ({selectedCourt.surface}
                    )
                  </dd>
                </div>
              </dl>

              {bookingSubjects.length > 1 ? (
                <fieldset className="vn-review__group">
                  <legend className="site-label">Who is playing?</legend>
                  {bookingSubjects.map((person, at) => (
                    <label className="vn-court" key={person.id}>
                      <input
                        checked={person.id === subject?.id}
                        className="vn-court__radio"
                        name="vn-subject"
                        onChange={() => {
                          setSubjectPersonId(person.id);
                          setPlayers((current) =>
                            current.filter(
                              (player) => player.personId !== person.id,
                            ),
                          );
                        }}
                        type="radio"
                      />
                      <span className="vn-court__text">
                        <span className="vn-court__name">
                          {at === 0 ? "Me" : person.displayName}
                        </span>
                        <span className="site-meta">
                          {person.isMinor
                            ? "Junior in your household"
                            : "My profile"}
                        </span>
                      </span>
                    </label>
                  ))}
                  {subject?.isMinor ? (
                    <p className="site-meta">
                      You pay and accept the venue’s policy as{" "}
                      {subject.displayName}’s guardian.
                    </p>
                  ) : null}
                </fieldset>
              ) : null}

              <fieldset className="vn-review__group">
                <legend className="site-label">How you book</legend>
                <label className="vn-court">
                  <input
                    checked={!openWay && paymentMode === "full"}
                    className="vn-court__radio"
                    name="vn-pay"
                    onChange={() => {
                      setOpenWay(false);
                      setPaymentMode("full");
                    }}
                    type="radio"
                  />
                  <span className="vn-court__text">
                    <span className="vn-court__name">Pay for the court</span>
                    <span className="site-meta">You cover it all now.</span>
                  </span>
                  <span className="vn-price">
                    {formatMoney(estimate.totalMinor, estimate.currency)}
                  </span>
                </label>
                {sharingOff ? (
                  <p className="site-meta" data-testid="sharing-off">
                    {inventory.venue.organizationName} doesn’t offer shared
                    payment, so the court is paid in full by the person who
                    books it.
                  </p>
                ) : (
                  <label className="vn-court">
                    <input
                      checked={!openWay && paymentMode === "split"}
                      className="vn-court__radio"
                      name="vn-pay"
                      onChange={() => {
                        setOpenWay(false);
                        setPaymentMode("split");
                      }}
                      type="radio"
                    />
                    <span className="vn-court__text">
                      <span className="vn-court__name">Split it</span>
                      <span className="site-meta">
                        You pay your share, then send everyone else their link
                        from your own phone.
                      </span>
                    </span>
                    <span className="vn-price">
                      {formatMoney(
                        payNowMinor ?? estimate.totalMinor,
                        estimate.currency,
                      )}
                    </span>
                  </label>
                )}
                <label className="vn-court">
                  <input
                    checked={openWay}
                    className="vn-court__radio"
                    name="vn-pay"
                    onChange={() => {
                      setOpenWay(true);
                      setPaymentMode("full");
                    }}
                    type="radio"
                  />
                  <span className="vn-court__text">
                    <span className="vn-court__name">Start an open match</span>
                    <span className="site-meta">
                      Anyone can join. Every player, you included, pays a place.
                    </span>
                  </span>
                  {openWay && openQuote ? (
                    <span className="vn-price">
                      {formatMoneyMinor(
                        openQuote.placePriceMinor,
                        openQuote.currency,
                      )}
                    </span>
                  ) : null}
                </label>
                {shared && shared.balanceOwedMinor > 0 ? (
                  <Notice
                    action={
                      <Link className="site-textbutton" href="/app/play">
                        Pay it in Play
                      </Link>
                    }
                    title={`You owe ${formatMoneyMinor(shared.balanceOwedMinor, estimate.currency)} for an earlier shared booking`}
                    tone="warning"
                  >
                    Pay that balance before you book here again.
                  </Notice>
                ) : null}
              </fieldset>

              {openWay ? (
                <section
                  aria-labelledby="vn-open-title"
                  className="vn-review__group sb-consent"
                  data-testid="open-match-step"
                >
                  <p className="site-label" id="vn-open-title">
                    Your open match
                  </p>
                  <div
                    aria-label="Format"
                    className="site-choices"
                    role="group"
                  >
                    {OPEN_MATCH_FORMATS.map((option) => (
                      <button
                        aria-pressed={option === format}
                        className="site-choice"
                        key={option}
                        onClick={() => setFormat(option)}
                        type="button"
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                  <div
                    aria-label="Match type"
                    className="site-choices"
                    role="group"
                  >
                    {(["casual", "competitive"] as const).map((option) => (
                      <button
                        aria-pressed={option === matchType}
                        className="site-choice"
                        key={option}
                        onClick={() => setMatchType(option)}
                        type="button"
                      >
                        {option === "casual" ? "Casual" : "Competitive"}
                      </button>
                    ))}
                  </div>
                  <fieldset
                    className="vn-open__range ck-required"
                    {...pointedProps("rating")}
                  >
                    <legend className="site-label">
                      Duna Rating range (optional)
                    </legend>
                    <div className="vn-open__inputs">
                      <Input
                        aria-label="Lowest Duna Rating"
                        inputMode="decimal"
                        onChange={(event) => setRatingLow(event.target.value)}
                        placeholder="Lowest, e.g. 3.0"
                        value={ratingLow}
                      />
                      <Input
                        aria-label="Highest Duna Rating"
                        inputMode="decimal"
                        onChange={(event) => setRatingHigh(event.target.value)}
                        placeholder="Highest, e.g. 4.0"
                        value={ratingHigh}
                      />
                    </div>
                    <p className="site-meta">
                      Leave both empty to welcome every level. A player outside
                      the range can ask to join.
                    </p>
                    {needed("rating")}
                  </fieldset>
                  {openQuote ? (
                    <>
                      <dl
                        className="sb-consent__facts"
                        data-testid="open-match-quote"
                      >
                        <div>
                          <dt>A place, for each player</dt>
                          <dd className="td-num">
                            {formatMoneyMinor(
                              openQuote.placePriceMinor,
                              openQuote.currency,
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Players needed</dt>
                          <dd className="td-num">
                            {openQuote.requiredPlayers}
                          </dd>
                        </div>
                        {openDecision?.cancelAt &&
                        openDecision.state !== "cancelled" ? (
                          <div>
                            <dt>Cancels itself, if not full, at</dt>
                            <dd className="td-num">
                              {formatVenueDateTime(
                                openDecision.cancelAt,
                                venue.timezone,
                              )}
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                      {openDecision ? (
                        openDecision.state === "cancelled" ? (
                          <Notice
                            title="This start is too soon for an open match"
                            tone="warning"
                          >
                            Here an open match that is not full cancels itself{" "}
                            {openQuote.autoCancelHours}{" "}
                            {openQuote.autoCancelHours === 1 ? "hour" : "hours"}{" "}
                            before the start. Choose a later time.
                          </Notice>
                        ) : (
                          <p
                            className="sb-consent__text"
                            data-testid="open-match-line"
                          >
                            {openMatchCourtLine({
                              decision: openDecision,
                              timeZone: venue.timezone,
                            })}
                          </p>
                        )
                      ) : null}
                      <dl className="sb-rules">
                        {openRules.map((entry) => (
                          <div className="sb-rules__item" key={entry.question}>
                            <dt>{entry.question}</dt>
                            <dd>{entry.answer}</dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  ) : (
                    <p className="site-meta" role="status">
                      {openQuoteError ?? "Confirming the price of a place…"}
                    </p>
                  )}
                  <div className="sb-actions">
                    <RulesLink
                      label="How open matches work"
                      section="open-matches"
                      {...(openSettings ? { settings: openSettings } : {})}
                    />
                  </div>
                </section>
              ) : null}

              {sharing && shared ? (
                <section
                  aria-labelledby="vn-guarantee-title"
                  className="vn-review__group ck-required sb-consent"
                  {...pointedProps("guarantee")}
                >
                  <p className="site-label" id="vn-guarantee-title">
                    Sharing the cost
                  </p>
                  <p className="sb-consent__text" data-testid="consent-text">
                    {shared.consentText}
                  </p>
                  <dl className="sb-consent__facts">
                    <div>
                      <dt>The most you could be charged</dt>
                      <dd data-testid="consent-cap">
                        At most{" "}
                        {formatMoneyMinor(shared.capMinor, estimate.currency)}{" "}
                        in total, including any sales tax
                      </dd>
                    </div>
                    <div>
                      <dt>Players pay by</dt>
                      <dd>
                        {formatVenueDateTime(
                          new Date(shared.shareDeadlineAt),
                          venue.timezone,
                        )}
                      </dd>
                    </div>
                  </dl>
                  <Checkbox
                    checked={guaranteeAccepted}
                    label="I agree"
                    onCheckedChange={(checked) =>
                      setGuaranteeAccepted(checked === true)
                    }
                  />
                  <div className="sb-actions">
                    <RulesLink
                      graceHours={shared.graceHours}
                      label="How shared payment works"
                      section="shared-payment"
                    />
                    <Button
                      onClick={() => setPaymentMode("full")}
                      size="sm"
                      variant="secondary"
                    >
                      Pay in full instead
                    </Button>
                  </div>
                  {needed("guarantee")}
                </section>
              ) : null}

              {sharing ? (
                <fieldset
                  className="vn-review__group ck-required"
                  {...pointedProps("players")}
                >
                  <legend className="site-label">
                    Players sharing the court ({splitCount} paying)
                  </legend>
                  {players.length > 0 ? (
                    <ul className="vn-players">
                      {players.map((player) => (
                        <li className="vn-players__item" key={player.key}>
                          <span>{player.name}</span>
                          <button
                            aria-label={`Remove ${player.name}`}
                            className="vn-players__remove"
                            onClick={() =>
                              setPlayers((current) =>
                                current.filter(
                                  (candidate) => candidate.key !== player.key,
                                ),
                              )
                            }
                            type="button"
                          >
                            <Icon name="close" size="chip" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="vn-invite">
                    <ContactInput
                      aria-label="Invite by email or phone"
                      onValueChange={setInviteValue}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          invite();
                        }
                      }}
                      placeholder="Email or phone number"
                      value={inviteValue}
                    />
                    <Button onClick={invite} size="sm" variant="secondary">
                      Invite
                    </Button>
                  </div>
                  {suggestedPlayers.length > 0 ? (
                    <div
                      className="site-choices"
                      aria-label="Players you know"
                      role="group"
                    >
                      {suggestedPlayers
                        .filter(
                          (person) =>
                            person.id !== subject?.id &&
                            !players.some(
                              (player) => player.personId === person.id,
                            ),
                        )
                        .slice(0, 8)
                        .map((person) => (
                          <button
                            className="site-choice"
                            key={person.id}
                            onClick={() => addPlayer(person)}
                            type="button"
                          >
                            <Icon name="plus" size="chip" />{" "}
                            {person.displayName}
                          </button>
                        ))}
                    </div>
                  ) : null}
                  {needed("players")}
                </fieldset>
              ) : null}

              {openWay ? null : (
                <section
                  className="vn-review__group ck-required"
                  {...pointedProps("policy")}
                >
                  <p className="site-label">
                    {policy?.title ?? "Cancellation policy"}
                    {policy?.refundBeforeHours !== undefined
                      ? ` · refundable until ${policy.refundBeforeHours} hours before`
                      : ""}
                  </p>
                  <div
                    className="vn-policy"
                    onScroll={(event) => {
                      const element = event.currentTarget;
                      if (
                        element.scrollTop + element.clientHeight >=
                        element.scrollHeight - 4
                      ) {
                        setPolicyScrolled(true);
                      }
                    }}
                    ref={policyRef}
                    tabIndex={0}
                  >
                    <p>{policy?.markdown}</p>
                    {policy?.lateCancellation ? (
                      <p>
                        <strong>Inside the cancellation window:</strong>{" "}
                        {policy.lateCancellation}
                      </p>
                    ) : null}
                    <p className="site-meta">End of policy</p>
                  </div>
                  <Checkbox
                    checked={policyAccepted}
                    description={
                      policy?.requireFullScroll && !policyScrolled
                        ? "Scroll to the end of the policy first."
                        : undefined
                    }
                    disabled={Boolean(
                      policy?.requireFullScroll && !policyScrolled,
                    )}
                    label="I’ve read and accept the cancellation policy"
                    onCheckedChange={(checked) =>
                      setPolicyAccepted(checked === true)
                    }
                  />
                  {needed("policy")}
                </section>
              )}

              {openWay ? (
                <div className="vn-review__total">
                  <span className="site-meta">Nothing to pay now</span>
                  <span className="site-meta">
                    The match is public and listed as soon as you create it.
                    Next you pay your own place on the match page, like every
                    player who joins.
                  </span>
                </div>
              ) : (
                <div className="vn-review__total">
                  <span className="site-meta">
                    {paymentMode === "split"
                      ? `Your share today · ${splitCount} players`
                      : "Total today"}
                  </span>
                  <strong className="vn-review__amount">
                    {formatMoney(
                      paymentMode === "split"
                        ? (payNowMinor ?? estimate.totalMinor)
                        : estimate.totalMinor,
                      estimate.currency,
                    )}
                  </strong>
                  {quote ? (
                    <span className="site-meta">
                      {quote.ratePlanName}
                      {quote.dunaPlusApplied
                        ? " · Premium: no service fee"
                        : ""}
                    </span>
                  ) : (
                    <span className="site-meta" role="status">
                      {quoteLoading
                        ? "Updating your exact price…"
                        : "We couldn’t confirm your exact price yet."}
                    </span>
                  )}
                </div>
              )}
              {!venue.paymentsReady ? (
                <Notice tone="info" title="Payments aren’t open here yet">
                  {inventory.venue.organizationName} hasn’t finished setting up
                  payments, so courts can’t be paid for online yet.
                </Notice>
              ) : null}
              {notice ? (
                <p aria-live="polite" className="vn-book__notice" role="status">
                  {notice}
                </p>
              ) : null}
              {/* Never silently off: while something is missing the button
                  still takes a press, and leads to it. */}
              <Button
                aria-describedby="vn-pay-helper"
                block
                data-testid="court-pay"
                disabled={
                  openWay ? Boolean(openQuoteError) : !venue.paymentsReady
                }
                loading={isPending}
                type="submit"
                variant="primary"
              >
                {readyLabel}
              </Button>
              <p
                className="site-meta vn-review__helper"
                data-testid="court-pay-helper"
                id="vn-pay-helper"
              >
                {pay.ready
                  ? openWay
                    ? openQuote
                      ? `A place is ${formatMoneyMinor(openQuote.placePriceMinor, openQuote.currency)}. You pay yours next, on the match page.`
                      : (openQuoteError ?? "Confirming the price of a place…")
                    : quote
                      ? "You pay on the secure payment page."
                      : "Confirming your exact price…"
                  : `${pay.label}${pay.remaining ? ` · ${pay.remaining}` : ""}`}
              </p>
            </form>
          ) : null}
        </SheetContent>
      </Sheet>
      {checkoutSessionId ? null : (
        <p className="site-meta vn-book__more">
          Looking for a game instead?{" "}
          <Link className="site-textbutton" href="#on-this-week">
            See what’s on here this week
          </Link>
        </p>
      )}
    </section>
  );
}
