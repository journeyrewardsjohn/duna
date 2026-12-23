/**
 * What a club's page loads and does (M-TOUR): the storefront and coaches,
 * the chosen product and its checkout choices, the purchase itself, and the
 * waiver that may follow it. The loading, the checkout calls, the order of
 * steps and every confirmation are the old page's, moved here unchanged; a
 * person still confirms each payment in the payment sheet and each waiver
 * with their own name.
 */
import {
  firstVariant,
  BILLING_ADDRESS_REQUIRED_MESSAGE,
  isBillingAddressRequiredMessage,
} from "@duna/core";
import { report } from "@duna/observability";
import { useHaptics } from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, Share } from "react-native";
import { dunaWebUrl, type DunaApiClient } from "../../../../mobile-api";
import { usePlayerRuntime } from "../../../../runtime";
import {
  paymentResultCopy,
  settlePayment,
  type PaymentResult,
} from "../../payments/payment-flow";
import { usePaymentRunner } from "../../payments/use-payments";
import {
  confirmationFor,
  creditShortfall,
  productRequirements,
  reviewNeeded,
  type Confirmation,
  type NextStep,
} from "./club-checkout";
import {
  checkoutFacts,
  hasFixedSessions,
  isMembership,
  isSignerRole,
  occurrenceLabel,
  preferredPrice,
  priceLabel,
  signerRoleLabel,
  type CatalogItem,
  type Coach,
  type Eligibility,
  type PaymentKind,
  type PaymentOption,
  type Storefront,
  type WaiverRequirement,
  type WaiverSignerRole,
} from "./club-page-model";

type CheckoutResult = Awaited<
  ReturnType<DunaApiClient["player"]["startCatalogCheckout"]["mutate"]>
>;
export type CreditPacks = NonNullable<
  Awaited<ReturnType<DunaApiClient["player"]["creditPacks"]["query"]>>
>;
export type CreditPack = CreditPacks["packs"][number];
export type UnscheduledLesson = Awaited<
  ReturnType<DunaApiClient["player"]["lessons"]["unscheduled"]["query"]>
>[number];
export interface BillingAddress {
  readonly country: string;
  readonly postalCode: string;
}

/** One purchase from the button to its confirmation. */
export interface Attempt {
  readonly item: CatalogItem;
  readonly kind: PaymentKind;
  readonly result: CheckoutResult;
  /** The membership bought with it, when one was required. */
  readonly membership?: CatalogItem;
  /** The purchase the buyer was making when they stopped to add credits. */
  readonly returnTo?: CatalogItem;
  readonly priceLabel: string;
}

export type Checkout =
  | { readonly phase: "idle" }
  /** Tax applies and the server needs a billing location first. */
  | {
      readonly phase: "address";
      readonly item: CatalogItem;
      readonly kind: PaymentKind;
      readonly returnTo?: CatalogItem;
      readonly priceId?: string;
      readonly message?: string;
    }
  /** Every line and every charge, before anything is taken. */
  | { readonly phase: "review"; readonly attempt: Attempt }
  | { readonly phase: "paying" | "confirming"; readonly attempt: Attempt }
  | {
      readonly phase: "done";
      readonly attempt: Attempt;
      readonly confirmation: Confirmation;
      readonly credits?: {
        readonly before: number;
        readonly after: number;
        readonly club: string;
      };
    }
  | {
      readonly phase: "not-charged" | "confirming-later";
      readonly attempt?: Attempt;
      readonly copy: { readonly heading: string; readonly body: string };
      readonly reference?: string;
    }
  | {
      readonly phase: "add-credits";
      readonly shortBy: number;
      readonly returnTo?: CatalogItem;
      readonly packs: CreditPacks;
    };

