/**
 * The host's draft of a pickup match and everything that acts on it: the
 * step rules, the looking-to-play candidates for the chosen time, the hand
 * off to a Duna venue's court reservation, and publishing. The data loading,
 * the mutation and the rules are the ones the flow has always had; only the
 * screens around them changed (M-TOUR).
 */
import type { PersonSummary } from "@duna/core";
import { demoPlayer } from "@duna/core/demo";
import { report } from "@duna/observability";
import { useHaptics } from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { dunaWebUrl, type DunaApiClient } from "../../../mobile-api";
import { usePlayerRuntime } from "../../../runtime";
import type { ShareableBookingDetails } from "../../../booking-share";
import type { MobilePlaceSelection } from "../../../components/mobile-place-picker";
import type { CourtBookingRequest } from "../courts/court-types";
import { displayError } from "../../shared/display-error";
import {
  capacityForFormat,
  defaultPickupStart,
  guestError,
  guestsThatFit,
  LAST_STEP,
  localInputValue,
  pickupReceipt,
  ratingRange,
  stepError,
  type HostedMatchSeed,
  type PickupFormat,
  type PickupGender,
  type PickupGuest,
  type PickupMatchType,
  type PickupReceiptRow,
  type PickupVisibility,
} from "./pickup-model";

export type LookingToPlayCandidate = Awaited<
  ReturnType<DunaApiClient["player"]["matchAvailabilityCandidates"]["query"]>
>[number];

export interface PublishedPickup {
  readonly pickupSessionId: string;
  readonly title: string;
  readonly details: ShareableBookingDetails;
  readonly receipt: readonly PickupReceiptRow[];
}

