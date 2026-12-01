/**
 * What a club's page loads and does (M-TOUR): the storefront and coaches,
 * the chosen product and its checkout choices, the purchase itself, and the
 * waiver that may follow it. The loading, the checkout calls, the order of
 * steps and every confirmation are the old page's, moved here unchanged; a
 * person still confirms each payment in the payment sheet and each waiver
 * with their own name.
 */
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useState } from "react";
import { Alert, Platform, Share } from "react-native";
import { dunaWebUrl, type DunaApiClient } from "../../../../mobile-api";
import { presentNativePayment } from "../../../../native-payments";
import { usePlayerRuntime } from "../../../../runtime";
import {
  checkoutFacts,
  hasFixedSessions,
  isMembership,
  isSignerRole,
  money,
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

type CheckoutStatus = Awaited<
  ReturnType<DunaApiClient["player"]["catalogCheckoutStatus"]["query"]>
>;

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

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
    setSelectedVariantId(item?.variants[0]?.id);
    setSelectedPriceId(undefined);
    setPromoCode("");
    setMembershipTermsAccepted(false);
    setPaymentKind(
      item?.allowCard ? "card" : item?.allowCredits ? "credit" : "cash",
    );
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

  async function pollOrder(
    orderId: string,
  ): Promise<CheckoutStatus | undefined> {
    if (!client) return undefined;
    for (let attemptNumber = 0; attemptNumber < 16; attemptNumber += 1) {
      const status = await client.player.catalogCheckoutStatus.query({
        orderId,
      });
      if (status.complete) return status;
      if (["failed", "cancelled", "refunded"].includes(status.orderStatus)) {
        throw new Error(
          "The purchase did not complete. No new charge was made.",
        );
      }
      await wait(attemptNumber < 4 ? 650 : 1_100);
    }
    throw new Error(
      "Payment is still processing. Your purchase will appear automatically.",
    );
  }

  async function pollMembership(catalogItemId: string) {
    if (!client) return false;
    for (let attemptNumber = 0; attemptNumber < 18; attemptNumber += 1) {
      const result = await client.player.catalogOfferEligibility.query({
        catalogItemId,
      });
      if (result.isMember) {
        setEligibility(result);
        return true;
      }
      await wait(attemptNumber < 5 ? 650 : 1_100);
    }
    return false;
  }

  async function purchase(item: CatalogItem, requestedKind: PaymentKind) {
    if (!client || !storefront) {
      throw new Error("Sign in to purchase from this club.");
    }
    const variant =
      item.variants.find((candidate) => candidate.id === selectedVariantId) ??
      item.variants[0];
    if (!variant)
      throw new Error("This product does not have an available option.");
    const itemEligibility =
      item.id === selectedItem?.id
        ? eligibility
        : await client.player.catalogOfferEligibility.query({
            catalogItemId: item.id,
          });
    const purchasingSelectedItem = item.id === selectedItem?.id;
    const price =
      purchasingSelectedItem && requestedKind === "card" && selectedPriceId
        ? variant.prices.find(
            (candidate) =>
              candidate.id === selectedPriceId &&
              candidate.paymentKind === "card",
          )
        : preferredPrice(
            variant,
            requestedKind,
            itemEligibility?.isMember ?? false,
          );
    if (!price) throw new Error("That payment option is not available.");
    const fixedSession = hasFixedSessions(item);
    if (fixedSession && (!purchasingSelectedItem || !selectedOccurrenceId)) {
      throw new Error("Choose an upcoming coach-supported session.");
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
      idempotencyKey: Crypto.randomUUID(),
      membershipPolicyAccepted: isMembership(item)
        ? membershipTermsAccepted
        : undefined,
    });
    let completedSchedule: CheckoutStatus["paymentSchedule"] | undefined;
    if (result.paymentSheet) {
      const outcome = await presentNativePayment({
        paymentSheet: result.paymentSheet,
      });
      if (outcome === "cancelled") return false;
      const status = await pollOrder(result.orderId);
      completedSchedule = status?.paymentSchedule;
    } else if (result.checkoutUrl) {
      await WebBrowser.openBrowserAsync(result.checkoutUrl);
      if (Platform.OS === "web") return false;
      const status = await pollOrder(result.orderId);
      completedSchedule = status?.paymentSchedule;
    }
    if (result.mode === "cash-reservation") {
      Alert.alert(
        "Reserved",
        `The club will collect ${priceLabel(price)} in person.`,
      );
    }
    await refresh();
    return completedSchedule ?? true;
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

  async function completePurchase() {
    const item = selectedItem;
    if (!item) return;
    setCheckoutBusy(true);
    try {
      let purchasedMembership: CatalogItem | undefined;
      const requiresMembership =
        (item.membershipRequired || item.visibility === "members") &&
        eligibility?.isMember === false;
      if (requiresMembership) {
        const membership = membershipOffers[0];
        if (!addMembership || !membership) {
          throw new Error(
            membership
              ? "Keep Add membership selected to buy this product."
              : "This club needs to publish a membership before this product can be purchased.",
          );
        }
        const membershipCompleted = await purchase(membership, "card");
        if (!membershipCompleted) return;
        purchasedMembership = membership;
        const active = await pollMembership(item.id);
        if (!active) {
          Alert.alert(
            "Membership is activating",
            "It is paid and will appear here automatically. Reopen this product in a moment to continue.",
          );
          return;
        }
      }
      const completed = await purchase(item, paymentKind);
      if (completed) {
        await promptForPostPurchaseWaiver(
          purchasedMembership ? [purchasedMembership, item] : [item],
        );
        Alert.alert(
          item.subtype === "credit-pack" ? "Credits added" : "You’re all set",
          item.subtype === "credit-pack"
            ? "Your club credit balance is ready to use."
            : typeof completed === "object"
              ? `${item.title} is confirmed. ${money(completed.paidMinor, completed.currency)} of ${money(completed.totalMinor, completed.currency)} is paid. Your full automatic schedule is in Wallet.`
              : `${item.title} is now connected to your Duna account.`,
        );
      }
    } catch (reason) {
      Alert.alert(
        "Purchase could not finish",
        reason instanceof Error ? reason.message : "Please try again.",
      );
    } finally {
      setCheckoutBusy(false);
    }
  }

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
  /** The old page's rule for when the purchase button is off. */
  const purchaseBlocked = Boolean(
    !facts ||
    checkoutBusy ||
    facts.checkingMembership ||
    !facts.price ||
    ((facts.isMembershipOffer || facts.requiresMembership) &&
      !membershipTermsAccepted) ||
    (facts.fixedSession && !selectedOccurrenceId) ||
    (facts.requiresRecordingConsent && !recordingConsentAccepted) ||
    (facts.requiresMembership && !addMembership),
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
    },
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
