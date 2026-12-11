import "@/components/player/player.css";

import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { PartnerPostForm } from "@/components/player/partners/partner-post-form";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = {
  title: "Find a partner",
  description: "Post on the Duna partner board for a tournament division.",
};

type Props = {
  readonly searchParams: Promise<{
    event?: string;
    division?: string;
    /** A junior the signed-in guardian posts for. */
    for?: string;
  }>;
};

const GENDER: Record<string, string> = {
  mens: "Men",
  womens: "Women",
  coed: "Coed",
  open: "Open",
};

/**
 * Posting on the partner board (`/app/partners/new?event=…&division=…`):
 * the division, its rules, and the form. Reached from an event's partner
 * board, from your team page and from checkout.
 */
export default async function PartnerPostPage({ searchParams }: Props) {
  const query = await searchParams;
  const loaded = await settleServerRead(async () => {
    if (!query.event) return null;
    const caller = await getServerCaller();
    const [event, context] = await Promise.all([
      caller.public.eventBySlug({ slug: query.event }).catch(() => undefined),
      query.for ? caller.player.partnerBoardContext() : undefined,
    ]);
    const junior = context?.juniors.find((item) => item.id === query.for);
    return event ? { event, junior } : null;
  }, "web.partner_board.post_read_failed");
  const head = (
    <header className="pp-head">
      <div className="pp-head__text">
        <h1 className="td-display pp-title">Find a partner</h1>
        <p className="td-lead">
          Players across Duna can find your post and team up with you, the way
          they join an open match.
        </p>
      </div>
    </header>
  );
  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow">
        {head}
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="This division"
        />
      </div>
    );
  }
  const event = loaded.value?.event;
  const junior = loaded.value?.junior;
  const division = event?.divisions?.find((item) => item.id === query.division);
  if (!event || !division) {
    return (
      <div className="pp pp--narrow">
        {head}
        <EmptyState
          actions={
            <Button href="/app/partners" variant="primary">
              Open the partner board
            </Button>
          }
          description="Choose a division from an event’s partner board to post for it."
          icon="users"
          title="We couldn’t find that division"
        />
      </div>
    );
  }
  const age =
    division.ageMinimum !== undefined && division.ageMaximum !== undefined
      ? `Ages ${division.ageMinimum} to ${division.ageMaximum}`
      : division.ageMinimum !== undefined
        ? `Ages ${division.ageMinimum}+`
        : division.ageMaximum !== undefined
          ? `Ages ${division.ageMaximum} and under`
          : undefined;
  const rules = [
    division.teamSize && division.teamSize !== 2
      ? `Teams of ${division.teamSize}`
      : "Doubles",
    division.gender ? GENDER[division.gender] : undefined,
    age,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="pp pp--narrow">
      {head}
      <PartnerPostForm
        divisionId={division.id}
        forName={junior?.displayName.split(/\s+/)[0]}
        forPersonId={junior?.id}
        divisionName={division.name}
        eventSlug={event.slug}
        eventTitle={event.title}
        rules={rules}
      />
    </div>
  );
}
