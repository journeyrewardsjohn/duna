"use client";

/**
 * The club catalog checkout (`/clubs/[slug]/products/[productSlug]/checkout`):
 * the option, the session, how to pay (card, club credits or cash), paying
 * over time, a required membership, the promo code, the total, the terms and
 * the one action. Every amount, fee line, term and step is what it was. The
 * server starts the payment and confirms it; when a club cannot take cards
 * yet the page says so and the card action stays off.
 */
import { DemoPaymentNote } from "./demo-payment-note";
import type { PublicCatalogItem, WaiverRequirement } from "@duna/api";
import {
  bookingParticipant,
  catalogAttendeeNamePolicy,
  DUNA_SERVICE_FEE_BPS,
  firstVariant,
  membershipSubscriptionDisclosure,
  membershipSubscriptionPolicy,
} from "@duna/core";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Checkbox,
  Chip,
  Field,
  IconButton,
  Input,
  Notice,
  NotConfigured,
  Progress,
  Select,
} from "@duna/ui/tideline";
import {
  payButton,
  type CheckoutRequirement,
} from "@duna/tideline-core/pay-button";
import {
  creditChange,
  purchaseConfirmation,
  type ConfirmationClub,
} from "@duna/tideline-core/purchase-confirmation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  catalogOfferEligibilityAction,
  catalogCheckoutStatusAction,
  clubCreditsAction,
  startCatalogCheckoutAction,
} from "@/app/(next)/(site)/clubs/[slug]/products/[productSlug]/checkout/actions";
import { catalogAuthenticationHref } from "@/lib/catalog-auth";
import {
  emptyPlace,
  placePeople,
  placesComplete,
  placesToAttendees,
  SELF_KEY,
  setPlaceCount,
  type CheckoutPlace,
  type PlacePerson,
} from "@/lib/checkout-places";
import {
  catalogCheckoutResumeReturnPath,
  consumeCatalogCheckoutResumeIntent,
  saveCatalogCheckoutResumeIntent,
  type CatalogCheckoutResumeIntent,
} from "@/lib/catalog-checkout-resume";
import { offeringIncludes } from "@/components/club/offers";
import { WaiverSignaturePanel } from "@/components/waiver/waiver-signature-panel";
import {
  calendarHref,
  directionsHref,
  nextStepHref,
} from "./confirmation-links";
import { PlaceNames, PlacesStepper } from "./places-picker";
import {
  PurchaseConfirmation,
  type ConfirmationCredits,
} from "./purchase-confirmation";
import { VariantPicker } from "./variant-picker";

/** The balance before a purchase, kept across the trip to the payment page. */
const creditsBeforeKey = (organizationId: string) =>
  `duna:credits-before:${organizationId}`;

function money(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(amountMinor / 100);
}

type CatalogCheckoutActionResult = Awaited<
  ReturnType<typeof catalogCheckoutStatusAction>
>;
type CustomerPaymentSchedule = NonNullable<
  Extract<
    CatalogCheckoutActionResult,
    { readonly ok: true }
  >["status"]["paymentSchedule"]
>;

