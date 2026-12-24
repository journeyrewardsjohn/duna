"use client";

/**
 * Event checkout in the Player app (`/app/checkout/[slug]`): what you are
 * buying, who is playing, the team, the agreements, how you pay, then the
 * summary and the one action that commits it. Every step, amount, fee line
 * and agreement is what it was; `priceConsumerOrder` computes the lines, the
 * server starts the payment and decides the result. A person presses the
 * button for every payment.
 */
import { isWholeContact } from "@duna/core/phone";
import { FinishFlow } from "@/components/player/flow/finish-flow-links";
import type { TeammateSearchResult, WaiverRequirement } from "@duna/api";
import type {
  EventDivisionSummary,
  EventSummary,
  PersonSummary,
} from "@duna/core";
import { formatMoney } from "@duna/core";
import { priceConsumerOrder } from "@duna/pricing";
import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  Button,
  Checkbox,
  Chip,
  ContactInput,
  Field,
  IconButton,
  Input,
  Notice,
  Progress,
  Rise,
  useOnline,
} from "@duna/ui/tideline";
import {
  payButton,
  type CheckoutRequirement,
} from "@duna/tideline-core/pay-button";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  checkoutStatusAction,
  searchTeammatesAction,
  startEventCheckoutAction,
} from "@/app/(next)/(app)/app/checkout/[slug]/actions";
import { RequestToJoin } from "@/components/player/shared/join-requests";
import { OfflineNotice } from "@/components/player/states";
import {
  emptyPlace,
  placesComplete,
  placesToAttendees,
  setPlaceCount,
  type CheckoutPlace,
  type PlacePerson,
} from "@/lib/checkout-places";
import { PlaceNames, PlacesStepper } from "./places-picker";
import { WaiverSignaturePanel } from "@/components/waiver/waiver-signature-panel";
import { DemoPaymentNote } from "./demo-payment-note";

type PurchaseKind = "entry" | "ticket";
type CompletionState =
  "confirmed" | "pending-approval" | "waitlisted" | "already-registered";

interface TeamSlot {
  readonly index: number;
  readonly mode: "duna" | "invite";
  readonly personId?: string;
  /**
   * Keep the selected person with the slot. Search results are intentionally
   * refreshed as the query changes, so the roster must not depend on the
   * current result set to render an already-selected teammate.
   */
  readonly person?: PersonSummary;
  readonly inviteTarget: string;
}

function teamSize(division?: EventDivisionSummary) {
  if (division?.teamSize) return division.teamSize;
  return {
    solo: 1,
    doubles: 2,
    "three-person": 3,
    "four-person": 4,
    "six-person": 6,
  }[division?.teamFormat ?? "solo"];
}

function divisionMeta(division: EventDivisionSummary) {
  return [
    division.teamFormat?.replaceAll("-", " ") ??
      division.discipline.replaceAll("-", " "),
    division.gender,
    division.surface,
  ]
    .filter(Boolean)
    .join(" · ");
}

function participantEligibility(
  participant: {
    readonly person: PersonSummary;
    readonly available: boolean;
    readonly unavailableReason?: string;
    readonly birthDate?: string;
    readonly genderCategory?: string;
  },
  division?: EventDivisionSummary,
  eligibilityDate?: string,
) {
  if (!participant.available) {
    return {
      eligible: false,
      reason: participant.unavailableReason ?? "Guardian verification required",
    };
  }
  if (
    division?.ratingMinimum !== undefined &&
    participant.person.rating.display < division.ratingMinimum
  ) {
    return {
      eligible: false,
      reason: `Rating must be ${division.ratingMinimum.toFixed(2)}+`,
    };
  }
  if (
    division?.ratingMaximum !== undefined &&
    participant.person.rating.display > division.ratingMaximum
  ) {
    return {
      eligible: false,
      reason: `Rating must be ${division.ratingMaximum.toFixed(2)} or below`,
    };
  }
  const age = participant.birthDate
    ? Math.floor(
        (new Date(eligibilityDate ?? Date.now()).getTime() -
          new Date(`${participant.birthDate}T00:00:00Z`).getTime()) /
          (365.2425 * 24 * 60 * 60_000),
      )
    : undefined;
  if (
    division?.ageMinimum !== undefined &&
    (age === undefined || age < division.ageMinimum)
  ) {
    return {
      eligible: false,
      reason:
        age === undefined
          ? "Age verification is required"
          : `Must be ${division.ageMinimum}+`,
    };
  }
  if (
    division?.ageMaximum !== undefined &&
    (age === undefined || age > division.ageMaximum)
  ) {
    return {
      eligible: false,
      reason:
        age === undefined
          ? "Age verification is required"
          : `Must be ${division.ageMaximum} or younger`,
    };
  }
  const requiredGender = division?.gender?.toLowerCase() ?? "";
  const participantGender = participant.genderCategory?.toLowerCase() ?? "";
  const womenOnly = /women|woman|female|girls?/.test(requiredGender);
  const menOnly =
    !womenOnly && /(^|\W)(men|man|male|boys?)(\W|$)/.test(requiredGender);
  if (womenOnly || menOnly) {
    const matches = womenOnly
      ? /women|woman|female|girls?/.test(participantGender)
      : /(^|\W)(men|man|male|boys?)(\W|$)/.test(participantGender);
    if (!matches) {
      return {
        eligible: false,
        reason: participantGender
          ? `Not eligible for this ${division?.gender} division`
          : "Gender eligibility is not verified",
      };
    }
  }
  return { eligible: true, reason: "Eligible for this division" };
}

function participantAgeLabel(
  birthDate: string | undefined,
  ageBand: "unknown" | "under-13" | "teen" | "adult" | undefined,
  eligibilityDate: string,
) {
  if (birthDate) {
    const age = Math.floor(
      (new Date(eligibilityDate).getTime() -
        new Date(`${birthDate}T00:00:00Z`).getTime()) /
        (365.2425 * 24 * 60 * 60_000),
    );
    return `Age ${Math.max(0, age)}`;
  }
  return ageBand && ageBand !== "unknown"
    ? ageBand.replace("under-13", "Under 13")
    : "Age not set";
}

