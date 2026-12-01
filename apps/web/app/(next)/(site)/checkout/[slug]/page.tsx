import "@/components/checkout/checkout.css";
import "@/components/checkout/required.css";

import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { withAuth } from "@workos-inc/authkit-nextjs";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PublicEventRegistration } from "@/components/checkout/public-event-registration";
import { getServerCaller } from "@/lib/api";
import { playerEventCheckoutHref } from "@/lib/event-checkout";

export const metadata: Metadata = {
  title: "Review registration",
  robots: { index: false, follow: false },
};

export default async function PublicCheckoutPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<{
    division?: string;
    ticket?: string;
    quantity?: string;
  }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const signedIn = isWorkOSAuthKitConfigured()
    ? Boolean((await withAuth()).user)
    : false;
  if (signedIn) {
    redirect(
      playerEventCheckoutHref({
        slug,
        divisionId: query.division,
        ticketTypeId: query.ticket,
        ticketQuantity: query.quantity,
      }),
    );
  }

  const ticketQuantity = query.quantity
    ? Number.parseInt(query.quantity, 10)
    : undefined;
  const caller = await getServerCaller();
  const event = await caller.public
    .eventBySlug({ slug })
    .catch(() => undefined);
  if (!event) notFound();

  return (
    <PublicEventRegistration
      authConfigured={isWorkOSAuthKitConfigured()}
      event={event}
      initialDivisionId={query.division}
      initialTicketQuantity={
        Number.isSafeInteger(ticketQuantity) && (ticketQuantity ?? 0) > 0
          ? ticketQuantity
          : undefined
      }
      initialTicketTypeId={query.ticket}
    />
  );
}