function PaymentScheduleCard({
  schedule,
}: {
  readonly schedule: CustomerPaymentSchedule;
}) {
  return (
    <section aria-label="Payment schedule" className="ck-doc">
      <header className="ck-between">
        <p className="ck-fact">
          <Icon name="calendar" />
          <strong>{schedule.installmentCount}-payment schedule</strong>
        </p>
        <Chip
          kind="status"
          tone={schedule.status === "past-due" ? "warning" : "neutral"}
        >
          {schedule.status === "past-due" ? "Needs attention" : "Automatic"}
        </Chip>
      </header>
      <p className="ck-copy">
        Your saved payment method is charged on each date. You can always see
        this schedule with your purchase details.
      </p>
      <ol className="ck-schedule">
        {schedule.installments.map((installment) => (
          <li data-status={installment.status} key={installment.id}>
            <span className="ck-option__text">
              <small>Payment {installment.sequence}</small>
              <strong>
                {new Intl.DateTimeFormat("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                }).format(new Date(installment.dueAt))}
              </strong>
            </span>
            <span className="ck-money">
              {money(installment.amountMinor, schedule.currency)}
            </span>
            <Chip
              kind="status"
              tone={
                installment.status === "paid"
                  ? "positive"
                  : installment.status === "failed"
                    ? "warning"
                    : "neutral"
              }
            >
              {installment.status === "paid"
                ? "Paid"
                : installment.status === "failed"
                  ? "Retrying"
                  : installment.status === "refunded"
                    ? "Refunded"
                    : "Upcoming"}
            </Chip>
          </li>
        ))}
      </ol>
      <footer className="ck-between">
        <span className="ck-copy">
          Paid {money(schedule.paidMinor, schedule.currency)} of{" "}
          {money(schedule.totalMinor, schedule.currency)}
        </span>
        <strong className="td-num">
          {Math.round(
            (schedule.paidMinor / Math.max(1, schedule.totalMinor)) * 100,
          )}
          %
        </strong>
      </footer>
    </section>
  );
}

export function CatalogCheckoutPanel({
  item,
  organization,
  isMember,
  walletCredits,
  membershipIncluded: buyerIncluded = false,
  membershipRemainingBookings: buyerRemainingBookings,
  dunaServiceFeeWaived,
  people = placePeople({}),
  initialCheckoutSessionId,
  initialMembershipCheckoutSessionId,
  initialNotice,
  resumeCheckout = false,
  membershipOffers,
  itemWaiverRequirements,
  membershipWaiverRequirements = [],
  club,
}: {
  /** The club's offers and venues, for where a confirmation leads. */
  readonly club: ConfirmationClub & {
    readonly catalog: readonly PublicCatalogItem[];
    readonly venues: readonly {
      readonly id: string;
      readonly name: string;
      readonly courtCount: number;
      readonly latitude?: number;
      readonly longitude?: number;
      readonly addressLine1?: string;
      readonly locality?: string;
    }[];
  };
  readonly item: PublicCatalogItem;
  readonly organization: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
    readonly currency: string;
    readonly paymentsReady: boolean;
  };
  readonly isMember: boolean;
  readonly walletCredits: number;
  readonly membershipIncluded?: boolean;
  readonly membershipRemainingBookings?: number;
  readonly dunaServiceFeeWaived: boolean;
  /** The buyer, then the children they may book for. */
  readonly people?: readonly PlacePerson[];
  readonly initialCheckoutSessionId?: string;
  readonly initialMembershipCheckoutSessionId?: string;
  readonly initialNotice?: string;
  readonly resumeCheckout?: boolean;
  readonly membershipOffers: readonly PublicCatalogItem[];
  readonly itemWaiverRequirements: readonly WaiverRequirement[];
  readonly membershipWaiverRequirements?: readonly WaiverRequirement[];
}) {
  const [variantId, setVariantId] = useState(
    firstVariant(item.variants)?.id ?? "",
  );
  const [paymentMethod, setPaymentMethod] = useState<
    "card" | "cash" | "credit"
  >(item.allowCard ? "card" : item.allowCredits ? "credit" : "cash");
  const [paymentOption, setPaymentOption] = useState<
    "upfront" | "installments"
  >("upfront");
  const [selectedPriceId, setSelectedPriceId] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const namePolicy = catalogAttendeeNamePolicy(item);
  // One row per place. A session starts with the buyer as its player.
  const [places, setPlaces] = useState<readonly CheckoutPlace[]>([
    item.type === "service" ? { key: SELF_KEY, name: "" } : emptyPlace,
  ]);
  const quantity = places.length;
  const [occurrenceId, setOccurrenceId] = useState(
    item.upcomingOccurrences[0]?.key ?? "",
  );
  const [recordingConsentAccepted, setRecordingConsentAccepted] =
    useState(false);
  const [notice, setNotice] = useState(initialNotice);
  const [buyerIsMember, setMemberActive] = useState(isMember);
  const [childOffer, setChildOffer] = useState<{
    readonly personId: string;
    readonly isMember: boolean;
    readonly included: boolean;
    readonly remainingBookings?: number;
  }>();
  const [addMembership, setAddMembership] = useState(true);
  const [membershipPolicyAccepted, setMembershipPolicyAccepted] =
    useState(false);
  const [complete, setComplete] = useState(false);
  const [resumingCheckout, setResumingCheckout] = useState(false);
  const [pendingResumeIntent, setPendingResumeIntent] = useState<
    CatalogCheckoutResumeIntent | undefined
  >();
  const [membershipComplete, setMembershipComplete] = useState(false);
  const [demoPaymentSimulated, setDemoPaymentSimulated] = useState(false);
  const [completionMode, setCompletionMode] = useState<
    "purchase" | "cash-reservation" | null
  >(null);
  const [customerPaymentSchedule, setCustomerPaymentSchedule] = useState<
    CustomerPaymentSchedule | undefined
  >();
  // The requirement the pay button last pointed at, to outline and say.
  const [pointed, setPointed] = useState<{
    readonly id: string;
    readonly nonce: number;
  }>();
  const [completedOrderId, setCompletedOrderId] = useState<string>();
  const [bookedSession, setBookedSession] = useState<{
    readonly startsAt: string;
    readonly endsAt: string;
    readonly timezone: string;
  }>();
  const [credits, setCredits] = useState<ConfirmationCredits>();
  const [isPending, startTransition] = useTransition();
  const sessionSelectId = useId();
  const idempotencyKey = useRef(crypto.randomUUID());
  const membershipIdempotencyKey = useRef(crypto.randomUUID());
  const resumeInitialized = useRef(false);
  const resumeAttempted = useRef(false);
  const attendees =
    namePolicy === "off" ? undefined : placesToAttendees(places, people);
  // Membership access and prices follow the player the booking is filed
  // under: the buyer when they play, otherwise the first of their children.
  const buyerPersonId = people[0]?.personId;
  const filedPersonId =
    buyerPersonId && item.type === "service"
      ? bookingParticipant({ buyerPersonId, attendees })
      : buyerPersonId;
  const childPersonId =
    filedPersonId === buyerPersonId ? undefined : filedPersonId;
  const childName = people.find(
    (person) => person.personId === childPersonId,
  )?.name;
  const checkingChild =
    childPersonId !== undefined && childOffer?.personId !== childPersonId;
  const memberActive = childPersonId
    ? !checkingChild && childOffer?.isMember === true
    : buyerIsMember;
  // An included booking is one player's place.
  const membershipIncluded =
    quantity === 1 &&
    (childPersonId
      ? !checkingChild && childOffer?.included === true
      : buyerIncluded);
  const membershipRemainingBookings = childPersonId
    ? childOffer?.remainingBookings
    : buyerRemainingBookings;
  const membershipOffer = membershipOffers[0];
  const membershipVariant = membershipOffer?.variants[0];
  const membershipPrice =
    membershipVariant?.prices.find(
      (candidate) =>
        candidate.paymentKind === "card" && candidate.audience === "non-member",
    ) ??
    membershipVariant?.prices.find(
      (candidate) =>
        candidate.paymentKind === "card" && candidate.audience === "everyone",
    );
  const directMembershipPurchase =
    item.type === "plan" && item.subtype === "membership";
  const variant =
    item.variants.find((candidate) => candidate.id === variantId) ??
    item.variants[0];
  const pricesFor = (method: "card" | "cash" | "credit") => {
    const audience = memberActive ? "member" : "non-member";
    const audiencePrices =
      variant?.prices.filter(
        (candidate) =>
          candidate.paymentKind === method && candidate.audience === audience,
      ) ?? [];
    return audiencePrices.length > 0
      ? audiencePrices
      : (variant?.prices.filter(
          (candidate) =>
            candidate.paymentKind === method &&
            candidate.audience === "everyone",
        ) ?? []);
  };
  const cardPrices = pricesFor("card");
  const cashPrices = pricesFor("cash");
  const creditPrices = pricesFor("credit");
  const cardPrice =
    cardPrices.find((candidate) => candidate.id === selectedPriceId) ??
    cardPrices[0];
  const cashPrice = cashPrices[0];
  const creditPrice = creditPrices[0];
  const price =
    paymentMethod === "card"
      ? cardPrice
      : paymentMethod === "credit"
        ? creditPrice
        : cashPrice;
  const monthlyCardPrice = cardPrices.find(
    (candidate) => candidate.recurringInterval === "month",
  );
  const annualCardPrice = cardPrices.find(
    (candidate) => candidate.recurringInterval === "year",
  );
  const annualSavingsPercent =
    monthlyCardPrice?.amountMinor !== undefined &&
    annualCardPrice?.amountMinor !== undefined &&
    monthlyCardPrice.amountMinor > 0
      ? Math.max(
          0,
          Math.round(
            (1 -
              annualCardPrice.amountMinor /
                (monthlyCardPrice.amountMinor * 12)) *
              100,
          ),
        )
      : 0;
  const paymentPlan =
    item.configuration.paymentPlan &&
    typeof item.configuration.paymentPlan === "object" &&
    !Array.isArray(item.configuration.paymentPlan)
      ? (item.configuration.paymentPlan as Readonly<Record<string, unknown>>)
      : undefined;
  const installmentCount =
    typeof paymentPlan?.installmentCount === "number"
      ? Math.trunc(paymentPlan.installmentCount)
      : 0;
  const installmentIncreasePercent =
    typeof paymentPlan?.priceIncreasePercent === "number"
      ? Math.min(100, Math.max(0, paymentPlan.priceIncreasePercent))
      : 0;
  const installmentsAvailable =
    paymentPlan?.enabled === true &&
    installmentCount >= 2 &&
    paymentMethod === "card" &&
    !cardPrice?.recurringInterval &&
    item.type !== "good";
  const upfrontUnitMinor = price?.amountMinor ?? 0;
  const installmentAmountMinor = installmentsAvailable
    ? Math.ceil(
        Math.round(upfrontUnitMinor * (1 + installmentIncreasePercent / 100)) /
          installmentCount,
      )
    : 0;
  const payOverTimeUnitMinor = installmentAmountMinor * installmentCount;
  const selectedUnitMinor =
    paymentOption === "installments" && installmentsAvailable
      ? payOverTimeUnitMinor
      : upfrontUnitMinor;
  const requiresMembership =
    item.membershipRequired || item.visibility === "members";
  const membershipStep =
    requiresMembership && !memberActive && childPersonId === undefined;
  const childNeedsMembership =
    requiresMembership &&
    childPersonId !== undefined &&
    !checkingChild &&
    !memberActive;
  const membershipPurchaseItem = directMembershipPurchase
    ? item
    : membershipStep
      ? membershipOffer
      : undefined;
  const membershipPurchasePrice = directMembershipPurchase
    ? price
    : membershipPrice;
  const membershipPolicy = membershipPurchaseItem
    ? membershipSubscriptionPolicy(membershipPurchaseItem.configuration)
    : undefined;
  const membershipDisclosure =
    membershipPolicy &&
    membershipPurchasePrice?.amountMinor !== undefined &&
    (membershipPurchasePrice.recurringInterval === "month" ||
      membershipPurchasePrice.recurringInterval === "year")
      ? membershipSubscriptionDisclosure({
          organizationName: organization.name,
          priceLabel: money(
            membershipPurchasePrice.amountMinor,
            membershipPurchasePrice.currency ?? organization.currency,
          ),
          billingInterval: membershipPurchasePrice.recurringInterval,
          policy: membershipPolicy,
        })
      : undefined;
  const monetaryTotal = membershipIncluded ? 0 : selectedUnitMinor * quantity;
  const dunaServiceFeeEligible =
    paymentMethod === "card" && item.type !== "good" && monetaryTotal > 0;
  const dunaServiceFeeMinor =
    dunaServiceFeeEligible && !dunaServiceFeeWaived
      ? Math.round((monetaryTotal * DUNA_SERVICE_FEE_BPS) / 10_000)
      : 0;
  const checkoutTotal = monetaryTotal + dunaServiceFeeMinor;
  const creditTotal = membershipIncluded
    ? 0
    : (price?.creditAmount ?? 0) * quantity;
  const tracksInventory =
    item.type === "good" && item.configuration.inventoryTracked !== false;
  const schedule =
    item.configuration.sessionSchedule &&
    typeof item.configuration.sessionSchedule === "object" &&
    !Array.isArray(item.configuration.sessionSchedule)
      ? (item.configuration.sessionSchedule as Readonly<
          Record<string, unknown>
        >)
      : undefined;
  const fixedSession =
    item.type === "service" &&
    (schedule?.mode === "recurring" || schedule?.mode === "one-off");
  const occurrence = item.upcomingOccurrences.find(
    (candidate) => candidate.key === occurrenceId,
  );
  const placesLeft = tracksInventory
    ? (variant?.availableQuantity ?? 0)
    : fixedSession
      ? (occurrence?.spotsRemaining ?? occurrence?.capacity ?? 1)
      : item.type === "good"
        ? 50
        : 1;
  const maximumPlaces = Math.max(1, Math.min(50, placesLeft));
  const available = tracksInventory
    ? placesLeft >= quantity
    : quantity <= maximumPlaces;
  const choosesPlaces =
    item.type === "good" ||
    (fixedSession && (maximumPlaces > 1 || quantity > 1));
  const namesComplete = placesComplete(places, namePolicy);
  const virtualDelivery =
    item.configuration.virtualDelivery &&
    typeof item.configuration.virtualDelivery === "object" &&
    !Array.isArray(item.configuration.virtualDelivery)
      ? (item.configuration.virtualDelivery as Readonly<
          Record<string, unknown>
        >)
      : undefined;
  const requiresRecordingConsent =
    item.configuration.deliveryMode === "online" &&
    (virtualDelivery?.autoRecord === true ||
      virtualDelivery?.autoTranscribe === true);
  const canPurchase =
    Boolean(variant && price) &&
    available &&
    !checkingChild &&
    namesComplete &&
    (!requiresMembership || memberActive) &&
    (paymentMethod !== "card" || organization.paymentsReady) &&
    (paymentMethod !== "credit" || walletCredits >= creditTotal) &&
    (!fixedSession || Boolean(occurrenceId)) &&
    (!requiresRecordingConsent || recordingConsentAccepted);
  const canStartMembership = Boolean(
    addMembership &&
    membershipOffer &&
    membershipVariant &&
    membershipPrice &&
    organization.paymentsReady,
  );
  const authenticationHref = catalogAuthenticationHref({
    returnTo: catalogCheckoutResumeReturnPath({
      organizationSlug: organization.slug,
      productSlug: item.slug,
    }),
    productTitle: item.title,
    organizationName: organization.name,
  });

  useEffect(() => {
    if (!initialCheckoutSessionId) return;
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    const poll = async () => {
      attempt += 1;
      const response = await catalogCheckoutStatusAction(
        initialCheckoutSessionId,
      );
      if (cancelled) return;
      if (response.ok) {
        setCustomerPaymentSchedule(response.status.paymentSchedule);
        if (response.status.complete) {
          setComplete(true);
          setCompletedOrderId(response.status.orderId);
          setBookedSession(response.status.session);
          void showCreditChange();
          setCompletionMode("purchase");
          setNotice(
            response.status.paymentSchedule
              ? "Purchase confirmed. Your automatic payment schedule is below."
              : "Purchase confirmed. Complete the participation waiver below before you arrive.",
          );
          return;
        }
        setNotice("Payment received. Duna is finishing fulfillment.");
      } else if (attempt >= 15) {
        setNotice(response.error);
        return;
      }
      if (attempt < 15) timeout = setTimeout(poll, 1_500);
    };
    startTransition(() => void poll());
    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, [initialCheckoutSessionId]);

  useEffect(() => setMemberActive(isMember), [isMember]);

  useEffect(() => {
    if (!childPersonId) return;
    let cancelled = false;
    void catalogOfferEligibilityAction(item.id, childPersonId).then(
      (response) => {
        if (cancelled) return;
        setChildOffer({
          personId: childPersonId,
          ...(response.ok
            ? response.eligibility
            : { isMember: false, included: false }),
        });
        if (!response.ok) setNotice(response.error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [childPersonId, item.id]);

  const changePlaces = (next: readonly CheckoutPlace[]) => {
    setPlaces(next);
    // Different people are a different purchase, never a replay of the last.
    idempotencyKey.current = crypto.randomUUID();
  };

  useEffect(() => {
    setMembershipPolicyAccepted(false);
  }, [membershipDisclosure]);

  useEffect(() => {
    if (!resumeCheckout || resumeInitialized.current) return;
    resumeInitialized.current = true;

    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.delete("resume_checkout");
    window.history.replaceState(
      window.history.state,
      "",
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`,
    );

    const intent = consumeCatalogCheckoutResumeIntent(window.sessionStorage, {
      organizationSlug: organization.slug,
      productSlug: item.slug,
    });
    if (!intent) {
      setNotice(
        "You're signed in. Review your selection and continue to payment.",
      );
      return;
    }

    setVariantId(intent.variantId);
    setSelectedPriceId(intent.selectedPriceId);
    setPaymentMethod(intent.paymentMethod);
    setPaymentOption(intent.paymentOption);
    setPlaces(
      intent.places ?? ((current) => setPlaceCount(current, intent.quantity)),
    );
    setOccurrenceId(intent.occurrenceId);
    setRecordingConsentAccepted(intent.recordingConsentAccepted);
    setMembershipPolicyAccepted(intent.membershipPolicyAccepted);
    setAddMembership(intent.addMembership);
    idempotencyKey.current = intent.idempotencyKey;
    membershipIdempotencyKey.current = intent.membershipIdempotencyKey;
    setNotice("Signed in. Returning you to secure checkout…");
    setResumingCheckout(true);
    setPendingResumeIntent(intent);
  }, [item.slug, organization.slug, resumeCheckout]);

  useEffect(() => {
    if (!initialMembershipCheckoutSessionId) return;
    let cancelled = false;
    startTransition(async () => {
      const payment = await catalogCheckoutStatusAction(
        initialMembershipCheckoutSessionId,
      );
      if (cancelled) return;
      if (!payment.ok) {
        setNotice(payment.error);
        return;
      }
      setMembershipComplete(true);
      setNotice("Membership paid. Activating your club access…");
      for (let attempt = 0; attempt < 18 && !cancelled; attempt += 1) {
        const response = await catalogOfferEligibilityAction(item.id);
        if (response.ok && response.eligibility.isMember) {
          setMemberActive(true);
          setNotice("Membership active. Choose your option below to continue.");
          return;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, attempt < 5 ? 650 : 1_100),
        );
      }
      if (!cancelled) {
        setNotice(
          "Your membership is paid and still activating. Refresh this page in a moment to continue.",
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialMembershipCheckoutSessionId, item.id]);

  const rememberCheckoutAndSignIn = (
    checkoutRole: CatalogCheckoutResumeIntent["checkoutRole"],
  ) => {
    saveCatalogCheckoutResumeIntent(window.sessionStorage, {
      organizationSlug: organization.slug,
      productSlug: item.slug,
      checkoutRole,
      variantId: variant?.id ?? variantId,
      selectedPriceId,
      paymentMethod,
      paymentOption,
      quantity,
      places,
      occurrenceId,
      recordingConsentAccepted,
      membershipPolicyAccepted,
      addMembership,
      idempotencyKey: idempotencyKey.current,
      membershipIdempotencyKey: membershipIdempotencyKey.current,
    });
    window.location.assign(authenticationHref);
  };

  /** The club balance before this purchase, for the roll afterwards. */
  const rememberCreditsBefore = () => {
    try {
      window.sessionStorage.setItem(
        creditsBeforeKey(organization.id),
        String(walletCredits),
      );
    } catch {
      // Without storage the confirmation simply shows no roll.
    }
  };
  /** Reads the server's balance now and rolls from the remembered one. */
  const showCreditChange = async () => {
    let before: number | undefined;
    try {
      const stored = window.sessionStorage.getItem(
        creditsBeforeKey(organization.id),
      );
      window.sessionStorage.removeItem(creditsBeforeKey(organization.id));
      before = stored === null ? undefined : Number(stored);
    } catch {
      before = undefined;
    }
    const after = await clubCreditsAction(organization.id);
    const change = creditChange({
      before: Number.isFinite(before) ? before : undefined,
      after: after.ok ? after.credits : undefined,
    });
    if (change) setCredits({ clubName: organization.name, ...change });
  };

  const startMembershipCheckout = (resuming = false) => {
    if (!membershipOffer || !membershipVariant || !membershipPrice) return;
    if (!resuming) setNotice(undefined);
    startTransition(async () => {
      const response = await startCatalogCheckoutAction({
        organizationSlug: organization.slug,
        productSlug: membershipOffer.slug,
        returnProductSlug: item.slug,
        checkoutRole: "membership",
        catalogItemId: membershipOffer.id,
        catalogVariantId: membershipVariant.id,
        catalogPriceId: membershipPrice.id,
        paymentMethod: "card",
        quantity: 1,
        idempotencyKey: membershipIdempotencyKey.current,
        membershipPolicyAccepted,
        promoCode: promoCode.trim() || undefined,
      });
      if (!response.ok) {
        if (response.authRequired) {
          if (resuming) {
            setResumingCheckout(false);
            setNotice(
              "We couldn't finish signing you in. Sign in again to continue your purchase.",
            );
            return;
          }
          rememberCheckoutAndSignIn("membership");
          return;
        }
        setResumingCheckout(false);
        setNotice(response.error);
        membershipIdempotencyKey.current = crypto.randomUUID();
        return;
      }
      if (response.result.checkoutUrl) {
        window.location.assign(response.result.checkoutUrl);
        return;
      }
      setNotice(
        "Membership added. Complete its participation waiver after your purchase is confirmed.",
      );
      setResumingCheckout(false);
      setMemberActive(true);
      setMembershipComplete(true);
      membershipIdempotencyKey.current = crypto.randomUUID();
    });
  };

  const startCheckout = (resuming = false) => {
    if (!variant || !canPurchase) return;
    if (!resuming) setNotice(undefined);
    startTransition(async () => {
      const response = await startCatalogCheckoutAction({
        organizationSlug: organization.slug,
        productSlug: item.slug,
        catalogItemId: item.id,
        catalogVariantId: variant.id,
        catalogPriceId: price?.id,
        paymentMethod,
        paymentOption,
        quantity,
        attendees,
        catalogSessionOccurrenceId: occurrenceId || undefined,
        recordingConsentAccepted,
        idempotencyKey: idempotencyKey.current,
        membershipPolicyAccepted: directMembershipPurchase
          ? membershipPolicyAccepted
          : undefined,
        promoCode: promoCode.trim() || undefined,
      });
      if (!response.ok) {
        if (response.authRequired) {
          if (resuming) {
            setResumingCheckout(false);
            setNotice(
              "We couldn't finish signing you in. Sign in again to continue your purchase.",
            );
            return;
          }
          rememberCheckoutAndSignIn("product");
          return;
        }
        setResumingCheckout(false);
        setNotice(response.error);
        idempotencyKey.current = crypto.randomUUID();
        return;
      }
      if (response.result.checkoutUrl) {
        rememberCreditsBefore();
        window.location.assign(response.result.checkoutUrl);
        return;
      }
      setComplete(true);
      setCompletedOrderId(response.result.orderId);
      setDemoPaymentSimulated(response.result.demoPaymentSimulated === true);
      const booked = item.upcomingOccurrences.find(
        (occurrence) => occurrence.key === occurrenceId,
      );
      if (fixedSession && booked) setBookedSession(booked);
      rememberCreditsBefore();
      void showCreditChange();
      setResumingCheckout(false);
      setCompletionMode(
        response.result.mode === "cash-reservation"
          ? "cash-reservation"
          : "purchase",
      );
      setNotice(
        response.result.mode === "organization-credit"
          ? `${response.result.creditsApplied} ${organization.name} credits applied.`
          : response.result.mode === "cash-reservation"
            ? `Reservation recorded. Pay ${organization.name} in person within 24 hours to keep it active.`
            : "Purchase confirmed. Complete the participation waiver below before you arrive.",
      );
      idempotencyKey.current = crypto.randomUUID();
    });
  };

  useEffect(() => {
    if (!pendingResumeIntent || resumeAttempted.current || checkingChild) {
      return;
    }

    if (membershipDisclosure && !membershipPolicyAccepted) {
      setPendingResumeIntent(undefined);
      setResumingCheckout(false);
      setNotice("Confirm the membership terms to continue to payment.");
      return;
    }
    if (requiresRecordingConsent && !recordingConsentAccepted) {
      setPendingResumeIntent(undefined);
      setResumingCheckout(false);
      setNotice("Confirm the recording notice to continue to payment.");
      return;
    }

    const resumesMembership =
      pendingResumeIntent.checkoutRole === "membership" && membershipStep;
    if (resumesMembership ? !canStartMembership : !canPurchase) {
      setPendingResumeIntent(undefined);
      setResumingCheckout(false);
      setNotice("Review your selection and continue to payment.");
      return;
    }

    resumeAttempted.current = true;
    setPendingResumeIntent(undefined);
    if (resumesMembership) {
      startMembershipCheckout(true);
    } else {
      startCheckout(true);
    }
  }, [
    canPurchase,
    canStartMembership,
    checkingChild,
    membershipDisclosure,
    membershipPolicyAccepted,
    membershipStep,
    pendingResumeIntent,
    recordingConsentAccepted,
    requiresRecordingConsent,
  ]);

  const currency = price?.currency ?? organization.currency;
  const blocked =
    (membershipStep ? !canStartMembership : !canPurchase) ||
    (Boolean(membershipDisclosure) && !membershipPolicyAccepted);
  // What the buyer still has to choose or agree to. The button is never
  // silently off for these: it says which one, and a tap leads to it.
  const requirements: readonly CheckoutRequirement[] = membershipStep
    ? [
        {
          id: "add-membership",
          name: membershipOffer?.title ?? "the membership",
          kind: "choice",
          prompt: `Add ${membershipOffer?.title ?? "the membership"} to continue`,
          satisfied: addMembership,
        },
        ...(membershipDisclosure
          ? [
              {
                id: "membership-terms",
                name: "the membership terms",
                kind: "agreement" as const,
                satisfied: membershipPolicyAccepted,
              },
            ]
          : []),
      ]
    : [
        ...(fixedSession
          ? [
              {
                id: "session",
                name: "a session",
                kind: "choice" as const,
                prompt: "Choose a session to continue",
                satisfied: Boolean(occurrenceId),
              },
            ]
          : []),
        ...(namePolicy === "required"
          ? [
              {
                id: "names",
                name: "the names",
                kind: "choice" as const,
                prompt:
                  item.type === "service"
                    ? "Name each player to continue"
                    : "Add each name to continue",
                satisfied: namesComplete,
              },
            ]
          : []),
        ...(requiresRecordingConsent
          ? [
              {
                id: "recording",
                name: "the recording and transcript notice",
                kind: "agreement" as const,
                satisfied: recordingConsentAccepted,
              },
            ]
          : []),
        ...(membershipDisclosure
          ? [
              {
                id: "membership-terms",
                name: "the membership terms",
                kind: "agreement" as const,
                satisfied: membershipPolicyAccepted,
              },
            ]
          : []),
      ];
  // What no tap here can fix (payments not set up, no stock, not enough
  // credits): the button is off and the reason is written under it.
  const unavailable = membershipStep
    ? !(
        membershipOffer &&
        membershipVariant &&
        membershipPrice &&
        organization.paymentsReady
      )
    : !(
        variant &&
        price &&
        available &&
        !checkingChild &&
        (!requiresMembership || memberActive) &&
        (paymentMethod !== "card" || organization.paymentsReady) &&
        (paymentMethod !== "credit" || walletCredits >= creditTotal) &&
        (!fixedSession || item.upcomingOccurrences.length > 0)
      );
  const readyLabel = membershipIncluded
    ? "Book with membership"
    : membershipStep
      ? "Add membership, then continue"
      : paymentMethod === "cash"
        ? "Reserve · pay in person"
        : paymentMethod === "credit"
          ? `Use ${creditTotal} credits`
          : "Continue to payment";
  const pay = payButton({ requirements, readyLabel });
  const pointedAt = (id: string) =>
    pointed?.id === id && pay.target === id ? pointed.nonce : undefined;
  const required = (id: string) => ({
    id: `ck-required-${id}`,
    "data-pointed": pointedAt(id) === undefined ? undefined : "",
    tabIndex: -1,
  });
  const needed = (id: string) =>
    pointedAt(id) === undefined ? null : (
      <p className="ck-needed" role="alert">
        {pay.label}
      </p>
    );
  const cardNeedsSetup =
    !organization.paymentsReady &&
    !membershipIncluded &&
    (paymentMethod === "card" || membershipStep);
  const totalWords = membershipIncluded
    ? "Included"
    : paymentMethod === "credit"
      ? `${creditTotal} credits`
      : money(checkoutTotal, currency);

  const waiverToSign = (requirementsToSign: readonly WaiverRequirement[]) =>
    requirementsToSign.some((requirement) => !requirement.complete) ? (
      <div className="ck-summary">
        <WaiverSignaturePanel
          onSigned={() => window.location.reload()}
          organizationId={organization.id}
          requirements={requirementsToSign}
        />
      </div>
    ) : null;

  if (complete) {
    // The purchase is confirmed: end where it is used, never on the form.
    const venue = club.venues[0];
    const confirmation = purchaseConfirmation({
      item,
      club,
      includes: offeringIncludes(item),
      occurrence: bookedSession
        ? {
            startsAt: bookedSession.startsAt,
            endsAt: bookedSession.endsAt,
            label: new Intl.DateTimeFormat("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
              timeZone: bookedSession.timezone,
              timeZoneName: "short",
            }).format(new Date(bookedSession.startsAt)),
          }
        : undefined,
      reserved: completionMode === "cash-reservation",
    });
    const booking =
      confirmation.next.kind === "booking" ? confirmation.next : undefined;
    const directions = booking && venue ? directionsHref(venue) : undefined;
    return (
      <>
        <PurchaseConfirmation
          confirmation={confirmation}
          credits={credits}
          nextDownload={booking ? `${item.slug}.ics` : undefined}
          nextHref={
            booking
              ? calendarHref({
                  uid: completedOrderId ?? item.id,
                  title: `${item.title} · ${organization.name}`,
                  startsAt: booking.startsAt,
                  endsAt: booking.endsAt,
                  location: venue?.name,
                })
              : nextStepHref(
                  confirmation.next,
                  { slug: organization.slug, catalog: club.catalog },
                  completedOrderId,
                )
          }
          secondary={[
            ...(directions
              ? [{ label: "Directions", href: directions, external: true }]
              : []),
            ...(booking ? [{ label: "Your bookings", href: "/app/play" }] : []),
            {
              label: `Back to ${organization.name}`,
              href: `/clubs/${organization.slug}`,
            },
          ]}
        >
          {demoPaymentSimulated ? <DemoPaymentNote /> : null}
          {notice && completionMode === "cash-reservation" ? (
            <p className="ck-confirm__label">{notice}</p>
          ) : null}
        </PurchaseConfirmation>
        {customerPaymentSchedule ? (
          <PaymentScheduleCard schedule={customerPaymentSchedule} />
        ) : null}
        {waiverToSign(itemWaiverRequirements)}
      </>
    );
  }

  return (
    <>
      {membershipComplete && memberActive && membershipOffer ? (
        <PurchaseConfirmation
          confirmation={{
            heading: "You're a member",
            lines: [
              ...(membershipOffer.shortSummary
                ? [membershipOffer.shortSummary]
                : []),
              ...offeringIncludes(membershipOffer).slice(0, 4),
            ],
            next: {
              kind: "resume-purchase",
              itemId: item.id,
              label: `Continue with ${item.title}`,
            },
          }}
          nextHref="#purchase"
        />
      ) : null}
      <section
        aria-labelledby="ck-purchase"
        className="ck-summary"
        id="purchase"
      >
        <header className="ck-between">
          <h2 className="ck-h2" id="ck-purchase">
            Choose your option
          </h2>
          {(complete || membershipIncluded) && (
            <Chip kind="status" tone="positive">
              {complete
                ? completionMode === "cash-reservation"
                  ? "Reserved"
                  : "Confirmed"
                : "Included"}
            </Chip>
          )}
        </header>
        {membershipIncluded && (
          <p className="ck-fact">
            <Icon name="check" />
            <span className="ck-option__text">
              <strong>No payment needed.</strong>
              <small>
                This booking is included in your active membership
                {membershipRemainingBookings !== undefined
                  ? ` · ${membershipRemainingBookings} left this cycle`
                  : ""}
                .
              </small>
            </span>
          </p>
        )}
        {customerPaymentSchedule && (
          <PaymentScheduleCard schedule={customerPaymentSchedule} />
        )}
        {(complete || membershipComplete) &&
          (membershipComplete
            ? membershipWaiverRequirements
            : itemWaiverRequirements
          ).some((requirement) => !requirement.complete) && (
            <WaiverSignaturePanel
              onSigned={() => window.location.reload()}
              organizationId={organization.id}
              requirements={
                membershipComplete
                  ? membershipWaiverRequirements
                  : itemWaiverRequirements
              }
            />
          )}
        <VariantPicker
          item={item}
          onSelect={(next) => {
            setVariantId(next.id);
            setSelectedPriceId("");
          }}
          selectedId={variant?.id}
        />
        {fixedSession && (
          <div className="td-field ck-required" {...required("session")}>
            <label className="td-field__label" htmlFor={sessionSelectId}>
              Choose your session
            </label>
            {item.upcomingOccurrences.length === 0 ? (
              <p className="ck-fact">No coach-supported times available</p>
            ) : (
              <Select
                id={sessionSelectId}
                onValueChange={(next) => setOccurrenceId(next ?? "")}
                options={item.upcomingOccurrences.map((occurrence) => ({
                  value: occurrence.key,
                  label: `${new Intl.DateTimeFormat("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                    timeZone: occurrence.timezone,
                    timeZoneName: "short",
                  }).format(new Date(occurrence.startsAt))}${
                    occurrence.availableCoaches.length === 1
                      ? ` · ${occurrence.availableCoaches[0]?.displayName}`
                      : ""
                  }`,
                }))}
                value={occurrenceId}
              />
            )}
            <p className="td-field__hint" id={`${sessionSelectId}-hint`}>
              Times only appear when the required coaching team is available.
            </p>
            {needed("session")}
          </div>
        )}
        {choosesPlaces ? (
          <PlacesStepper
            detail={
              fixedSession || tracksInventory
                ? `${placesLeft} available`
                : "Prepared after purchase"
            }
            maximum={maximumPlaces}
            noun={fixedSession ? "player" : "item"}
            onChange={changePlaces}
            places={places}
            title={fixedSession ? "Players" : "Quantity"}
          />
        ) : null}
        {namePolicy !== "off" ? (
          <div className="ck-required" {...required("names")}>
            <PlaceNames
              hint={
                item.type === "service"
                  ? "Choose yourself, your children, or add a name."
                  : "One name for each. Choose from your account or type it."
              }
              label={
                item.type === "service" ? "Who's playing?" : "Who is it for?"
              }
              maximum={choosesPlaces ? maximumPlaces : 1}
              onChange={changePlaces}
              people={people}
              places={places}
              policy={namePolicy}
              rowLabel={item.type === "service" ? "Player" : "Name"}
            />
            {needed("names")}
          </div>
        ) : null}
        {requiresRecordingConsent && (
          <div className="ck-doc ck-required" {...required("recording")}>
            <Checkbox
              checked={recordingConsentAccepted}
              description="I understand this coaching session is configured to record and transcribe the Google Meet. Duna stores the recording, transcript, AI summary, and action items with this session record."
              label="Recording and transcript notice"
              onCheckedChange={(checked) =>
                setRecordingConsentAccepted(checked === true)
              }
            />
            {needed("recording")}
          </div>
        )}
        {!membershipIncluded &&
          paymentMethod === "card" &&
          cardPrices.length > 1 && (
            <div className="ck-stack">
              <div
                aria-label="Choose how to join"
                className="ck-options"
                role="radiogroup"
              >
                {cardPrices.map((candidate) => {
                  const active = candidate.id === cardPrice?.id;
                  const interval =
                    candidate.recurringInterval === "year"
                      ? "Annual"
                      : candidate.recurringInterval === "month"
                        ? "Monthly"
                        : "Pay once";
                  return (
                    <button
                      aria-checked={active}
                      className="ck-option ck-option--plain"
                      key={candidate.id}
                      onClick={() => setSelectedPriceId(candidate.id)}
                      role="radio"
                      type="button"
                    >
                      <span className="ck-option__text">
                        <strong>{interval}</strong>
                        <small>
                          {money(
                            candidate.amountMinor ?? 0,
                            candidate.currency ?? organization.currency,
                          )}
                          {candidate.recurringInterval === "year"
                            ? ` / year · ${money(
                                Math.round((candidate.amountMinor ?? 0) / 12),
                                candidate.currency ?? organization.currency,
                              )}/mo equivalent`
                            : candidate.recurringInterval
                              ? ` / ${candidate.recurringInterval}`
                              : ""}
                        </small>
                      </span>
                      {candidate.recurringInterval === "year" &&
                      annualSavingsPercent > 0 ? (
                        <Chip kind="status" tone="positive">
                          Save {annualSavingsPercent}%
                        </Chip>
                      ) : (
                        <span />
                      )}
                    </button>
                  );
                })}
              </div>
              {cardPrice?.recurringInterval === "year" ? (
                <p className="ck-copy">
                  The full 12-month membership is paid now. Every monthly credit
                  and included-booking allowance for the year is issued upfront.
                </p>
              ) : null}
            </div>
          )}
        {!membershipIncluded && (
          <div
            aria-label="Payment method"
            className="ck-options"
            role="radiogroup"
          >
            {item.allowCard && (
              <button
                aria-checked={paymentMethod === "card"}
                className="ck-option"
                onClick={() => setPaymentMethod("card")}
                role="radio"
                type="button"
              >
                <Icon name="card" />
                <span className="ck-option__text">
                  <strong>Card</strong>
                  <small>
                    {cardPrice?.amountMinor !== undefined
                      ? money(
                          cardPrice?.amountMinor ?? 0,
                          cardPrice?.currency ?? organization.currency,
                        )
                      : "Online"}
                  </small>
                </span>
              </button>
            )}
            {item.allowCredits && (
              <button
                aria-checked={paymentMethod === "credit"}
                className="ck-option"
                onClick={() => {
                  setPaymentMethod("credit");
                  setPaymentOption("upfront");
                }}
                role="radio"
                type="button"
              >
                <Icon name="credit-pack" />
                <span className="ck-option__text">
                  <strong>{organization.name} credits</strong>
                  <small>{walletCredits} available</small>
                </span>
              </button>
            )}
            {item.allowCash && (
              <button
                aria-checked={paymentMethod === "cash"}
                className="ck-option"
                onClick={() => {
                  setPaymentMethod("cash");
                  setPaymentOption("upfront");
                }}
                role="radio"
                type="button"
              >
                <Icon name="pay" />
                <span className="ck-option__text">
                  <strong>Cash</strong>
                  <small>
                    {cashPrice?.amountMinor !== undefined
                      ? money(
                          cashPrice.amountMinor,
                          cashPrice.currency ?? organization.currency,
                        )
                      : "Pay in person"}
                  </small>
                </span>
              </button>
            )}
          </div>
        )}
        {!membershipIncluded && installmentsAvailable ? (
          <div className="ck-stack">
            <div
              aria-label="Choose how to pay"
              className="ck-options"
              role="radiogroup"
            >
              <button
                aria-checked={paymentOption === "upfront"}
                className="ck-option ck-option--plain"
                onClick={() => setPaymentOption("upfront")}
                role="radio"
                type="button"
              >
                <span className="ck-option__text">
                  <strong>Pay upfront</strong>
                  <small>{money(upfrontUnitMinor, currency)}</small>
                </span>
                {installmentIncreasePercent > 0 ? (
                  <Chip kind="status" tone="positive">
                    Save {installmentIncreasePercent}%
                  </Chip>
                ) : (
                  <span />
                )}
              </button>
              <button
                aria-checked={paymentOption === "installments"}
                className="ck-option ck-option--plain"
                onClick={() => setPaymentOption("installments")}
                role="radio"
                type="button"
              >
                <span className="ck-option__text">
                  <strong>{installmentCount} monthly payments</strong>
                  <small>{money(installmentAmountMinor, currency)} each</small>
                </span>
                <span className="ck-money">
                  {money(payOverTimeUnitMinor, currency)} total
                </span>
              </button>
            </div>
            <p className="ck-copy">
              Future payments are automatic. By choosing installments, you
              authorize the full fixed schedule shown above; the plan ends after
              payment {installmentCount}.
            </p>
          </div>
        ) : null}
        {membershipStep && (
          <div className="ck-doc ck-required" {...required("add-membership")}>
            <Checkbox
              checked={addMembership}
              description={`Required for this purchase${
                membershipPrice?.amountMinor !== undefined
                  ? ` · ${money(
                      membershipPrice.amountMinor,
                      membershipPrice.currency ?? organization.currency,
                    )}${
                      membershipPrice.recurringInterval
                        ? ` / ${membershipPrice.recurringInterval}`
                        : ""
                    }`
                  : ""
              }`}
              label={`Add ${membershipOffer?.title ?? `${organization.name} membership`}`}
              onCheckedChange={(checked) => setAddMembership(checked === true)}
            />
            {needed("add-membership")}
          </div>
        )}
        {!membershipIncluded && paymentMethod === "card" ? (
          <Field
            hint="Eligibility and limits are checked before payment."
            label="Promo code"
            optional
          >
            <Input
              autoCapitalize="characters"
              maxLength={48}
              onValueChange={(value) =>
                setPromoCode(String(value ?? "").toUpperCase())
              }
              placeholder="Enter code"
              value={promoCode}
            />
          </Field>
        ) : null}
        <dl className="ck-lines">
          <div className="ck-lines__total">
            <dt>
              {membershipIncluded
                ? "Member benefit"
                : dunaServiceFeeEligible
                  ? dunaServiceFeeWaived
                    ? "Total · Premium fee waiver"
                    : "Total · includes 7.5% Duna fee"
                  : "Total"}
            </dt>
            <dd>{totalWords}</dd>
          </div>
        </dl>
        {notice && (
          <Notice
            role="status"
            tone={complete || resumingCheckout ? "positive" : "info"}
          >
            {notice}
          </Notice>
        )}
        {resumingCheckout ? (
          <Progress aria-label="Returning to secure checkout" value={null} />
        ) : null}
        {membershipDisclosure && (
          <div className="ck-doc ck-required" {...required("membership-terms")}>
            <Checkbox
              checked={membershipPolicyAccepted}
              description={membershipDisclosure}
              label="I agree to the membership terms."
              onCheckedChange={(checked) =>
                setMembershipPolicyAccepted(checked === true)
              }
            />
            {needed("membership-terms")}
          </div>
        )}
        {cardNeedsSetup ? (
          <NotConfigured
            compact
            feature="Card payment at this club"
            owner={organization.name}
          />
        ) : null}
        <Button
          block
          className="ck-pay"
          data-agent-confirm={
            membershipStep
              ? `Starts the membership purchase at ${organization.name}`
              : paymentMethod === "cash"
                ? `Reserves ${item.title} to pay ${organization.name} in person`
                : paymentMethod === "credit"
                  ? `Uses ${creditTotal} ${organization.name} credits for ${item.title}`
                  : `Continues to payment of ${totalWords} for ${item.title}`
          }
          disabled={unavailable || complete}
          loading={isPending}
          onClick={() => {
            if (!pay.ready && pay.target) {
              // Scroll to what is missing, outline it and say what to do.
              setPointed({ id: pay.target, nonce: Date.now() });
              const target = document.getElementById(
                `ck-required-${pay.target}`,
              );
              target?.scrollIntoView({ block: "center", behavior: "smooth" });
              target?.focus({ preventScroll: true });
              return;
            }
            if (blocked) return;
            setPointed(undefined);
            if (membershipStep) startMembershipCheckout();
            else startCheckout();
          }}
          size="lg"
          variant="primary"
        >
          {isPending
            ? "Preparing…"
            : complete
              ? completionMode === "cash-reservation"
                ? "Reserved"
                : "Purchased"
              : pay.label}
        </Button>
        {pay.remaining && !complete ? (
          <p className="ck-copy">{pay.remaining}</p>
        ) : null}
        {paymentMethod === "cash" && (
          <p className="ck-copy">
            Duna records a 24-hour reservation. Pay {organization.name} directly
            in person; the organization confirms the payment.
          </p>
        )}
        {!canPurchase &&
          paymentMethod === "credit" &&
          walletCredits < creditTotal && (
            <p className="ck-copy" role="status">
              You need {creditTotal - walletCredits} more {organization.name}{" "}
              credits.{" "}
              <a href={`/clubs/${organization.slug}#join`}>Add credits</a>
            </p>
          )}
        {membershipStep && !membershipOffer && (
          <p className="ck-copy" role="status">
            {organization.name} needs to publish a membership before this
            product can be purchased.
          </p>
        )}
        {!available ? (
          <p className="ck-copy" role="status">
            Only {placesLeft} left. Lower the number to continue.
          </p>
        ) : null}
        {childNeedsMembership ? (
          <p className="ck-copy" role="status">
            Only {organization.name} members can book this, and {childName}{" "}
            isn&apos;t a member yet.
          </p>
        ) : null}
        {buyerIncluded && quantity > 1 ? (
          <p className="ck-copy" role="status">
            Your membership includes one place at a time. To use it, book
            yourself first, then book the others.
          </p>
        ) : null}
        <p className="ck-trust">
          <Icon name="policy" size="inline" />
          {paymentMethod === "card"
            ? "Pay by card, Link, or a saved payment method."
            : paymentMethod === "credit"
              ? `${organization.name} credits stay with this club.`
              : `Reserve now; ${organization.name} collects payment in person.`}
        </p>
      </section>
    </>
  );
}
