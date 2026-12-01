/**
 * Everything a booking's sheet can do (M-TOUR): save a team, cancel or
 * decline, report attendance, finish a payment for a place or a court,
 * invite players, edit a hosted match, open the map, copy the address. The
 * calls, their order, their idempotency keys and their words are the ones
 * the sheet has always had; a person still confirms every payment in the
 * payment sheet and every cancellation in the sheet's own confirmation.
 */
import {
  googleMapsSearchUrl,
  nativeMapUrl,
  pickupInviteResult,
} from "@duna/core";
import { report } from "@duna/observability";
import { useHaptics } from "@duna/ui/native";
import * as Clipboard from "expo-clipboard";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { Linking, Platform } from "react-native";
import { dunaWebUrl, type DunaApiClient } from "../../../mobile-api";
import { useBillingAddressStep } from "../payments/BillingAddressStep";
import { usePaymentRunner } from "../payments/use-payments";
import {
  bookingLocation,
  pickupDraftCheck,
  pickupDraftFrom,
  placesConfirmedText,
  rosterDraftFrom,
  type ManagedBooking,
  type PickupDraft,
  type RosterDraftMember,
} from "./manage-model";

export type SearchResult = Awaited<
  ReturnType<DunaApiClient["player"]["teammateSearch"]["query"]>
>[number];

type CheckoutPlayer = {
  readonly person: {
    readonly id: string;
    readonly displayName: string;
  };
};

export interface ManageMessage {
  readonly text: string;
  /** `failed`: the action did not go through. */
  readonly kind: "done" | "failed";
  readonly reference?: string;
}