export function usePickupHost({
  visible,
  onClose,
  onFinished,
  onCreated,
  initialCourtBooking,
  onReserveCourtVenue,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
  /** The made match's receipt is being left: the shell shows the match. */
  readonly onFinished?: (pickupSessionId: string) => void;
  readonly onCreated?: (title: string) => void;
  readonly initialCourtBooking?: HostedMatchSeed;
  readonly onReserveCourtVenue?: (request: CourtBookingRequest) => void;
}) {
  const { client, dashboard, mode, refresh, venues } = usePlayerRuntime();
  const haptics = useHaptics();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [venueName, setVenueName] = useState("");
  const [venueId, setVenueId] = useState<string>();
  const [placeSelection, setPlaceSelection] = useState<MobilePlaceSelection>();
  const [courtBookingId, setCourtBookingId] = useState<string>();
  const [startsAt, setStartsAt] = useState(() => defaultPickupStart());
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [capacity, setCapacity] = useState(4);
  const [format, setFormatValue] = useState<PickupFormat>("2s");
  const [matchType, setMatchTypeValue] =
    useState<PickupMatchType>("competitive");
  const [genderPreference, setGenderPreference] =
    useState<PickupGender>("open");
  const [ratingEnabled, setRatingEnabled] = useState(true);
  const [ratingMinimum, setRatingMinimum] = useState("1.00");
  const [ratingMaximum, setRatingMaximum] = useState("8.00");
  const [note, setNote] = useState("");
  const [recordMatches, setRecordMatches] = useState(true);
  const [visibility, setVisibility] = useState<PickupVisibility>("public");
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [selectedPlayers, setSelectedPlayers] = useState<
    readonly PersonSummary[]
  >([]);
  const [guestPlayers, setGuestPlayers] = useState<readonly PickupGuest[]>([]);
  const [showPlayerPicker, setShowPlayerPicker] = useState(false);
  const [showGuestEditor, setShowGuestEditor] = useState(false);
  const [guestGivenName, setGuestGivenName] = useState("");
  const [guestFamilyName, setGuestFamilyName] = useState("");
  const [published, setPublished] = useState<PublishedPickup>();
  const [hostSheetOpen, setHostSheetOpen] = useState(false);
  const [lookingCandidates, setLookingCandidates] = useState<
    readonly LookingToPlayCandidate[]
  >([]);
  const [lookingCandidatesLoading, setLookingCandidatesLoading] =
    useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** The reference of a publish that failed, for support. */
  const [errorReference, setErrorReference] = useState<string>();

  const linkedCourtLocked = Boolean(initialCourtBooking && courtBookingId);
  const courtReservations = (dashboard?.bookings ?? []).filter(
    (booking) =>
      booking.kind === "court-rental" && new Date(booking.endsAt) > new Date(),
  );
  const host = dashboard?.player ?? demoPlayer;
  const start = new Date(startsAt);

  const refuse = (message: string) => {
    haptics.refused();
    setErrorReference(undefined);
    setError(message);
  };
  const clearError = () => {
    setError(undefined);
    setErrorReference(undefined);
  };

  useEffect(() => {
    if (!visible || !initialCourtBooking) return;
    setStep(0);
    setVenueName(initialCourtBooking.venueName);
    setVenueId(initialCourtBooking.venueId);
    setCourtBookingId(initialCourtBooking.courtBookingId);
    setStartsAt(initialCourtBooking.localStartsAt.slice(0, 16));
    setDurationMinutes(initialCourtBooking.durationMinutes);
    setSelectedPlayers(initialCourtBooking.invitedPlayers ?? []);
    setCapacity((current) =>
      Math.max(current, (initialCourtBooking.invitedPlayers?.length ?? 0) + 1),
    );
    setError(undefined);
    setErrorReference(undefined);
  }, [initialCourtBooking, visible]);

  useEffect(() => {
    if (!visible || step !== 2 || !client || mode === "preview") {
      setLookingCandidates([]);
      return;
    }
    const windowStart = new Date(startsAt);
    if (!Number.isFinite(windowStart.getTime()) || windowStart <= new Date()) {
      setLookingCandidates([]);
      return;
    }
    let cancelled = false;
    setLookingCandidatesLoading(true);
    void client.player.matchAvailabilityCandidates
      .query({
        venueId,
        startsAt: windowStart.toISOString(),
        endsAt: new Date(
          windowStart.getTime() + durationMinutes * 60_000,
        ).toISOString(),
        matchType,
        genderPreference,
        format,
      })
      .then((candidates) => {
        if (!cancelled) setLookingCandidates(candidates);
      })
      .catch(() => {
        if (!cancelled) setLookingCandidates([]);
      })
      .finally(() => {
        if (!cancelled) setLookingCandidatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    client,
    durationMinutes,
    format,
    genderPreference,
    matchType,
    mode,
    startsAt,
    step,
    venueId,
    visible,
  ]);

  /** A day from the strip or the calendar: the time of day stays. */
  function chooseDay(day: Date) {
    const next = new Date(start);
    next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    setStartsAt(localInputValue(next));
    setCourtBookingId(undefined);
  }

  function chooseTime(hour: number) {
    const next = new Date(start);
    next.setHours(hour, 0, 0, 0);
    setStartsAt(localInputValue(next));
    setCourtBookingId(undefined);
  }

  function chooseStartTime(date: Date) {
    const next = new Date(start);
    next.setHours(date.getHours(), date.getMinutes(), 0, 0);
    setStartsAt(localInputValue(next));
    setCourtBookingId(undefined);
  }

  function chooseCourtReservation(booking: {
    readonly id: string;
    readonly venueName: string;
    readonly startsAt: string;
    readonly endsAt: string;
  }) {
    const bookingStart = new Date(booking.startsAt);
    const bookingEnd = new Date(booking.endsAt);
    setCourtBookingId(booking.id);
    setVenueName(booking.venueName);
    setStartsAt(localInputValue(bookingStart));
    setDurationMinutes(
      Math.round((bookingEnd.getTime() - bookingStart.getTime()) / 60_000),
    );
  }

  function close() {
    clearError();
    setShowPlayerPicker(false);
    setShowGuestEditor(false);
    setGuestGivenName("");
    setGuestFamilyName("");
    setPlaceSelection(undefined);
    setHostSheetOpen(false);
    if (published) {
      setPublished(undefined);
      setTitle("");
      setVenueName("");
      setNote("");
      setStep(0);
      setSelectedPlayers([]);
      setGuestPlayers([]);
      setCourtBookingId(undefined);
      setVenueId(undefined);
      if (onFinished) {
        onFinished(published.pickupSessionId);
        return;
      }
    }
    onClose();
  }

  /** A Duna venue hands off to its court reservation; any other place stays. */
  function choosePlace(value: MobilePlaceSelection | undefined) {
    setPlaceSelection(value);
    setVenueName(value?.name ?? "");
    setVenueId(value?.venueId);
    setCourtBookingId(undefined);
    if (value?.venueId && onReserveCourtVenue) {
      close();
      onReserveCourtVenue({
        venueId: value.venueId,
        date: startsAt.slice(0, 10),
        durationMinutes,
        intent: "host",
      });
    }
  }

  function setMatchType(option: PickupMatchType) {
    setMatchTypeValue(option);
    setRatingEnabled(option === "competitive");
  }

  function setFormat(option: PickupFormat) {
    setFormatValue(option);
    const nextCapacity = capacityForFormat(option);
    setCapacity(nextCapacity);
    setSelectedPlayers((current) => current.slice(0, nextCapacity - 1));
    setGuestPlayers((current) =>
      current.slice(0, guestsThatFit(nextCapacity, selectedPlayers.length)),
    );
  }

  function nextStep() {
    clearError();
    const problem = stepError({
      step,
      title,
      venueName,
      venueId,
      courtBookingId,
      start,
      capacity,
      selectedCount: selectedPlayers.length,
      guestCount: guestPlayers.length,
      now: Date.now(),
    });
    if (problem) {
      refuse(problem);
      return;
    }
    setStep((current) => Math.min(LAST_STEP, current + 1));
  }

  function previousStep() {
    if (busy) return;
    clearError();
    setStep((current) => Math.max(0, current - 1));
  }

  function openGuestEditor() {
    clearError();
    setShowPlayerPicker(false);
    setShowGuestEditor(true);
  }

  function closeGuestEditor() {
    clearError();
    setShowGuestEditor(false);
  }

  function addGuest() {
    const givenName = guestGivenName.trim();
    const familyName = guestFamilyName.trim();
    const problem = guestError({
      givenName,
      familyName,
      capacity,
      selectedCount: selectedPlayers.length,
      guestCount: guestPlayers.length,
    });
    if (problem) {
      refuse(problem);
      return;
    }
    setGuestPlayers((current) => [
      ...current,
      { id: Crypto.randomUUID(), givenName, familyName },
    ]);
    setGuestGivenName("");
    setGuestFamilyName("");
    clearError();
    setShowGuestEditor(false);
  }

  async function publish() {
    if (!client || mode === "preview") return;
    if (!Number.isFinite(start.getTime())) {
      refuse("Enter the start as YYYY-MM-DDTHH:MM.");
      return;
    }
    const range = ratingRange({
      enabled: ratingEnabled,
      matchType,
      minimum: ratingMinimum,
      maximum: ratingMaximum,
    });
    if (!range.ok) {
      refuse(range.error);
      return;
    }
    setBusy(true);
    clearError();
    try {
      const event = await client.player.createPickup.mutate({
        title: title.trim(),
        startsAt: start.toISOString(),
        endsAt: new Date(
          start.getTime() + durationMinutes * 60 * 1_000,
        ).toISOString(),
        venueName: venueName.trim(),
        venueId,
        courtBookingId,
        capacity,
        format,
        matchType,
        genderPreference,
        note: note.trim() || undefined,
        visibility,
        approvalRequired,
        costMinor: 0,
        currency: "USD",
        recordMatches,
        participantPersonIds: selectedPlayers.map((player) => player.id),
        provisionalParticipants: guestPlayers.map((guest) => ({
          givenName: guest.givenName,
          familyName: guest.familyName,
        })),
        ratingMinimum: range.minimum,
        ratingMaximum: range.maximum,
        idempotencyKey: Crypto.randomUUID(),
      });
      await refresh();
      onCreated?.(event.title);
      // The flow ends on a receipt the host can act from, never back on
      // step one (which read as if the match had not been created).
      setPublished({
        pickupSessionId: event.id,
        title: event.title,
        details: {
          title: event.title,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          timezone: event.timezone,
          organizationName: event.organizationName,
          locationName: event.venueName,
          ...(placeSelection?.address
            ? { address: placeSelection.address }
            : {}),
          playerNames: [
            host.displayName,
            ...selectedPlayers.map((player) => player.displayName),
            ...guestPlayers.map(
              (guest) => `${guest.givenName} ${guest.familyName}`,
            ),
          ],
          detailsUrl: `${dunaWebUrl}/events/${event.slug}`,
        },
        receipt: pickupReceipt({
          format,
          matchType,
          capacity,
          court: initialCourtBooking,
        }),
      });
    } catch (reason) {
      haptics.refused();
      setErrorReference(
        report(reason, { event: "player.pickup.create_failed" }),
      );
      setError(displayError(reason));
    } finally {
      setBusy(false);
    }
  }

  return {
    client,
    mode,
    refresh,
    venues,
    host,
    start,
    step,
    title,
    setTitle,
    venueName,
    venueId,
    placeSelection,
    courtBookingId,
    durationMinutes,
    setDurationMinutes,
    capacity,
    format,
    setFormat,
    matchType,
    setMatchType,
    genderPreference,
    setGenderPreference,
    ratingEnabled,
    setRatingEnabled,
    ratingMinimum,
    setRatingMinimum,
    ratingMaximum,
    setRatingMaximum,
    note,
    setNote,
    recordMatches,
    setRecordMatches,
    visibility,
    setVisibility,
    approvalRequired,
    setApprovalRequired,
    selectedPlayers,
    setSelectedPlayers,
    guestPlayers,
    setGuestPlayers,
    showPlayerPicker,
    setShowPlayerPicker,
    showGuestEditor,
    openGuestEditor,
    closeGuestEditor,
    guestGivenName,
    setGuestGivenName,
    guestFamilyName,
    setGuestFamilyName,
    addGuest,
    published,
    hostSheetOpen,
    setHostSheetOpen,
    lookingCandidates,
    lookingCandidatesLoading,
    busy,
    error,
    errorReference,
    linkedCourtLocked,
    courtReservations,
    chooseDay,
    chooseTime,
    chooseStartTime,
    chooseCourtReservation,
    choosePlace,
    close,
    nextStep,
    previousStep,
    publish,
  };
}

export type PickupHost = ReturnType<typeof usePickupHost>;