export function CheckoutPanel({
  event,
  initialDivisionId,
  initialTicketTypeId,
  initialTicketQuantity,
  initialTeamClaimToken,
  initialTeammate,
  initialParticipantId,
  initialCheckoutSessionId,
  initialNotice,
  isDunaPlus,
  participants,
  people,
  player,
  searchablePlayers,
  walletAvailableMinor,
  postPurchaseWaiverRequirements = [],
}: {
  readonly event: EventSummary;
  readonly initialDivisionId?: string;
  readonly initialTicketTypeId?: string;
  readonly initialTicketQuantity?: number;
  readonly initialTeamClaimToken?: string;
  /** A partner board free agent to put in the first teammate place. */
  readonly initialTeammate?: PersonSummary;
  /** The participant to start with (a guardian's junior, from the partner board). */
  readonly initialParticipantId?: string;
  readonly initialCheckoutSessionId?: string;
  readonly initialNotice?: string;
  readonly isDunaPlus: boolean;
  readonly participants: readonly {
    readonly person: PersonSummary;
    readonly label: string;
    readonly available: boolean;
    readonly unavailableReason?: string;
    readonly birthDate?: string;
    readonly ageBand?: "unknown" | "under-13" | "teen" | "adult";
    readonly genderCategory?: string;
  }[];
  /** The buyer and the children they may name on a ticket. */
  readonly people: readonly PlacePerson[];
  readonly player: PersonSummary;
  readonly searchablePlayers: readonly PersonSummary[];
  readonly walletAvailableMinor: number;
  readonly postPurchaseWaiverRequirements?: readonly WaiverRequirement[];
}) {
  const initialTicket = event.tickets?.find(
    (ticketItem) => ticketItem.id === initialTicketTypeId,
  );
  const [purchaseKind, setPurchaseKind] = useState<PurchaseKind>(
    initialTicket ? "ticket" : "entry",
  );
  const [selectedDivisionId, setSelectedDivisionId] = useState(
    event.divisions?.find((division) => division.id === initialDivisionId)
      ?.id ?? event.divisions?.[0]?.id,
  );
  const [selectedTicketId, setSelectedTicketId] = useState(
    initialTicket?.id ?? event.tickets?.[0]?.id,
  );
  // One row per ticket: who holds it, when the ticket asks for names.
  const [ticketPlaces, setTicketPlaces] = useState<readonly CheckoutPlace[]>(
    () =>
      setPlaceCount(
        [emptyPlace],
        Math.max(1, Math.min(10, initialTicketQuantity ?? 1)),
      ),
  );
  const ticketQuantity = ticketPlaces.length;
  const [showDivisionChoices, setShowDivisionChoices] =
    useState(!initialDivisionId);
  const firstAvailableParticipant =
    participants.find(
      (participant) =>
        participant.available && participant.person.id === initialParticipantId,
    ) ??
    participants.find((participant) => participant.available) ??
    participants[0];
  const [selectedParticipantId, setSelectedParticipantId] = useState(
    firstAvailableParticipant?.person.id ?? player.id,
  );
  const [teamPaymentMode, setTeamPaymentMode] = useState<"self" | "team">(
    "self",
  );
  const [teamSlots, setTeamSlots] = useState<readonly TeamSlot[]>(() => {
    const initialDivision =
      event.divisions?.find((division) => division.id === initialDivisionId) ??
      event.divisions?.[0];
    return Array.from(
      { length: Math.max(0, teamSize(initialDivision) - 1) },
      (_, index) => ({
        index,
        mode: "duna" as const,
        inviteTarget: "",
        ...(index === 0 && initialTeammate
          ? { personId: initialTeammate.id, person: initialTeammate }
          : {}),
      }),
    );
  });
  const [teamSearch, setTeamSearch] = useState("");
  const [remoteTeammates, setRemoteTeammates] =
    useState<readonly TeammateSearchResult[]>();
  const [searchingTeammates, setSearchingTeammates] = useState(false);
  const [inviteTarget, setInviteTarget] = useState("");
  const [acceptedPolicyIds, setAcceptedPolicyIds] = useState<readonly string[]>(
    [],
  );
  const [readPolicyIds, setReadPolicyIds] = useState<readonly string[]>([]);
  const [completion, setCompletion] = useState<CompletionState>();
  const [demoPaymentSimulated, setDemoPaymentSimulated] = useState(false);
  const [teamClaimToken, setTeamClaimToken] = useState(initialTeamClaimToken);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [error, setError] = useState<string>();
  // A join refused for Duna Rating that the server says can be requested.
  const [joinRefusal, setJoinRefusal] = useState<string>();
  const [processingReturn, setProcessingReturn] = useState(
    Boolean(initialCheckoutSessionId),
  );
  const [isPending, startTransition] = useTransition();
  const online = useOnline();
  const idempotencyKey = useRef(crypto.randomUUID());

  const selectedDivision = event.divisions?.find(
    (division) => division.id === selectedDivisionId,
  );
  const selectedTicket = event.tickets?.find(
    (ticketItem) => ticketItem.id === selectedTicketId,
  );
  const selectedParticipant =
    participants.find(
      (participant) => participant.person.id === selectedParticipantId,
    ) ?? firstAvailableParticipant;
  const selectedParticipantEligibility = selectedParticipant
    ? participantEligibility(
        selectedParticipant,
        selectedDivision,
        event.startsAt,
      )
    : { eligible: false, reason: "Choose a player" };
  const selectedTeamSize =
    purchaseKind === "entry" ? teamSize(selectedDivision) : 1;
  const teamEntry = purchaseKind === "entry" && selectedTeamSize > 1;
  const organizingTeam = teamEntry && !initialTeamClaimToken;
  const price =
    purchaseKind === "ticket"
      ? (selectedTicket?.price ?? event.price)
      : teamEntry && teamPaymentMode === "team"
        ? (selectedDivision?.teamPrice ??
          selectedDivision?.price ??
          event.price)
        : (selectedDivision?.playerPrice ??
          selectedDivision?.price ??
          event.price);
  const ticketNames = selectedTicket?.attendeeNames ?? "off";
  const maximumTickets = Math.max(
    1,
    Math.min(10, selectedTicket?.remaining ?? 10),
  );
  const changeTicketPlaces = (next: readonly CheckoutPlace[]) => {
    setTicketPlaces(next);
    idempotencyKey.current = crypto.randomUUID();
  };
  const purchaseQuantity = purchaseKind === "ticket" ? ticketQuantity : 1;
  const pricing = useMemo(
    () =>
      priceConsumerOrder({
        currency: price.currency,
        isDunaPlus,
        items: [
          {
            id:
              purchaseKind === "ticket"
                ? (selectedTicket?.id ?? event.id)
                : (selectedDivision?.id ?? event.id),
            kind:
              purchaseKind === "ticket"
                ? "ticket"
                : event.kind === "tournament" || event.kind === "league"
                  ? "registration"
                  : "booking",
            description:
              purchaseKind === "ticket"
                ? `${event.title} · ${selectedTicket?.name ?? "Event ticket"}`
                : selectedDivision
                  ? `${event.title} · ${selectedDivision.name}`
                  : event.title,
            quantity: purchaseQuantity,
            unitAmountMinor: price.amountMinor,
          },
        ],
      }),
    [
      event.id,
      event.kind,
      event.title,
      isDunaPlus,
      price,
      purchaseKind,
      purchaseQuantity,
      selectedDivision,
      selectedTicket,
    ],
  );

  const applicablePolicies =
    event.policies?.filter((policy) => policy.kind !== "waiver") ?? [];
  const requiredPolicies = applicablePolicies.filter(
    (policy) => policy.required,
  );
  const policiesAccepted = requiredPolicies.every((policy) =>
    acceptedPolicyIds.includes(policy.id),
  );
  const rosterComplete =
    !organizingTeam ||
    teamSlots.every(
      (slot) =>
        (slot.mode === "duna" && Boolean(slot.personId)) ||
        (slot.mode === "invite" && slot.inviteTarget.trim().length >= 3),
    );
  // Who or what is being bought must be valid; no tap on this page fixes
  // that, so the button is off and the page says why.
  const purchasable = Boolean(
    purchaseKind === "ticket"
      ? selectedTicket
      : selectedParticipantEligibility.eligible,
  );
  // What the buyer still has to do here. The button is never silently off
  // for these: it names the first one and a tap leads to it.
  const checkoutRequirements: readonly CheckoutRequirement[] = [
    ...(purchaseKind === "ticket" && ticketNames === "required"
      ? [
          {
            id: "names",
            name: "the ticket names",
            kind: "choice" as const,
            prompt: "Name each ticket to continue",
            satisfied: placesComplete(ticketPlaces, ticketNames),
          },
        ]
      : []),
    ...(organizingTeam
      ? [
          {
            id: "team",
            name: "your team",
            kind: "choice" as const,
            prompt: "Complete your team to continue",
            satisfied: rosterComplete,
          },
        ]
      : []),
    ...requiredPolicies.map((policy) => ({
      id: `policy-${policy.id}`,
      name: policy.title,
      kind: "agreement" as const,
      mustRead: policy.kind === "waiver" || Boolean(policy.requireFullScroll),
      read: readPolicyIds.includes(policy.id),
      satisfied: acceptedPolicyIds.includes(policy.id),
    })),
  ];
  const [pointed, setPointed] = useState<string>();
  const pay = payButton({
    requirements: checkoutRequirements,
    readyLabel:
      pricing.totalMinor > 0
        ? `Continue to payment · ${formatMoney(pricing.totalMinor, price.currency)}`
        : purchaseKind === "ticket"
          ? "Confirm free tickets"
          : "Confirm free registration",
  });

  useEffect(() => {
    const requiredSlots = Math.max(0, selectedTeamSize - 1);
    setTeamSlots((current) =>
      Array.from({ length: requiredSlots }, (_, index) => {
        const existing = current[index];
        return (
          existing ?? {
            index,
            mode: "duna" as const,
            inviteTarget: "",
          }
        );
      }),
    );
    setTeamPaymentMode("self");
    setTeamSearch("");
    setInviteTarget("");
    idempotencyKey.current = crypto.randomUUID();
  }, [selectedDivision?.id, selectedTeamSize]);

  useEffect(() => {
    setAcceptedPolicyIds([]);
    setReadPolicyIds([]);
    idempotencyKey.current = crypto.randomUUID();
  }, [purchaseKind]);

  useEffect(() => {
    if (!organizingTeam) return;
    let cancelled = false;
    const timeout = setTimeout(() => {
      setSearchingTeammates(true);
      void searchTeammatesAction({
        query: teamSearch.trim() || undefined,
        divisionId: selectedDivision?.id,
      }).then((result) => {
        if (cancelled) return;
        if (result.ok) setRemoteTeammates(result.results);
        setSearchingTeammates(false);
      });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [organizingTeam, selectedDivision?.id, teamSearch]);

  useEffect(() => {
    if (!initialCheckoutSessionId) return;
    let cancelled = false;
    let attempt = 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      attempt += 1;
      const response = await checkoutStatusAction(initialCheckoutSessionId);
      if (cancelled) return;
      if (response.ok && response.status.complete) {
        setCompletion(
          response.status.fulfillmentStatus === "pending-approval"
            ? "pending-approval"
            : "confirmed",
        );
        setProcessingReturn(false);
        return;
      }
      if (
        response.ok &&
        ["failed", "cancelled", "refunded"].includes(
          response.status.orderStatus,
        )
      ) {
        setError(
          "Payment did not complete. Your temporary hold is being released.",
        );
        setProcessingReturn(false);
        return;
      }
      if (attempt >= 15) {
        setError(
          "Payment is still processing. Your hold remains protected; refresh shortly.",
        );
        setProcessingReturn(false);
        return;
      }
      timeout = setTimeout(poll, 2_000);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, [initialCheckoutSessionId]);

  const changePurchaseKind = (kind: PurchaseKind) => {
    setPurchaseKind(kind);
    setError(undefined);
    idempotencyKey.current = crypto.randomUUID();
  };

  const updateTeamSlot = (index: number, patch: Partial<TeamSlot>) => {
    setTeamSlots((slots) =>
      slots.map((slot) =>
        slot.index === index ? { ...slot, ...patch } : slot,
      ),
    );
    idempotencyKey.current = crypto.randomUUID();
  };

  const usedTeamPersonIds = teamSlots
    .map((slot) => slot.personId)
    .filter((personId): personId is string => Boolean(personId));
  const normalizedTeamSearch = teamSearch.trim().toLowerCase();
  const remotePeople = remoteTeammates?.map((result) => result.person);
  const availableTeamPeopleById = new Map(
    [...searchablePlayers, ...(remotePeople ?? [])].map((person) => [
      person.id,
      person,
    ]),
  );
  const suggestedPlayers = (
    remotePeople && remotePeople.length > 0 ? remotePeople : searchablePlayers
  )
    .filter(
      (candidate) =>
        candidate.id !== selectedParticipantId &&
        !usedTeamPersonIds.includes(candidate.id) &&
        (normalizedTeamSearch.length === 0 ||
          `${candidate.displayName} ${candidate.handle} ${candidate.homeMarket}`
            .toLowerCase()
            .includes(normalizedTeamSearch)),
    )
    .sort((left, right) => {
      const selectedMarket = selectedParticipant?.person.homeMarket;
      const leftLocal = left.homeMarket === selectedMarket ? 0 : 1;
      const rightLocal = right.homeMarket === selectedMarket ? 0 : 1;
      return (
        leftLocal - rightLocal ||
        left.displayName.localeCompare(right.displayName)
      );
    })
    .slice(0, normalizedTeamSearch ? 8 : 6);
  const searchMetadata = new Map(
    remoteTeammates?.map((result) => [result.person.id, result] as const),
  );

  const addTeamPerson = (personId: string) => {
    const openSlot = teamSlots.find(
      (slot) => !slot.personId && slot.inviteTarget.trim().length === 0,
    );
    if (!openSlot) return;
    updateTeamSlot(openSlot.index, {
      mode: "duna",
      personId,
      person:
        availableTeamPeopleById.get(personId) ??
        searchablePlayers.find((candidate) => candidate.id === personId),
      inviteTarget: "",
    });
    setTeamSearch("");
  };

  const addTeamInvite = () => {
    const target = inviteTarget.trim();
    const openSlot = teamSlots.find(
      (slot) => !slot.personId && slot.inviteTarget.trim().length === 0,
    );
    if (!openSlot || target.length < 3) return;
    updateTeamSlot(openSlot.index, {
      mode: "invite",
      personId: undefined,
      person: undefined,
      inviteTarget: target,
    });
    setInviteTarget("");
  };

  const inviteHref = teamClaimToken
    ? `/app/team/claim/${teamClaimToken}`
    : undefined;

  const money = (amountMinor: number, currency: string) =>
    formatMoney(amountMinor, currency);
  const addedPlayers =
    1 + teamSlots.filter((slot) => slot.personId || slot.inviteTarget).length;

  if (completion) {
    const ticketPurchase = purchaseKind === "ticket";
    const waiting =
      completion === "waitlisted" || completion === "pending-approval";
    return (
      <Rise>
        <section aria-live="polite" className="ck-panel ck-done">
          <Chip kind="status" tone={waiting ? "warning" : "positive"}>
            {completion === "waitlisted"
              ? "Waitlisted"
              : completion === "pending-approval"
                ? "Host approval pending"
                : teamClaimToken
                  ? "Captain secured"
                  : "Confirmed"}
          </Chip>
          <h2 className="ck-h2">
            {completion === "waitlisted"
              ? "You’re on the list."
              : completion === "pending-approval"
                ? "Your request is with the host."
                : completion === "already-registered"
                  ? "You were already in."
                  : ticketPurchase
                    ? "Your tickets are ready."
                    : teamClaimToken
                      ? "Your team entry has started."
                      : "You’re in."}
          </h2>
          {demoPaymentSimulated ? <DemoPaymentNote /> : null}
          <p className="ck-copy">
            {completion === "waitlisted"
              ? `${event.title} is full. Your position is saved and Duna will surface a promotion when capacity opens.`
              : completion === "pending-approval"
                ? `Payment is complete and your ${selectedTicket?.name ?? "ticket"} is reserved. It becomes scannable as soon as the host approves it.`
                : ticketPurchase
                  ? `${event.title} is in your Duna plans. Your issued tickets remain connected to your account.`
                  : teamClaimToken
                    ? "Your payment and captain spot are secured. The team confirms when every invited player claims their place and completes required agreements."
                    : `${event.title} is on your connected Duna calendar.`}
          </p>
          {inviteHref && (
            <div className="ck-stack">
              <p className="ck-fact">
                <Icon name="connect" />
                <strong>Team invite link</strong>
              </p>
              <code className="ck-code">{inviteHref}</code>
              <div className="ck-actions">
                <Button
                  icon={<Icon name={copiedInvite ? "check" : "connect"} />}
                  onClick={() => {
                    void navigator.clipboard.writeText(
                      `${window.location.origin}${inviteHref}`,
                    );
                    setCopiedInvite(true);
                  }}
                  size="sm"
                  variant="secondary"
                >
                  {copiedInvite ? "Copied" : "Copy invite"}
                </Button>
                <span aria-live="polite" className="td-sr">
                  {copiedInvite ? "Invite link copied" : ""}
                </span>
              </div>
            </div>
          )}
          {postPurchaseWaiverRequirements.some(
            (requirement) => !requirement.complete,
          ) &&
            event.organizationId && (
              <WaiverSignaturePanel
                onSigned={() => window.location.reload()}
                organizationId={event.organizationId}
                requirements={postPurchaseWaiverRequirements}
              />
            )}
          <FinishFlow>
            <div className="ck-actions">
              {/* End where the purchase is used: an entry on the player's
                own page for this event, tickets and waits in their plans. */}
              <Button
                data-testid="event-confirmation-next"
                href={
                  !ticketPurchase && !waiting
                    ? `/app/events/${event.slug}`
                    : "/app/play"
                }
                iconEnd={<Icon name="chevron-right" />}
                variant="primary"
              >
                {ticketPurchase
                  ? "See your tickets"
                  : waiting
                    ? "View your plans"
                    : "See your entry"}
              </Button>
              <Button href={`/events/${event.slug}`} variant="secondary">
                Back to the event
              </Button>
            </div>
          </FinishFlow>
        </section>
      </Rise>
    );
  }

  if (processingReturn) {
    return (
      <section aria-live="polite" className="ck-panel ck-done">
        <Chip kind="status" tone="warning">
          Confirming payment
        </Chip>
        <h2 className="ck-h2">Checkout sent you back safely.</h2>
        <p className="ck-copy">
          Duna is verifying the signed payment event and converting your hold
          into a confirmed purchase.
        </p>
        <Progress aria-label="Confirming payment" value={null} />
      </section>
    );
  }

  const stepNumber = {
    agreements: organizingTeam ? 4 : purchaseKind === "entry" ? 3 : 2,
    pay: applicablePolicies.length
      ? organizingTeam
        ? 5
        : purchaseKind === "entry"
          ? 4
          : 3
      : organizingTeam
        ? 4
        : purchaseKind === "entry"
          ? 3
          : 2,
  };

  return (
    <div className="ck-layout">
      <div className="ck-main">
        <OfflineNotice />
        {initialNotice && <Notice tone="warning">{initialNotice}</Notice>}

        {event.divisions?.length && event.tickets?.length ? (
          <div
            aria-label="What are you buying?"
            className="ck-options ck-options--two"
            role="radiogroup"
          >
            <button
              aria-checked={purchaseKind === "entry"}
              className="ck-option"
              onClick={() => changePurchaseKind("entry")}
              role="radio"
              type="button"
            >
              <Icon name="users" />
              <span className="ck-option__text">
                <strong>Play</strong>
                <small>{event.divisions.length} divisions</small>
              </span>
            </button>
            <button
              aria-checked={purchaseKind === "ticket"}
              className="ck-option"
              onClick={() => changePurchaseKind("ticket")}
              role="radio"
              type="button"
            >
              <Icon name="pass" />
              <span className="ck-option__text">
                <strong>Attend</strong>
                <small>{event.tickets.length} ticket types</small>
              </span>
            </button>
          </div>
        ) : null}

        <section aria-labelledby="ck-step-what" className="ck-step">
          <div className="ck-step__head">
            <span aria-hidden="true" className="ck-step__n">
              1
            </span>
            <h2 id="ck-step-what">
              {purchaseKind === "ticket"
                ? "Choose a ticket"
                : selectedDivision && !showDivisionChoices
                  ? "Your division"
                  : "Choose a division"}
            </h2>
            {isDunaPlus && (
              <Chip kind="status" tone="positive">
                Premium fee waiver
              </Chip>
            )}
          </div>

          {purchaseKind === "ticket" ? (
            <>
              <div className="ck-options">
                {event.tickets
                  ?.filter((ticketItem) => ticketItem.availableOnline)
                  .map((ticketItem) => (
                    <label className="ck-option" key={ticketItem.id}>
                      <input
                        checked={ticketItem.id === selectedTicketId}
                        name="ticket"
                        onChange={() => {
                          setSelectedTicketId(ticketItem.id);
                          setTicketPlaces([emptyPlace]);
                          idempotencyKey.current = crypto.randomUUID();
                        }}
                        type="radio"
                      />
                      <span className="ck-option__text">
                        <strong>{ticketItem.name}</strong>
                        <small>
                          {ticketItem.description ??
                            `${ticketItem.remaining ?? "Unlimited"} available`}
                          {ticketItem.approvalRequired
                            ? " · Host approval required"
                            : ""}
                        </small>
                      </span>
                      <span className="ck-money">
                        {ticketItem.price.amountMinor === 0
                          ? "Free"
                          : money(
                              ticketItem.price.amountMinor,
                              ticketItem.price.currency,
                            )}
                      </span>
                    </label>
                  ))}
              </div>
              <PlacesStepper
                detail="Up to 10 per order"
                maximum={maximumTickets}
                noun="ticket"
                onChange={changeTicketPlaces}
                places={ticketPlaces}
                title="Quantity"
              />
              {ticketNames !== "off" ? (
                <div
                  className="ck-required"
                  data-pointed={
                    pointed === "names" && pay.target === "names"
                      ? ""
                      : undefined
                  }
                  id="ck-required-names"
                  tabIndex={-1}
                >
                  <PlaceNames
                    hint="One name for each ticket. Choose from your account or type it."
                    label="Who are the tickets for?"
                    maximum={maximumTickets}
                    onChange={changeTicketPlaces}
                    people={people}
                    places={ticketPlaces}
                    policy={ticketNames}
                    rowLabel="Ticket"
                  />
                  {pointed === "names" && pay.target === "names" ? (
                    <p className="ck-needed" role="alert">
                      {pay.label}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : event.divisions &&
            event.divisions.length > 0 &&
            selectedDivision &&
            !showDivisionChoices ? (
            <div className="ck-stack">
              <div className="ck-between">
                <span className="ck-option__text">
                  <strong>{selectedDivision.name}</strong>
                  <small>
                    {divisionMeta(selectedDivision)} ·{" "}
                    <span className="td-num">
                      {selectedDivision.spotsRemaining}
                    </span>{" "}
                    spots
                  </small>
                </span>
                {event.divisions.length > 1 && (
                  <Button
                    onClick={() => setShowDivisionChoices(true)}
                    size="sm"
                    variant="secondary"
                  >
                    Change
                  </Button>
                )}
              </div>
              <dl className="ck-lines">
                <div>
                  <dt>Team</dt>
                  <dd>
                    {money(
                      selectedDivision.teamPrice.amountMinor,
                      selectedDivision.teamPrice.currency,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Player</dt>
                  <dd>
                    {money(
                      selectedDivision.playerPrice.amountMinor,
                      selectedDivision.playerPrice.currency,
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          ) : event.divisions && event.divisions.length > 0 ? (
            <div className="ck-options">
              {event.divisions.map((division) => (
                <label className="ck-option" key={division.id}>
                  <input
                    checked={division.id === selectedDivisionId}
                    name="division"
                    onChange={() => {
                      setSelectedDivisionId(division.id);
                      setShowDivisionChoices(false);
                      idempotencyKey.current = crypto.randomUUID();
                    }}
                    onClick={() => {
                      // Choosing the division already chosen also closes the list.
                      if (division.id === selectedDivisionId)
                        setShowDivisionChoices(false);
                    }}
                    type="radio"
                  />
                  <span className="ck-option__text">
                    <strong>{division.name}</strong>
                    <small>
                      {divisionMeta(division)} ·{" "}
                      <span className="td-num">{division.spotsRemaining}</span>{" "}
                      spots
                    </small>
                  </span>
                  <span className="ck-option__end">
                    <span className="ck-money">
                      {division.playerPrice.amountMinor === 0
                        ? "Free"
                        : money(
                            division.playerPrice.amountMinor,
                            division.playerPrice.currency,
                          )}
                    </span>
                    <small>
                      per player ·{" "}
                      {money(
                        division.teamPrice.amountMinor,
                        division.teamPrice.currency,
                      )}{" "}
                      team
                    </small>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <div className="ck-between">
              <span className="ck-option__text">
                <strong>{event.kind.replaceAll("-", " ")}</strong>
                <small>
                  <span className="td-num">{event.spotsRemaining}</span> of{" "}
                  <span className="td-num">{event.capacity}</span> spots remain
                </small>
              </span>
              <span className="ck-money">
                {price.amountMinor === 0
                  ? "Free"
                  : money(price.amountMinor, price.currency)}
              </span>
            </div>
          )}
        </section>

        {purchaseKind === "entry" && (
          <section aria-labelledby="ck-step-who" className="ck-step">
            <div className="ck-step__head">
              <span aria-hidden="true" className="ck-step__n">
                2
              </span>
              <h2 id="ck-step-who">Who&apos;s playing</h2>
              <Chip kind="taxonomy">Guardian rules enforced</Chip>
            </div>
            <div
              aria-label="Choose the player registering"
              className="ck-options"
              role="radiogroup"
            >
              {participants.map((participant) => {
                const eligibility = participantEligibility(
                  participant,
                  selectedDivision,
                  event.startsAt,
                );
                const selected =
                  participant.person.id === selectedParticipantId;
                return (
                  <button
                    aria-checked={selected}
                    className="ck-option"
                    disabled={!eligibility.eligible}
                    key={participant.person.id}
                    onClick={() => {
                      setSelectedParticipantId(participant.person.id);
                      idempotencyKey.current = crypto.randomUUID();
                    }}
                    role="radio"
                    type="button"
                  >
                    <Avatar
                      decorative
                      name={participant.person.displayName}
                      {...(participant.person.avatarUrl
                        ? { src: participant.person.avatarUrl }
                        : {})}
                    />
                    <span className="ck-option__text">
                      <strong>{participant.person.displayName}</strong>
                      <small>
                        {participant.label} ·{" "}
                        {participantAgeLabel(
                          participant.birthDate,
                          participant.ageBand,
                          event.startsAt,
                        )}{" "}
                        ·{" "}
                        <span className="td-num">
                          {participant.person.rating.display.toFixed(2)}
                        </span>
                      </small>
                      <em>{eligibility.reason}</em>
                    </span>
                    {selected && eligibility.eligible ? (
                      <Icon name="check" />
                    ) : (
                      <span />
                    )}
                  </button>
                );
              })}
            </div>
            {!selectedParticipantEligibility.eligible && (
              <Notice tone="warning">
                {selectedParticipantEligibility.reason}. Choose another profile
                or return to the event page for a matching division.
                <div className="ck-actions">
                  <Button
                    href={`/events/${event.slug}`}
                    size="sm"
                    variant="secondary"
                  >
                    Back to the event
                  </Button>
                </div>
              </Notice>
            )}
            {initialTeamClaimToken && (
              <p className="ck-fact">
                <Icon name="connect" />
                <span className="ck-option__text">
                  <strong>Your team spot is already claimed</strong>
                  <small>
                    This checkout covers only your player registration. The
                    captain&apos;s roster remains connected automatically.
                  </small>
                </span>
              </p>
            )}
          </section>
        )}

        {organizingTeam && (
          <section
            aria-labelledby="ck-step-team"
            className="ck-step ck-required"
            data-pointed={
              pointed === "team" && pay.target === "team" ? "" : undefined
            }
            id="ck-required-team"
            tabIndex={-1}
          >
            <div className="ck-step__head">
              <span aria-hidden="true" className="ck-step__n">
                3
              </span>
              <h2 id="ck-step-team">Complete your team</h2>
              <Chip kind="taxonomy">
                {selectedTeamSize}{" "}
                {selectedTeamSize === 2 ? "players" : "people"}
              </Chip>
            </div>
            <p className="ck-copy">
              Search Duna or enter a phone or email. Invitations activate after
              your checkout starts; the team confirms when every player joins
              and completes required agreements.
            </p>
            {pointed === "team" && pay.target === "team" ? (
              <p className="ck-needed" role="alert">
                {pay.label}
              </p>
            ) : null}
            <ul className="ck-rows">
              <li className="ck-row">
                <Avatar
                  decorative
                  name={
                    selectedParticipant?.person.displayName ??
                    player.displayName
                  }
                />
                <span className="ck-option__text">
                  <strong>
                    {selectedParticipant?.person.displayName ??
                      player.displayName}
                  </strong>
                  <small>Captain · ready</small>
                </span>
                <Icon name="check" />
              </li>
              {teamSlots.map((slot) => {
                const selectedPerson =
                  slot.person ??
                  availableTeamPeopleById.get(slot.personId ?? "");
                return (
                  <li className="ck-row" key={slot.index}>
                    {selectedPerson ? (
                      <Avatar
                        decorative
                        name={selectedPerson.displayName}
                        {...(selectedPerson.avatarUrl
                          ? { src: selectedPerson.avatarUrl }
                          : {})}
                      />
                    ) : (
                      <span aria-hidden="true" className="ck-slot">
                        <Icon
                          name={slot.inviteTarget ? "mail" : "user-plus"}
                          size="inline"
                        />
                      </span>
                    )}
                    <span className="ck-option__text">
                      <strong>
                        {selectedPerson?.displayName ??
                          (slot.inviteTarget || `Player ${slot.index + 2}`)}
                      </strong>
                      <small>
                        {selectedPerson
                          ? `${selectedPerson.homeMarket} · ${selectedPerson.rating.display.toFixed(2)}`
                          : slot.inviteTarget
                            ? "Invitation sends after checkout starts"
                            : "Open teammate spot"}
                      </small>
                    </span>
                    {selectedPerson || slot.inviteTarget ? (
                      <IconButton
                        label={`Remove player ${slot.index + 2}`}
                        onClick={() =>
                          updateTeamSlot(slot.index, {
                            mode: "duna",
                            personId: undefined,
                            person: undefined,
                            inviteTarget: "",
                          })
                        }
                      >
                        <Icon name="minus" />
                      </IconButton>
                    ) : (
                      <span />
                    )}
                  </li>
                );
              })}
            </ul>

            {teamSlots.some(
              (slot) => !slot.personId && slot.inviteTarget.trim().length === 0,
            ) && (
              <div className="ck-stack">
                <Input
                  aria-label="Search Duna players"
                  icon={<Icon name="search" />}
                  onValueChange={(value) => setTeamSearch(String(value ?? ""))}
                  placeholder="Search by player, location, or rating"
                  value={teamSearch}
                />
                <p aria-live="polite" className="ck-copy">
                  {searchingTeammates ? "Searching…" : ""}
                </p>
                <div className="ck-copy">
                  <Button
                    href={`/app/partners?event=${encodeURIComponent(event.slug)}`}
                    size="sm"
                    variant="ghost"
                  >
                    No partner yet? Find one on the partner board
                  </Button>
                </div>
                <ul className="ck-rows">
                  {suggestedPlayers.map((candidate) => {
                    const metadata = searchMetadata.get(candidate.id);
                    const localEligibility = participantEligibility(
                      { person: candidate, available: true },
                      selectedDivision,
                    );
                    const eligibility = metadata
                      ? {
                          eligible: metadata.eligible,
                          reason:
                            metadata.eligibilityReasons[0] ??
                            (metadata.relationship === "recent-partner"
                              ? `${metadata.sharedTeams} shared ${metadata.sharedTeams === 1 ? "team" : "teams"}`
                              : metadata.relationship === "nearby"
                                ? "Plays near you"
                                : "Eligible for this division"),
                        }
                      : localEligibility;
                    return (
                      <li className="ck-row" key={candidate.id}>
                        <Avatar
                          decorative
                          name={candidate.displayName}
                          {...(candidate.avatarUrl
                            ? { src: candidate.avatarUrl }
                            : {})}
                        />
                        <span className="ck-option__text">
                          <strong>{candidate.displayName}</strong>
                          <small>
                            {candidate.homeMarket}
                            {metadata
                              ? ` · ${metadata.gender.replaceAll("-", " ")}`
                              : ""}{" "}
                            ·{" "}
                            <span className="td-num">
                              {candidate.rating.display.toFixed(2)}
                            </span>
                          </small>
                          <em>{eligibility.reason}</em>
                        </span>
                        <Button
                          aria-label={`Add ${candidate.displayName}`}
                          disabled={!eligibility.eligible}
                          icon={<Icon name="plus" />}
                          onClick={() => addTeamPerson(candidate.id)}
                          size="sm"
                          variant="secondary"
                        >
                          Add
                        </Button>
                      </li>
                    );
                  })}
                </ul>
                <div className="ck-inline">
                  <Field label="Invite with email or mobile number">
                    <ContactInput
                      onValueChange={setInviteTarget}
                      value={inviteTarget}
                    />
                  </Field>
                  <Button
                    disabled={!isWholeContact(inviteTarget)}
                    onClick={addTeamInvite}
                    variant="secondary"
                  >
                    Send after payment
                  </Button>
                </div>
              </div>
            )}

            <Progress
              label={`${addedPlayers} of ${selectedTeamSize} players added`}
              max={selectedTeamSize}
              value={addedPlayers}
            />
            <p className="ck-copy">
              Registration becomes complete when at least {selectedTeamSize}{" "}
              players have claimed and paid their required share.
            </p>

            <div aria-label="Who pays" className="ck-options" role="radiogroup">
              <button
                aria-checked={teamPaymentMode === "self"}
                className="ck-option ck-option--plain"
                onClick={() => {
                  setTeamPaymentMode("self");
                  idempotencyKey.current = crypto.randomUUID();
                }}
                role="radio"
                type="button"
              >
                <span className="ck-option__text">
                  <strong>Pay my registration</strong>
                  <small>Each teammate gets a link to claim and pay</small>
                </span>
                <span className="ck-money">
                  {money(
                    selectedDivision?.playerPrice.amountMinor ??
                      price.amountMinor,
                    selectedDivision?.playerPrice.currency ?? price.currency,
                  )}
                </span>
              </button>
              <button
                aria-checked={teamPaymentMode === "team"}
                className="ck-option ck-option--plain"
                onClick={() => {
                  setTeamPaymentMode("team");
                  idempotencyKey.current = crypto.randomUUID();
                }}
                role="radio"
                type="button"
              >
                <span className="ck-option__text">
                  <strong>Pay for the whole team</strong>
                  <small>
                    You can edit invitations until registration closes
                  </small>
                </span>
                <span className="ck-money">
                  {money(
                    selectedDivision?.teamPrice.amountMinor ??
                      price.amountMinor,
                    selectedDivision?.teamPrice.currency ?? price.currency,
                  )}
                </span>
              </button>
            </div>
          </section>
        )}

        {applicablePolicies.length > 0 && (
          <section aria-labelledby="ck-step-agree" className="ck-step">
            <div className="ck-step__head">
              <span aria-hidden="true" className="ck-step__n">
                {stepNumber.agreements}
              </span>
              <h2 id="ck-step-agree">Policies + waivers</h2>
              <Chip kind="status" tone="warning">
                {requiredPolicies.length} required
              </Chip>
            </div>
            <p className="ck-copy">
              Required waivers unlock after you reach the end. Duna records the
              exact document and acceptance state with your order.
            </p>
            <div className="ck-stack">
              {applicablePolicies.map((policy) => {
                const mustRead =
                  policy.kind === "waiver" || policy.requireFullScroll;
                const read = !mustRead || readPolicyIds.includes(policy.id);
                const accepted = acceptedPolicyIds.includes(policy.id);
                const pointedHere =
                  pointed === `policy-${policy.id}` && pay.target === pointed;
                return (
                  <article
                    className="ck-doc ck-required"
                    data-pointed={pointedHere ? "" : undefined}
                    id={`ck-required-policy-${policy.id}`}
                    key={policy.id}
                    tabIndex={-1}
                  >
                    <header className="ck-between">
                      <p className="ck-fact">
                        <Icon name="policy" />
                        <strong>{policy.title}</strong>
                      </p>
                      <Chip kind="taxonomy">{policy.kind}</Chip>
                    </header>
                    <div
                      aria-label={`${policy.title}: full text`}
                      className="ck-doc__scroll"
                      onScroll={(scrollArea) => {
                        const target = scrollArea.currentTarget;
                        if (
                          target.scrollTop + target.clientHeight >=
                          target.scrollHeight - 8
                        ) {
                          setReadPolicyIds((current) =>
                            current.includes(policy.id)
                              ? current
                              : [...current, policy.id],
                          );
                        }
                      }}
                      role="region"
                      tabIndex={0}
                    >
                      {policy.markdown}
                      {mustRead && (
                        <span className="ck-doc__end">
                          End of {policy.kind}
                        </span>
                      )}
                    </div>
                    <Checkbox
                      checked={accepted}
                      description={
                        policy.required
                          ? "Required for this purchase"
                          : "Optional acknowledgement"
                      }
                      disabled={!read}
                      label={
                        read
                          ? `I agree to ${policy.title}`
                          : "Scroll to the end to continue"
                      }
                      onCheckedChange={(checked) =>
                        setAcceptedPolicyIds((current) =>
                          checked === true
                            ? [
                                ...current.filter((id) => id !== policy.id),
                                policy.id,
                              ]
                            : current.filter((id) => id !== policy.id),
                        )
                      }
                    />
                    {pointedHere ? (
                      <p className="ck-needed" role="alert">
                        {pay.label}
                      </p>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        <section aria-labelledby="ck-step-pay" className="ck-step">
          <div className="ck-step__head">
            <span aria-hidden="true" className="ck-step__n">
              {stepNumber.pay}
            </span>
            <h2 id="ck-step-pay">Pay your way</h2>
          </div>
          <div className="ck-options">
            <div className="ck-option" data-off="">
              <Icon name="wallet" />
              <span className="ck-option__text">
                <strong>Use Duna Wallet</strong>
                <small>
                  <span className="td-num">
                    {money(walletAvailableMinor, price.currency)}
                  </span>{" "}
                  available · split tender activates with production wallet
                  rails
                </small>
              </span>
              <span className="ck-money">{money(0, price.currency)}</span>
            </div>
            {pricing.totalMinor > 0 && (
              <label className="ck-option">
                <input defaultChecked name="payment" type="radio" />
                <span className="ck-option__text">
                  <strong>Secure checkout</strong>
                  <small>Choose a saved card or another supported method</small>
                </span>
                <span className="ck-money">
                  {money(pricing.totalMinor, price.currency)}
                </span>
              </label>
            )}
          </div>
        </section>

        {!isDunaPlus &&
          event.kind !== "tournament" &&
          event.kind !== "league" && (
            <section aria-labelledby="ck-premium" className="ck-step">
              <div className="ck-step__head">
                <h2 id="ck-premium">Make the Duna service fee disappear.</h2>
                <Chip kind="status" tone="positive">
                  Premium
                </Chip>
              </div>
              <p className="ck-copy">
                Start at $9.99/month. Pause any time, up to four months each
                year.
              </p>
              <div className="ck-actions">
                <Button href="/app/settings" size="sm" variant="secondary">
                  View Premium
                </Button>
              </div>
            </section>
          )}
      </div>

      <aside aria-labelledby="ck-summary" className="ck-summary">
        <Chip kind="taxonomy">
          {purchaseKind === "ticket"
            ? "Event ticket"
            : event.kind.replaceAll("-", " ")}
        </Chip>
        <div className="ck-option__text">
          <h2 className="ck-h2" id="ck-summary">
            {event.title}
          </h2>
          <small>{event.venueName}</small>
          <small>
            {purchaseKind === "ticket"
              ? selectedTicket?.name
              : selectedDivision
                ? `${selectedDivision.name} · ${divisionMeta(selectedDivision)}`
                : event.kind.replaceAll("-", " ")}
          </small>
        </div>
        <dl className="ck-lines">
          <div>
            <dt>
              {purchaseKind === "ticket"
                ? `${ticketQuantity} ticket${ticketQuantity === 1 ? "" : "s"}`
                : organizingTeam && teamPaymentMode === "team"
                  ? `Full ${selectedTeamSize}-player team entry`
                  : organizingTeam
                    ? "Your player registration"
                    : "Registration"}
            </dt>
            <dd>{money(pricing.subtotalMinor, price.currency)}</dd>
          </div>
          {pricing.fees.map((fee) => (
            <div key={fee.id}>
              <dt>{fee.label}</dt>
              <dd>{money(fee.amountMinor, price.currency)}</dd>
            </div>
          ))}
          {isDunaPlus && (
            <div>
              <dt>Premium service-fee waiver</dt>
              <dd>Included</dd>
            </div>
          )}
          <div className="ck-lines__total">
            <dt>Total</dt>
            <dd>{money(pricing.totalMinor, price.currency)}</dd>
          </div>
        </dl>
        {purchaseKind === "ticket" && selectedTicket?.approvalRequired && (
          <p className="ck-fact">
            <Icon name="policy" />
            <span className="ck-option__text">
              <strong>Host approval required</strong>
              <small>
                Payment reserves the ticket; scanning unlocks after approval.
              </small>
            </span>
          </p>
        )}
        {organizingTeam && (
          <p className="ck-fact">
            <Icon name="users" />
            <span className="ck-option__text">
              <strong>
                {addedPlayers} of {selectedTeamSize} players added
              </strong>
              <small>
                {rosterComplete
                  ? teamPaymentMode === "team"
                    ? "You are covering the team; every player still claims their profile"
                    : "Invited teammates must claim and pay before the team is complete"
                  : "Complete every player slot"}
              </small>
            </span>
          </p>
        )}
        {requiredPolicies.length > 0 && (
          <p className="ck-fact">
            <Icon name="policy" />
            <span className="ck-option__text">
              <strong>
                {
                  requiredPolicies.filter((policy) =>
                    acceptedPolicyIds.includes(policy.id),
                  ).length
                }{" "}
                of {requiredPolicies.length} agreements
              </strong>
              <small>
                {policiesAccepted
                  ? "All required agreements accepted"
                  : "Review required documents"}
              </small>
            </span>
          </p>
        )}
        {joinRefusal ? (
          <RequestToJoin
            matchHref={`/events/${event.slug}`}
            pickupSessionId={event.id}
            reason={joinRefusal}
            {...(purchaseKind === "entry" &&
            selectedParticipant &&
            selectedParticipant.person.id !== player.id
              ? { subjectPersonId: selectedParticipant.person.id }
              : {})}
          />
        ) : null}
        {error && (
          <Notice role="alert" title="Checkout didn’t start" tone="danger">
            {error} Nothing was charged.
          </Notice>
        )}
        <Button
          block
          className="ck-pay"
          data-agent-confirm={
            pricing.totalMinor > 0
              ? `Continues to payment of ${money(pricing.totalMinor, price.currency)} for ${event.title}`
              : `Confirms a free registration for ${event.title}`
          }
          disabled={!purchasable || !online}
          loading={isPending}
          onClick={() => {
            if (!pay.ready && pay.target) {
              // Scroll to what is missing, outline it and say what to do.
              setPointed(pay.target);
              const target = document.getElementById(
                `ck-required-${pay.target}`,
              );
              target?.scrollIntoView({ block: "center", behavior: "smooth" });
              target?.focus({ preventScroll: true });
              return;
            }
            setPointed(undefined);
            setError(undefined);
            startTransition(async () => {
              const response = await startEventCheckoutAction({
                sessionId: event.id,
                slug: event.slug,
                divisionId:
                  purchaseKind === "entry" ? selectedDivision?.id : undefined,
                ticketTypeId:
                  purchaseKind === "ticket" ? selectedTicket?.id : undefined,
                ticketQuantity:
                  purchaseKind === "ticket" ? ticketQuantity : undefined,
                ticketHolders:
                  purchaseKind === "ticket" && ticketNames !== "off"
                    ? placesToAttendees(ticketPlaces, people)
                    : undefined,
                teamPaymentMode: organizingTeam ? teamPaymentMode : undefined,
                teamClaimToken: initialTeamClaimToken,
                teamRoster: organizingTeam
                  ? teamSlots.map((slot) => {
                      const person =
                        slot.person ??
                        availableTeamPeopleById.get(slot.personId ?? "");
                      return {
                        personId:
                          slot.mode === "duna" ? slot.personId : undefined,
                        inviteTarget:
                          slot.mode === "invite"
                            ? slot.inviteTarget.trim()
                            : undefined,
                        displayName: person?.displayName,
                      };
                    })
                  : undefined,
                subjectPersonId:
                  purchaseKind === "entry"
                    ? selectedParticipant?.person.id
                    : undefined,
                acceptedPolicyIds: acceptedPolicyIds.filter((id) =>
                  applicablePolicies.some((policy) => policy.id === id),
                ),
                readPolicyIds: readPolicyIds.filter((id) =>
                  applicablePolicies.some((policy) => policy.id === id),
                ),
                isDunaPlus,
                idempotencyKey: idempotencyKey.current,
              });
              if (!response.ok) {
                if (response.canRequestToJoin && event.kind === "pickup") {
                  setError(undefined);
                  setJoinRefusal(response.error);
                } else {
                  setError(response.error);
                }
                idempotencyKey.current = crypto.randomUUID();
                return;
              }
              const result = response.result;
              if (result.teamClaimToken) {
                setTeamClaimToken(result.teamClaimToken);
              }
              if (result.mode === "stripe" && result.checkoutUrl) {
                window.location.assign(result.checkoutUrl);
                return;
              }
              setDemoPaymentSimulated(result.demoPaymentSimulated === true);
              setCompletion(
                result.fulfillmentStatus === "pending-approval"
                  ? "pending-approval"
                  : result.mode === "waitlist"
                    ? "waitlisted"
                    : result.mode === "already-registered"
                      ? "already-registered"
                      : "confirmed",
              );
            });
          }}
          size="lg"
          variant="primary"
        >
          {isPending ? "Securing your purchase…" : pay.label}
        </Button>
        {!online ? (
          <p className="ck-copy" role="status">
            You are offline. Checkout starts with a connection; your choices
            stay on this page.
          </p>
        ) : null}
        <p className="ck-trust">
          <Icon name="policy" size="inline" />
          Payments are processed securely. Card details never touch Duna.
        </p>
      </aside>
    </div>
  );
}