export function useManageBooking({
  booking,
  client,
  onUpdated,
}: {
  readonly booking?: ManagedBooking;
  readonly client?: DunaApiClient;
  readonly onUpdated: () => Promise<void>;
}) {
  const haptics = useHaptics();
  const payments = usePaymentRunner();
  const billing = useBillingAddressStep();
  const [editing, setEditing] = useState(false);
  const [editingPickupDetails, setEditingPickupDetails] = useState(false);
  const [pickupDraft, setPickupDraft] = useState<PickupDraft>(() =>
    pickupDraftFrom(undefined),
  );
  const [roster, setRoster] = useState<readonly RosterDraftMember[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly SearchResult[]>([]);
  const [pickupPlayers, setPickupPlayers] = useState<readonly SearchResult[]>(
    [],
  );
  const [inviteTarget, setInviteTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [message, setMessage] = useState<ManageMessage>();
  const [cancelled, setCancelled] = useState(false);
  const [showAttribution, setShowAttribution] = useState(false);
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [mapImageFailed, setMapImageFailed] = useState(false);

  useEffect(() => {
    setRoster(rosterDraftFrom(booking));
    setEditing(false);
    setEditingPickupDetails(false);
    setPickupDraft(pickupDraftFrom(booking));
    setConfirmCancel(false);
    setCancelled(false);
    setMessage(undefined);
    setPickupPlayers([]);
    setShowAttribution(Boolean(booking?.addedBy));
    setCopiedAddress(false);
    setMapImageFailed(false);
  }, [booking]);

  const done = (text: string) => setMessage({ text, kind: "done" });
  /** A refusal: the reason in the server's words, or ours, and a reference. */
  const failed = (reason: unknown, fallback: string, event: string) => {
    haptics.refused();
    setMessage({
      text: reason instanceof Error ? reason.message : fallback,
      kind: "failed",
      reference: report(reason, { event }),
    });
  };

  async function search(value: string) {
    setQuery(value);
    if (!client) return;
    const next = await client.player.teammateSearch
      .query({
        query: value.trim() || undefined,
        divisionId: booking?.team?.divisionId,
        limit: 12,
      })
      .catch(() => []);
    setResults(next);
  }

  async function save() {
    const team = booking?.team;
    if (!client || !team) return;
    setBusy(true);
    setMessage(undefined);
    try {
      await client.player.updateTeamEntryRoster.mutate({
        claimToken: team.claimToken,
        roster: roster.map((member) => ({
          ...(member.personId ? { personId: member.personId } : {}),
          ...(member.inviteTarget ? { inviteTarget: member.inviteTarget } : {}),
          ...(member.displayName ? { displayName: member.displayName } : {}),
        })),
        applicationOrigin: dunaWebUrl,
        idempotencyKey: Crypto.randomUUID(),
      });
      await onUpdated();
      setEditing(false);
      done("Team updated. Paid players and claimed spots were preserved.");
    } catch (reason) {
      failed(
        reason,
        "Duna could not save the team.",
        "player.booking.manage.team_save_failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancel(intent: "cancel" | "decline" = "cancel") {
    const bookingId = booking?.id;
    if (!client || !bookingId) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await client.player.cancelBooking.mutate({
        bookingId,
        idempotencyKey: Crypto.randomUUID(),
      });
      setCancelled(true);
      setConfirmCancel(false);
      done(
        intent === "decline"
          ? "Invitation declined. The host can now offer the place to someone else."
          : result.message,
      );
      await onUpdated().catch(() => undefined);
    } catch (reason) {
      failed(
        reason,
        "Duna could not cancel this booking.",
        "player.booking.manage.cancel_failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function reportPickupAttendance(
    participantId: string,
    status: "attended" | "no-show",
  ) {
    const pickupSessionId = booking?.sessionId;
    if (!client || !pickupSessionId) return;
    setBusy(true);
    setMessage(undefined);
    try {
      await client.player.reportPickupAttendance.mutate({
        pickupSessionId,
        participantId,
        status,
        idempotencyKey: Crypto.randomUUID(),
      });
      await onUpdated();
      done(
        status === "attended"
          ? "Attendance recorded."
          : "No-show recorded. The host can correct this here if needed.",
      );
    } catch (reason) {
      failed(
        reason,
        "Duna could not update attendance.",
        "player.booking.manage.attendance_failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function finishPickupCheckout(
    selectedPlayers: readonly CheckoutPlayer[] = [],
  ) {
    const pickupSessionId = booking?.sessionId;
    if (!client || !pickupSessionId) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await billing.run((billingAddress) =>
        client.player.startEventCheckout.mutate({
          billingAddress,
          sessionId: pickupSessionId,
          teamPaymentMode: selectedPlayers.length ? "team" : "self",
          teamRoster: selectedPlayers.length
            ? selectedPlayers.map(({ person }) => ({
                personId: person.id,
                displayName: person.displayName,
              }))
            : undefined,
          acceptedPolicyIds: [],
          readPolicyIds: [],
          isDunaPlus: false,
          paymentSurface: Platform.OS === "web" ? "hosted" : "native",
          successUrl: `${dunaWebUrl}/app/play?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${dunaWebUrl}/app/play?checkout=cancelled`,
          idempotencyKey: Crypto.randomUUID(),
        }),
      );
      if (result.paymentSheet) {
        const paymentIntentId = result.paymentSheet.paymentIntentId;
        const paid = await payments.pay({
          title: "Pickup places",
          sheet: result.paymentSheet,
          quote: result.charge,
          orderId: result.orderId,
          confirmTax: true,
        });
        if (paid.kind === "not-charged") {
          if (paid.reason === "declined") {
            throw new Error(
              "The payment did not go through. Nothing was charged.",
            );
          }
          return;
        }
        const status = await client.player.checkoutStatus.query({
          paymentIntentId,
        });
        done(
          status.complete
            ? placesConfirmedText(selectedPlayers.length, false)
            : "Your payment is being confirmed. You do not need to pay again: these places will appear by themselves.",
        );
      } else if (result.checkoutUrl) {
        if (Platform.OS !== "web") {
          throw new Error(
            "Duna could not prepare the in-app payment. No additional player was charged.",
          );
        }
        await WebBrowser.openBrowserAsync(result.checkoutUrl);
        done(
          "Checkout opened securely. Duna confirms every paid place after payment succeeds.",
        );
      } else if (result.mode === "waitlist") {
        done(
          "The match filled while you were choosing. You are now on the waitlist.",
        );
      } else {
        done(placesConfirmedText(selectedPlayers.length, true));
      }
      setPickupPlayers([]);
      setEditing(false);
      await onUpdated();
    } catch (reason) {
      failed(
        reason,
        "Duna could not confirm these places.",
        "player.booking.manage.pickup_checkout_failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function finishCourtCheckout() {
    if (!client || booking?.source !== "court") return;
    if (Platform.OS === "web") {
      done("Open this reservation in the Duna app to finish payment securely.");
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await client.player.resumeCourtBookingCheckout.mutate({
        bookingId: booking.id,
        idempotencyKey: Crypto.randomUUID(),
      });
      if (!result.paymentSheet) {
        throw new Error(
          "Duna could not prepare the secure court payment sheet.",
        );
      }
      const sheet = result.paymentSheet;
      const paid = await payments.pay({
        title: "Court reservation",
        sheet,
        quote: result.charge,
        confirmTax: true,
      });
      if (paid.kind === "not-charged") {
        if (paid.reason === "declined") {
          throw new Error(
            "The payment did not go through. Nothing was charged.",
          );
        }
        return;
      }
      const status = await client.player.courtCheckoutStatus.query({
        paymentIntentId: sheet.paymentIntentId,
      });
      done(
        status.complete
          ? "Court reservation confirmed."
          : "Your payment is being confirmed. You do not need to pay again: the reservation will confirm by itself.",
      );
      await onUpdated();
    } catch (reason) {
      failed(
        reason,
        "Duna could not finish the court payment.",
        "player.booking.manage.court_checkout_failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function invitePickupSelection() {
    const pickupSessionId = booking?.sessionId;
    if (!client || !pickupSessionId || pickupPlayers.length === 0) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await client.player.invitePickupPlayers.mutate({
        pickupSessionId,
        personIds: pickupPlayers.map(({ person }) => person.id),
        idempotencyKey: Crypto.randomUUID(),
      });
      done(
        pickupInviteResult({
          invitedCount: response.invitedPersonIds.length,
          alreadyActiveCount: response.alreadyActivePersonIds.length,
          paidMatch: (booking?.pickup?.pricePerPerson.amountMinor ?? 0) > 0,
        }),
      );
      setPickupPlayers([]);
      setEditing(false);
      await onUpdated();
    } catch (reason) {
      haptics.refused();
      setMessage({
        text: "Invitations were not sent. Try again.",
        kind: "failed",
        reference: report(reason, {
          event: "player.booking.manage.invite_failed",
        }),
      });
    } finally {
      setBusy(false);
    }
  }

  async function savePickupDetails() {
    const pickupSessionId = booking?.sessionId;
    if (!client || !pickupSessionId || !booking?.pickup) return;
    const check = pickupDraftCheck(pickupDraft, booking.pickup.confirmedCount);
    if (!check.ok) {
      haptics.refused();
      setMessage({ text: check.error, kind: "failed" });
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      await client.player.updatePickup.mutate({
        pickupSessionId,
        title: pickupDraft.title.trim(),
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        venueName: pickupDraft.venueName.trim(),
        capacity: check.capacity,
        note: pickupDraft.note.trim() || undefined,
        approvalRequired: pickupDraft.approvalRequired,
        waitlistEnabled: pickupDraft.waitlistEnabled,
        visibility: pickupDraft.visibility,
        idempotencyKey: Crypto.randomUUID(),
      });
      setEditingPickupDetails(false);
      done("Match details updated for everyone.");
      await onUpdated();
    } catch (reason) {
      failed(
        reason,
        "Duna could not update this match.",
        "player.booking.manage.pickup_save_failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function openMap() {
    if (!booking) return;
    const location = bookingLocation(booking);
    if (!location.address) return;
    const platform =
      Platform.OS === "ios"
        ? "ios"
        : Platform.OS === "android"
          ? "android"
          : "web";
    const fallback = googleMapsSearchUrl({
      address: location.address,
      googlePlaceId: location.googlePlaceId,
    });
    const destination = nativeMapUrl({
      address: location.address,
      label: location.label,
      latitude: location.latitude,
      longitude: location.longitude,
      platform,
    });
    try {
      if (platform === "web") await WebBrowser.openBrowserAsync(fallback);
      else await Linking.openURL(destination);
    } catch {
      await WebBrowser.openBrowserAsync(fallback);
    }
  }

  async function copyAddress() {
    const address = booking ? bookingLocation(booking).address : undefined;
    if (!address) return;
    await Clipboard.setStringAsync(address);
    setCopiedAddress(true);
  }

  /** Takes a member out of the draft (the save sends the draft). */
  function removeMember(member: {
    readonly personId?: string;
    readonly inviteTarget?: string;
  }) {
    setRoster((current) =>
      current.filter(
        (candidate) =>
          candidate.personId !== member.personId ||
          candidate.inviteTarget !== member.inviteTarget,
      ),
    );
  }

  function addMember(person: {
    readonly id: string;
    readonly displayName: string;
  }) {
    setRoster((current) => [
      ...current,
      {
        personId: person.id,
        displayName: person.displayName,
        paid: false,
        editable: true,
      },
    ]);
  }

  /** Adds an email or mobile number to the draft as an invitation. */
  function addInviteTarget() {
    const value = inviteTarget.trim();
    if (!value) return;
    setRoster((current) => [
      ...current,
      { inviteTarget: value, displayName: value, paid: false, editable: true },
    ]);
    setInviteTarget("");
  }

  function togglePickupPlayer(result: SearchResult) {
    setPickupPlayers((current) =>
      current.some(({ person }) => person.id === result.person.id)
        ? current.filter(({ person }) => person.id !== result.person.id)
        : [...current, result],
    );
  }

  return {
    /** Rendered by the modal: asks for a billing location when tax needs it. */
    billingElement: billing.element,
    busy,
    cancelled,
    message,
    editing,
    setEditing,
    editingPickupDetails,
    setEditingPickupDetails,
    pickupDraft,
    setPickupDraft,
    roster,
    removeMember,
    addMember,
    query,
    results,
    search,
    pickupPlayers,
    togglePickupPlayer,
    inviteTarget,
    setInviteTarget,
    addInviteTarget,
    confirmCancel,
    setConfirmCancel,
    showAttribution,
    setShowAttribution,
    copiedAddress,
    mapImageFailed,
    setMapImageFailed,
    save,
    cancel,
    reportPickupAttendance,
    finishPickupCheckout,
    finishCourtCheckout,
    invitePickupSelection,
    savePickupDetails,
    openMap,
    copyAddress,
  };
}

export type ManageBooking = ReturnType<typeof useManageBooking>;
