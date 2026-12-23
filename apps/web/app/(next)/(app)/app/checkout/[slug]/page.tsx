import "@/components/player/player.css";
import "@/components/checkout/checkout.css";
import "@/components/waiver/waiver.css";
import "@/components/checkout/required.css";

import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { CheckoutPanel } from "@/components/checkout/checkout-panel";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { placePeople } from "@/lib/checkout-places";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = { title: "Checkout" };

/**
 * Event checkout, signed in (`/app/checkout/[slug]`). The same reads as
 * before: the event, the person, their wallet, their household (who may
 * register and why not) and the players to search. After payment the page
 * returns here with `?checkout=success&session_id=…` and confirms it.
 */
export default async function CheckoutPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{
    checkout?: string;
    division?: string;
    ticket?: string;
    quantity?: string;
    team?: string;
    participant?: string;
    session_id?: string;
    partner?: string;
    /** The junior a guardian is registering or paying for. */
    for?: string;
  }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const requestedTicketQuantity = query.quantity
    ? Number.parseInt(query.quantity, 10)
    : undefined;
  const head = (
    <header className="pp-head">
      <div className="pp-head__text">
        <h1 className="td-display pp-title">Join in a few clear steps.</h1>
        <p className="td-lead">
          Pick what you&apos;re buying, complete your people, review the
          agreements, then pay through secure checkout.
        </p>
      </div>
    </header>
  );
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    const [event, dashboard, wallet, settings, searchablePlayers] =
      await Promise.all([
        caller.public.eventBySlug({ slug }).catch(() => undefined),
        caller.player.dashboard(),
        caller.player.wallet(),
        caller.player.settings(),
        caller.public.players({ limit: 50 }),
      ]);
    if (!event) return null;
    // Teaming up with a free agent from the partner board: put them in the
    // first teammate place. They accept the team link as usual.
    const partnerPost =
      query.partner && query.division
        ? await caller.player
            .partnerBoard({
              divisionId: query.division,
              ...(query.for ? { forPersonId: query.for } : {}),
              limit: 50,
            })
            .then((posts) => posts.find((post) => post.id === query.partner))
            .catch(() => undefined)
        : undefined;
    // Juniors aren't in teammate search: the post itself names them (by
    // first name and last initial).
    const initialTeammate = partnerPost?.poster.junior
      ? {
          id: partnerPost.poster.id,
          displayName: partnerPost.poster.displayName,
          handle: "",
          initials: partnerPost.poster.displayName
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() ?? "")
            .join(""),
          homeMarket: "",
          roles: ["player" as const],
          isMinor: true,
          rating: {
            display: partnerPost.poster.rating ?? 1,
            mu: partnerPost.poster.rating ?? 1,
            phi: 0,
            sigma: 0,
            confidence: "Provisional" as const,
            discipline: "beach-2s" as const,
          },
        }
      : partnerPost
        ? await caller.player
            .teammateSearch({
              query:
                partnerPost.poster.handle ?? partnerPost.poster.displayName,
              divisionId: query.division,
              limit: 20,
            })
            .then(
              (results) =>
                results.find(
                  (result) => result.person.id === partnerPost.poster.id,
                )?.person,
            )
            .catch(() => undefined)
        : undefined;
    const postPurchaseWaiverRequirements =
      query.checkout === "success" && event.organizationId
        ? await caller.player
            .waiverRequirements({
              organizationId: event.organizationId,
              subjectPersonId: query.participant,
              waiverDocumentIds: event.policies
                ?.filter(
                  (policy) =>
                    policy.kind === "waiver" &&
                    Boolean(policy.waiverDocumentId),
                )
                .map((policy) => policy.waiverDocumentId!)
                .slice(0, 20),
            })
            .catch(() => [])
        : [];
    return {
      event,
      dashboard,
      wallet,
      settings,
      searchablePlayers,
      postPurchaseWaiverRequirements,
      partnerPost,
      initialTeammate,
    };
  }, "web.checkout.event_read_failed");
  if (!loaded.ok) {
    return (
      <div className="pp">
        {head}
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Checkout"
        />
      </div>
    );
  }
  if (!loaded.value) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">We couldn’t find this event</h1>
        <EmptyState
          actions={
            <>
              <Button href="/events" variant="primary">
                Browse events
              </Button>
              <Button href="/app/play" variant="secondary">
                Your plans
              </Button>
            </>
          }
          description="It may have been renamed or taken down. Nothing was charged and no place was held."
          icon="tournament"
          title="There is nothing to check out here"
        />
      </div>
    );
  }
  const {
    event,
    dashboard,
    wallet,
    settings,
    searchablePlayers,
    postPurchaseWaiverRequirements,
    partnerPost,
    initialTeammate,
  } = loaded.value;
  return (
    <div className="pp">
      {head}
      <CheckoutPanel
        event={event}
        initialCheckoutSessionId={
          query.checkout === "success" ? query.session_id : undefined
        }
        initialDivisionId={query.division}
        initialNotice={
          query.checkout === "cancelled"
            ? "Checkout was cancelled. Your temporary spot will be released automatically."
            : partnerPost
              ? initialTeammate
                ? `You’re registering with ${partnerPost.poster.displayName} from the partner board. They get the team link to accept.`
                : `Add ${partnerPost.poster.displayName} as your teammate below, or invite them by email or text.`
              : undefined
        }
        initialParticipantId={query.for}
        initialTeammate={initialTeammate}
        initialTeamClaimToken={query.team}
        initialTicketQuantity={
          Number.isSafeInteger(requestedTicketQuantity) &&
          (requestedTicketQuantity ?? 0) > 0
            ? requestedTicketQuantity
            : undefined
        }
        initialTicketTypeId={query.ticket}
        isDunaPlus={Boolean(
          settings.membership &&
          ["active", "trialing"].includes(settings.membership.status) &&
          !settings.membership.pausedUntil,
        )}
        people={placePeople({
          self: settings.profile.person,
          household: settings.household,
        })}
        participants={[
          {
            person: settings.profile.person,
            label: "You",
            available: settings.profile.ageBand === "adult",
            birthDate: settings.profile.birthDate,
            ageBand: settings.profile.ageBand,
            genderCategory: settings.profile.genderCategory,
            unavailableReason:
              settings.profile.ageBand === "adult"
                ? undefined
                : "An adult guardian must complete registration",
          },
          ...settings.household
            .filter((member) => member.role === "dependent")
            .map((member) => ({
              person: member.person,
              label: member.relationship,
              available: member.verified,
              birthDate: member.birthDate,
              ageBand: member.ageBand,
              genderCategory: member.genderCategory,
              unavailableReason: member.verified
                ? undefined
                : "Guardian verification is still pending",
            })),
        ]}
        player={dashboard.player}
        postPurchaseWaiverRequirements={postPurchaseWaiverRequirements}
        searchablePlayers={searchablePlayers}
        walletAvailableMinor={wallet.availableMinor}
      />
    </div>
  );
}