export function useClubPage(slug: string | undefined) {
  const { client, dashboard, publicClient, refresh } = usePlayerRuntime();
  const [storefront, setStorefront] = useState<Storefront>();
  const [coaches, setCoaches] = useState<readonly Coach[]>([]);
  const [error, setError] = useState<string>();
  const [errorReference, setErrorReference] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selectedItem, setSelectedItem] = useState<CatalogItem>();
  const [selectedVariantId, setSelectedVariantId] = useState<string>();
  const [selectedPriceId, setSelectedPriceId] = useState<string>();
  const [promoCode, setPromoCode] = useState("");
  const [membershipTermsAccepted, setMembershipTermsAccepted] = useState(false);
  const [selectedOccurrenceId, setSelectedOccurrenceId] = useState<string>();
  const [recordingConsentAccepted, setRecordingConsentAccepted] =
    useState(false);
  const [paymentKind, setPaymentKind] = useState<PaymentKind>("card");
  const [paymentOption, setPaymentOption] = useState<PaymentOption>("upfront");
  const [eligibility, setEligibility] = useState<Eligibility>();
  const [addMembership, setAddMembership] = useState(true);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkout, setCheckout] = useState<Checkout>({ phase: "idle" });
  const [creditPacks, setCreditPacks] = useState<CreditPacks>();
  const [unscheduledLessons, setUnscheduledLessons] = useState<
    readonly UnscheduledLesson[]
  >([]);
  const [attention, setAttention] = useState<{
    readonly id: string;
    readonly nonce: number;
  }>();
  const [resumeKind, setResumeKind] = useState<PaymentKind>();
  const attemptKey = useRef<string>(Crypto.randomUUID());
  const payments = usePaymentRunner();
  const haptics = useHaptics();
  const [waiverRequirements, setWaiverRequirements] = useState<
    readonly WaiverRequirement[]
  >([]);
  const [waiverVisible, setWaiverVisible] = useState(false);
  const [waiverScrolled, setWaiverScrolled] = useState(false);
  const [waiverVerified, setWaiverVerified] = useState(false);
  const [waiverName, setWaiverName] = useState("");
  const [remainingWaiverSignerRoles, setRemainingWaiverSignerRoles] = useState<
    readonly WaiverSignerRole[]
  >([]);

  useEffect(() => {
    if (!slug || !publicClient) return;
    let active = true;
    setLoading(true);
    setError(undefined);
    setErrorReference(undefined);
    setSelectedItem(undefined);
    void Promise.all([
      publicClient.public.organizationStorefront.query({ slug }),
      publicClient.public.coaches.query({ organizationSlug: slug }),
    ])
      .then(([nextStorefront, nextCoaches]) => {
        if (!active) return;
        setStorefront(nextStorefront);
        setCoaches(nextCoaches);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setErrorReference(
          report(reason, { event: "player.club_page.load_failed" }),
        );
        setError(
          reason instanceof Error
            ? reason.message
            : "Duna could not open this organization.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt, publicClient, slug]);

  useEffect(() => {
    const item = selectedItem;
    setSelectedVariantId(item ? firstVariant(item.variants)?.id : undefined);
    setSelectedPriceId(undefined);
    setPromoCode("");
    setMembershipTermsAccepted(false);
    // Returning from "Add credits": the purchase is ready to confirm with
    // credits, the way it was being made.
    setPaymentKind(
      resumeKind && item?.allowCredits
        ? resumeKind
        : item?.allowCard
          ? "card"
          : item?.allowCredits
            ? "credit"
            : "cash",
    );
    setResumeKind(undefined);
    setAttention(undefined);
    setPaymentOption("upfront");
    setAddMembership(true);
    setSelectedOccurrenceId(item?.upcomingOccurrences[0]?.key);
    setRecordingConsentAccepted(false);
    setEligibility(undefined);
    if (!item || !client) return;
    let active = true;
    void client.player.catalogOfferEligibility
      .query({ catalogItemId: item.id })
      .then((result) => {
        if (active) setEligibility(result);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, selectedItem]);

  const events = useMemo(
    () =>
      (dashboard?.events ?? [])
        .filter(
          (event) =>
            event.organizationId === storefront?.organizationId ||
            event.organizationSlug === slug,
        )
        .filter((event) => new Date(event.endsAt).getTime() >= Date.now())
        .sort((left, right) => left.startsAt.localeCompare(right.startsAt)),
    [dashboard?.events, slug, storefront?.organizationId],
  );

  const membershipOffers = useMemo(
    () => storefront?.catalog.filter(isMembership) ?? [],
    [storefront],
  );

  /** The server's balance and the packs this club sells. */
  async function loadCredits(): Promise<CreditPacks | undefined> {
    if (!client || !storefront) return undefined;
    const packs =
      (await client.player.creditPacks
        .query({ organizationSlug: storefront.slug })
        .catch(() => null)) ?? undefined;
    setCreditPacks(packs);
    return packs;
  }

  /** Paid lessons at this club that still need a time. */
  async function loadLessons(): Promise<void> {
    if (!client || !storefront) return;
    setUnscheduledLessons(
      await client.player.lessons.unscheduled
        .query({ organizationId: storefront.organizationId })
        .catch(() => []),
    );
  }

  function variantOf(item: CatalogItem) {
    return (
      (item.id === selectedItem?.id
        ? item.variants.find((candidate) => candidate.id === selectedVariantId)
        : undefined) ?? item.variants[0]
    );
  }

  /** Starts a purchase on the server. Nothing is charged by this call. */
  async function start(
    item: CatalogItem,
    requestedKind: PaymentKind,
    options: {
      readonly membership?: CatalogItem;
      readonly billingAddress?: BillingAddress;
      readonly priceId?: string;
    },
  ) {
    if (!client || !storefront) {
      throw new Error("Sign in to purchase from this club.");
    }
    const variant = variantOf(item);
    if (!variant)
      throw new Error("This product does not have an available option.");
    const purchasingSelectedItem = item.id === selectedItem?.id;
    const itemEligibility = purchasingSelectedItem
      ? eligibility
      : await client.player.catalogOfferEligibility.query({
          catalogItemId: item.id,
        });
    // A membership bought with this purchase makes the member price apply.
    const asMember = Boolean(itemEligibility?.isMember || options.membership);
    const price = options.priceId
      ? variant.prices.find((candidate) => candidate.id === options.priceId)
      : purchasingSelectedItem && requestedKind === "card" && selectedPriceId
        ? variant.prices.find(
            (candidate) =>
              candidate.id === selectedPriceId &&
              candidate.paymentKind === "card",
          )
        : preferredPrice(variant, requestedKind, asMember);
    if (!price) throw new Error("That payment option is not available.");
    const fixedSession = hasFixedSessions(item);
    if (fixedSession && (!purchasingSelectedItem || !selectedOccurrenceId)) {
      throw new Error("Choose an upcoming coach-supported session.");
    }
    const membershipVariant = options.membership?.variants[0];
    if (options.membership && !membershipVariant) {
      throw new Error("This membership does not have an available option.");
    }
    const path = `/clubs/${storefront.slug}/products/${item.slug}`;
    const result = await client.player.startCatalogCheckout.mutate({
      catalogItemId: item.id,
      catalogVariantId: variant.id,
      catalogPriceId: price.id,
      paymentMethod: requestedKind,
      paymentOption:
        purchasingSelectedItem && requestedKind === "card"
          ? paymentOption
          : "upfront",
      paymentSurface: Platform.OS === "web" ? "hosted" : "native",
      promoCode:
        purchasingSelectedItem && requestedKind === "card"
          ? promoCode.trim() || undefined
          : undefined,
      quantity: 1,
      catalogSessionOccurrenceId:
        fixedSession && purchasingSelectedItem
          ? selectedOccurrenceId
          : undefined,
      recordingConsentAccepted:
        purchasingSelectedItem && recordingConsentAccepted,
      successUrl: `${dunaWebUrl}${path}?checkout=success`,
      cancelUrl: `${dunaWebUrl}${path}?checkout=cancelled`,
      // One key per attempt: a second tap returns the first attempt.
      idempotencyKey: attemptKey.current,
      membershipPolicyAccepted: isMembership(item)
        ? membershipTermsAccepted
        : undefined,
      billingAddress: options.billingAddress,
      requiredMembership:
        options.membership && membershipVariant
          ? {
              catalogItemId: options.membership.id,
              catalogVariantId: membershipVariant.id,
              membershipPolicyAccepted: membershipTermsAccepted,
            }
          : undefined,
    });
    return { result, price };
  }

  function occurrenceOf(item: CatalogItem) {
    const occurrence =
      item.id === selectedItem?.id
        ? item.upcomingOccurrences.find(
            (candidate) => candidate.key === selectedOccurrenceId,
          )
        : undefined;
    return occurrence
      ? {
          startsAt: occurrence.startsAt,
          endsAt: occurrence.endsAt,
          label: occurrenceLabel(occurrence),
        }
      : undefined;
  }

  /** The purchase is confirmed: show where it is used next. */
  async function finish(attempt: Attempt, reserved = false) {
    const before = creditPacks?.credits;
    const [after] = await Promise.all([loadCredits(), refresh()]);
    if (client && selectedItem) {
      // A membership just bought changes what the open product needs.
      void client.player.catalogOfferEligibility
        .query({ catalogItemId: selectedItem.id })
        .then(setEligibility)
        .catch(() => undefined);
    }
    haptics.confirmed(2);
    const confirmation = confirmationFor({
      item: attempt.item,
      storefront: storefront!,
      membership: attempt.membership,
      occurrence: occurrenceOf(attempt.item),
      returnTo: attempt.returnTo,
      reserved,
    });
    void loadLessons();
    setCheckout({
      phase: "done",
      attempt,
      // "Pick a time" is for this paid order.
      confirmation:
        confirmation.next.kind === "pick-time"
          ? {
              ...confirmation,
              next: { ...confirmation.next, orderId: attempt.result.orderId },
            }
          : confirmation,
      // The balance is the server's, read after confirmation.
      credits:
        after && before !== undefined && after.credits !== before
          ? { before, after: after.credits, club: after.organizationName }
          : undefined,
    });
    attemptKey.current = Crypto.randomUUID();
    void promptForPostPurchaseWaiver(
      attempt.membership ? [attempt.membership, attempt.item] : [attempt.item],
    );
  }

  function settle(attempt: Attempt, result: PaymentResult) {
    if (result.kind === "paid") return finish(attempt);
    attemptKey.current = Crypto.randomUUID();
    if (result.kind === "not-charged") haptics.refused();
    setCheckout({
      phase: result.kind === "not-charged" ? "not-charged" : "confirming-later",
      attempt,
      copy: paymentResultCopy(result, attempt.item.title),
    });
    return undefined;
  }

  /** The buyer confirmed the review: open the sheet, or sheets. */
  async function pay(attempt: Attempt) {
    const { result } = attempt;
    setCheckout({ phase: "paying", attempt });
    const confirming = () => setCheckout({ phase: "confirming", attempt });
    try {
      const bundle = result.requiredMembership;
      if (bundle?.paymentSheet || bundle?.checkoutUrl) {
        if (result.paymentSheet) {
          // A card purchase is authorised first; it is taken only when the
          // membership is paid, and released if it is not.
          const authorised = await payments.authorise({
            sheet: result.paymentSheet,
            quote: result.charge,
          });
          if (authorised === "cancelled") {
            await payments.abandon({ orderId: bundle.orderId });
            await settle(attempt, { kind: "not-charged", reason: "cancelled" });
            return;
          }
        }
        let membershipResult: PaymentResult;
        if (bundle.paymentSheet) {
          membershipResult = await payments.pay({
            title: bundle.title,
            sheet: bundle.paymentSheet,
            quote: bundle.charge,
            orderId: bundle.orderId,
            onConfirming: confirming,
          });
        } else {
          // Native checkout is switched off: the membership is paid on the
          // hosted page. The held purchase completes the same way when the
          // server records it as paid, and is released if it is not.
          await WebBrowser.openBrowserAsync(bundle.checkoutUrl!);
          confirming();
          membershipResult = await settlePayment({
            present: async () => "completed",
            readOutcome: () =>
              payments.readOutcome({ orderId: bundle.orderId }),
            cancel: () => payments.readOutcome({ orderId: bundle.orderId }),
            maxWaitMs: 12_000,
          });
        }
        if (membershipResult.kind !== "paid") {
          await settle(attempt, membershipResult);
          return;
        }
        // The server completes the held purchase; read its own outcome.
        await settle(
          attempt,
          await settlePayment({
            present: async () => "completed",
            readOutcome: () =>
              payments.readOutcome({ orderId: result.orderId }),
            cancel: () => payments.readOutcome({ orderId: result.orderId }),
          }),
        );
        return;
      }
      if (result.paymentSheet) {
        await settle(
          attempt,
          await payments.pay({
            title: attempt.item.title,
            sheet: result.paymentSheet,
            quote: result.charge,
            orderId: result.orderId,
            onConfirming: confirming,
          }),
        );
        return;
      }
      if (result.checkoutUrl) {
        // The hosted page: the web app, and physical goods (their delivery
        // address is collected there).
        await WebBrowser.openBrowserAsync(result.checkoutUrl);
        if (Platform.OS === "web") {
          setCheckout({ phase: "idle" });
          return;
        }
        confirming();
        await settle(
          attempt,
          await settlePayment({
            present: async () => "completed",
            readOutcome: () =>
              payments.readOutcome({ orderId: result.orderId }),
            cancel: () => payments.readOutcome({ orderId: result.orderId }),
            maxWaitMs: 12_000,
          }),
        );
        return;
      }
      if (result.mode === "awaiting-membership") {
        // Held for a membership that needed no payment: the server has
        // completed it; read that rather than assume it.
        await settle(
          attempt,
          await settlePayment({
            present: async () => "completed",
            readOutcome: () =>
              payments.readOutcome({ orderId: result.orderId }),
            cancel: () => payments.readOutcome({ orderId: result.orderId }),
            maxWaitMs: 8_000,
          }),
        );
        return;
      }
      await finish(attempt, result.mode === "cash-reservation");
    } catch (reason) {
      failed(attempt, reason);
    }
  }

  function failed(attempt: Attempt | undefined, reason: unknown) {
    attemptKey.current = Crypto.randomUUID();
    haptics.refused();
    const reference = report(reason, { event: "player.club_page.checkout" });
    setCheckout({
      phase: "not-charged",
      attempt,
      copy: {
        heading: "This purchase could not start",
        body:
          reason instanceof Error
            ? reason.message
            : "Please try again. Nothing was charged.",
      },
      reference,
    });
  }

  /** From the button to the review (or straight to the sheet). */
  async function begin(
    item: CatalogItem,
    kind: PaymentKind,
    options: {
      readonly billingAddress?: BillingAddress;
      readonly returnTo?: CatalogItem;
      readonly priceId?: string;
    } = {},
  ) {
    if (checkoutBusy) return;
    setCheckoutBusy(true);
    const requiresMembership =
      (item.membershipRequired || item.visibility === "members") &&
      (item.id === selectedItem?.id
        ? eligibility?.isMember === false
        : creditPacks?.isMember === false);
    const membership = requiresMembership ? membershipOffers[0] : undefined;
    try {
      if (requiresMembership && !membership) {
        throw new Error(
          "This club needs to publish a membership before this product can be purchased.",
        );
      }
      if (kind === "credit" && !eligibility?.included) {
        // Checked before anything is started: a purchase short of credits
        // offers to add them, and comes back here.
        const variant = variantOf(item);
        const needed = preferredPrice(
          variant,
          "credit",
          Boolean(eligibility?.isMember || membership),
        )?.creditAmount;
        const wallet = await loadCredits();
        const shortBy = creditShortfall({
          needed: needed ?? undefined,
          balance: wallet?.credits,
        });
        if (shortBy > 0 && wallet) {
          setCheckout({
            phase: "add-credits",
            shortBy,
            returnTo: item,
            packs: wallet,
          });
          return;
        }
      }
      const { result, price } = await start(item, kind, {
        membership,
        billingAddress: options.billingAddress,
        priceId: options.priceId,
      });
      const attempt: Attempt = {
        item,
        kind,
        result,
        membership: result.requiredMembership ? membership : undefined,
        returnTo: options.returnTo,
        priceLabel: priceLabel(price),
      };
      if (
        reviewNeeded({
          charge: result.charge,
          bundled: Boolean(result.requiredMembership),
          shownPriceMinor: price.amountMinor ?? undefined,
        })
      ) {
        setCheckout({ phase: "review", attempt });
        return;
      }
      await pay(attempt);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      if (isBillingAddressRequiredMessage(message)) {
        attemptKey.current = Crypto.randomUUID();
        setCheckout({
          phase: "address",
          item,
          kind,
          returnTo: options.returnTo,
          priceId: options.priceId,
          message:
            message === BILLING_ADDRESS_REQUIRED_MESSAGE ? undefined : message,
        });
        return;
      }
      failed(undefined, reason);
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function promptForPostPurchaseWaiver(items: readonly CatalogItem[]) {
    if (!client || !storefront) return;
    const requirementSets = await Promise.all(
      items.map((item) =>
        client.player.waiverRequirements
          .query({
            organizationId: storefront.organizationId,
            catalogItemId: item.id,
          })
          .catch(() => []),
      ),
    );
    const requirements = Array.from(
      new Map(
        requirementSets
          .flat()
          .map((requirement) => [requirement.documentId, requirement]),
      ).values(),
    );
    if (requirements.every((requirement) => requirement.complete)) return;
    setWaiverRequirements(requirements);
    setWaiverScrolled(false);
    setWaiverVerified(false);
    setWaiverName("");
    setRemainingWaiverSignerRoles([]);
    setWaiverVisible(true);
  }

  const requirements = selectedItem
    ? productRequirements({
        facts: checkoutFacts({
          item: selectedItem,
          variantId: selectedVariantId,
          priceId: selectedPriceId,
          paymentKind,
          eligibility,
        }),
        occurrenceChosen: Boolean(selectedOccurrenceId),
        addMembership,
        membershipTitle: membershipOffers[0]?.title,
        membershipTermsAccepted,
        recordingConsentAccepted,
      })
    : [];

  /** The button: pays when ready, otherwise leads to what is missing. */
  async function completePurchase() {
    const item = selectedItem;
    if (!item) return;
    const missing = requirements.find((entry) => !entry.satisfied);
    if (missing) {
      haptics.selection();
      setAttention({ id: missing.id, nonce: Date.now() });
      return;
    }
    setAttention(undefined);
    await begin(item, paymentKind);
  }

  const checkoutActions = {
    /** Confirm the review: the sheet opens for exactly what was shown. */
    confirm: () => {
      if (checkout.phase === "review") void pay(checkout.attempt);
    },
    /** Back out of the review: the server releases what was held. */
    dismiss: () => {
      if (checkout.phase === "review") {
        const { result } = checkout.attempt;
        void payments.abandon({
          orderId: result.requiredMembership?.orderId ?? result.orderId,
        });
        attemptKey.current = Crypto.randomUUID();
      }
      setCheckout({ phase: "idle" });
    },
    submitAddress: (billingAddress: BillingAddress) => {
      if (checkout.phase !== "address") return;
      void begin(checkout.item, checkout.kind, {
        billingAddress,
        returnTo: checkout.returnTo,
        priceId: checkout.priceId,
      });
    },
    /** One tap on a pack: the sheet opens for the price shown. */
    buyPack: (pack: CreditPack) => {
      const packItem = storefront?.catalog.find(
        (candidate) => candidate.id === pack.catalogItemId,
      );
      if (!packItem) return;
      void begin(packItem, "card", {
        priceId: pack.price.id,
        returnTo:
          checkout.phase === "add-credits" ? checkout.returnTo : undefined,
      });
    },
    openAddCredits: async () => {
      const packs = await loadCredits();
      if (packs) setCheckout({ phase: "add-credits", shortBy: 0, packs });
    },
    /** Where the confirmation leads. */
    next: (step: NextStep) => {
      setCheckout({ phase: "idle" });
      if (step.kind === "resume-purchase" || step.kind === "open-item") {
        const target = storefront?.catalog.find(
          (candidate) => candidate.id === step.itemId,
        );
        if (target && target.id === selectedItem?.id) {
          // Still on the purchase: it is ready to confirm with credits.
          if (step.kind === "resume-purchase") setPaymentKind("credit");
        } else if (target) {
          if (step.kind === "resume-purchase") setResumeKind("credit");
          setSelectedItem(target);
        }
        return "handled" as const;
      }
      if (step.kind === "club") {
        setSelectedItem(undefined);
        return "handled" as const;
      }
      return step.kind;
    },
  };

  const currentWaiver = waiverRequirements.find(
    (requirement) => !requirement.complete,
  );
  const requiredWaiverSections =
    currentWaiver?.keySections.filter(
      (section) => section.acknowledgementRequired,
    ) ?? [];
  const canSignWaiver =
    Boolean(currentWaiver) &&
    waiverScrolled &&
    waiverVerified &&
    (!currentWaiver?.requiresSignature || waiverName.trim().length >= 3);

  async function signWaiver() {
    if (!client || !storefront || !currentWaiver || !canSignWaiver) return;
    setCheckoutBusy(true);
    try {
      const result = await client.player.executeWaiver.mutate({
        organizationId: storefront.organizationId,
        waiverDocumentId: currentWaiver.documentId,
        subjectPersonId: currentWaiver.subjectPersonId,
        typedLegalName: currentWaiver.requiresSignature
          ? waiverName
          : undefined,
        acknowledgedSectionIds: requiredWaiverSections.map(
          (section) => section.id,
        ),
        displayedInline: true,
        scrolledToEnd: true,
        confirmed: true,
        idempotencyKey: Crypto.randomUUID(),
      });
      const refreshed = await client.player.waiverRequirements.query({
        organizationId: storefront.organizationId,
        catalogItemId: selectedItem?.id,
      });
      setWaiverRequirements(refreshed);
      setRemainingWaiverSignerRoles(
        result.remainingSignerRoles.filter(isSignerRole),
      );
      if (refreshed.every((requirement) => requirement.complete)) {
        setWaiverVisible(false);
        Alert.alert(
          "Waiver recorded",
          "Your acknowledgement has been saved to the club record.",
        );
      } else {
        Alert.alert(
          "Another signer is needed",
          "Duna recorded this acknowledgement. A linked parent, guardian, or player still needs to complete the remaining required signature.",
        );
      }
    } catch (reason) {
      Alert.alert(
        "Waiver could not be signed",
        reason instanceof Error ? reason.message : "Try again in a moment.",
      );
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function shareWaiverCompletion(role: string) {
    if (!storefront || !currentWaiver) return;
    const url = new URL("/waivers/complete", dunaWebUrl);
    url.searchParams.set("organizationId", storefront.organizationId);
    url.searchParams.set("waiverDocumentId", currentWaiver.documentId);
    url.searchParams.set("subjectPersonId", currentWaiver.subjectPersonId);
    await Share.share({
      message: `Please complete the ${currentWaiver.title} for the ${signerRoleLabel(role)}. ${url.toString()}`,
      url: url.toString(),
    });
  }

  const facts = selectedItem
    ? checkoutFacts({
        item: selectedItem,
        variantId: selectedVariantId,
        priceId: selectedPriceId,
        paymentKind,
        eligibility,
      })
    : undefined;
  /**
   * The button is off only while nothing can be decided (still loading, or
   * no price). A missing requirement never turns it off: the button says
   * what is missing and leads there.
   */
  const purchaseBlocked = Boolean(
    !facts || checkoutBusy || facts.checkingMembership || !facts.price,
  );

  return {
    storefront,
    coaches,
    events,
    membershipOffers,
    loading,
    error,
    errorReference,
    retry: () => setAttempt((value) => value + 1),
    product: {
      item: selectedItem,
      open: setSelectedItem,
      close: () => setSelectedItem(undefined),
      facts,
      eligibility,
      paymentKind,
      setPaymentKind,
      paymentOption,
      setPaymentOption,
      setVariantId: setSelectedVariantId,
      setPriceId: setSelectedPriceId,
      occurrenceId: selectedOccurrenceId,
      setOccurrenceId: setSelectedOccurrenceId,
      promoCode,
      setPromoCode,
      addMembership,
      setAddMembership,
      membershipTermsAccepted,
      setMembershipTermsAccepted,
      recordingConsentAccepted,
      setRecordingConsentAccepted,
      busy: checkoutBusy,
      blocked: purchaseBlocked,
      buy: completePurchase,
      requirements,
      /** The requirement the last tap pointed at, to outline. */
      attention,
    },
    checkout: { state: checkout, ...checkoutActions },
    credits: { packs: creditPacks, load: loadCredits },
    /** Paid lessons at this club still waiting for a time. */
    lessons: { unscheduled: unscheduledLessons, load: loadLessons },
    waiver: {
      visible: waiverVisible,
      close: () => setWaiverVisible(false),
      current: currentWaiver,
      requiredSections: requiredWaiverSections,
      scrolled: waiverScrolled,
      markScrolled: () => setWaiverScrolled(true),
      verified: waiverVerified,
      verify: () => setWaiverVerified(true),
      name: waiverName,
      setName: setWaiverName,
      canSign: canSignWaiver,
      busy: checkoutBusy,
      sign: signWaiver,
      remainingSignerRoles: remainingWaiverSignerRoles,
      shareCompletion: shareWaiverCompletion,
    },
  };
}

export type ClubPage = ReturnType<typeof useClubPage>;
export type ClubProduct = ClubPage["product"];
export type ClubWaiver = ClubPage["waiver"];
