/**
 * The signed-out event cart (`/checkout/[slug]`): what was chosen on the
 * event page and its listed price, then a free account to finish. Nothing is
 * held or charged here; the signed-in checkout does that.
 */
import {
  formatMoney,
  formatVenueTime,
  type EventDivisionSummary,
  type EventSummary,
  type EventTicketSummary,
} from "@duna/core";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  EmptyState,
  Glass,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import { DunaAuthProvider } from "@/components/auth-provider";
import { AuthenticatedEventCheckoutHandoff } from "./authenticated-event-checkout-handoff";

type Selection =
  | { readonly kind: "division"; readonly item: EventDivisionSummary }
  | {
      readonly kind: "ticket";
      readonly item: EventTicketSummary;
      readonly quantity: number;
    };

function selectionFrom(
  event: EventSummary,
  input: {
    readonly divisionId?: string;
    readonly ticketTypeId?: string;
    readonly ticketQuantity?: number;
  },
): Selection | undefined {
  const division = event.divisions?.find(
    (item) => item.id === input.divisionId,
  );
  if (division) return { kind: "division", item: division };

  const ticket = event.tickets?.find((item) => item.id === input.ticketTypeId);
  if (!ticket) return undefined;

  return {
    kind: "ticket",
    item: ticket,
    quantity: Math.max(1, Math.min(10, input.ticketQuantity ?? 1)),
  };
}

function cartHref(
  slug: string,
  selection: Selection | undefined,
  protectedRoute = false,
) {
  const base = `${protectedRoute ? "/app/checkout" : "/checkout"}/${slug}`;
  if (!selection) return base;
  const query = new URLSearchParams(
    selection.kind === "division"
      ? { division: selection.item.id }
      : { ticket: selection.item.id, quantity: String(selection.quantity) },
  );
  return `${base}?${query}`;
}

export function PublicEventRegistration({
  event,
  initialDivisionId,
  initialTicketTypeId,
  initialTicketQuantity,
  authConfigured,
}: {
  readonly event: EventSummary;
  readonly initialDivisionId?: string;
  readonly initialTicketTypeId?: string;
  readonly initialTicketQuantity?: number;
  readonly authConfigured: boolean;
}) {
  const selection = selectionFrom(event, {
    divisionId: initialDivisionId,
    ticketTypeId: initialTicketTypeId,
    ticketQuantity: initialTicketQuantity,
  });
  const returnTo = cartHref(event.slug, selection, true);
  const signInHref = `/sign-in?returnTo=${encodeURIComponent(returnTo)}`;
  const signUpHref = `/sign-up?returnTo=${encodeURIComponent(returnTo)}`;
  const starts = formatVenueTime(event.startsAt, event.timezone, "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const isVip =
    selection?.kind === "ticket" &&
    /\b(vip|premium|hospitality|reserved)\b/i.test(
      `${selection.item.name} ${selection.item.description ?? ""}`,
    );
  const itemPrice =
    selection?.kind === "ticket"
      ? selection.item.price.amountMinor * selection.quantity
      : selection?.item.teamPrice.amountMinor;
  const itemCurrency = selection?.item.price.currency;

  return (
    <main className="ck-page" id="main" tabIndex={-1}>
      {authConfigured ? (
        <DunaAuthProvider>
          <AuthenticatedEventCheckoutHandoff checkoutHref={returnTo} />
        </DunaAuthProvider>
      ) : null}
      <Surface as="section" className="ck-hero" variant="night-court">
        <SectionHeadline level={1}>
          Review your place on the sand.
        </SectionHeadline>
        <p>
          Keep browsing, review your event details, then use a free Duna account
          only when you are ready to securely complete registration.
        </p>
        <Glass as="dl" className="ck-facts">
          <div>
            <dt>Event</dt>
            <dd>{event.title}</dd>
          </div>
          <div>
            <dt>When</dt>
            <dd>{starts}</dd>
          </div>
          <div>
            <dt>Where</dt>
            <dd>{event.location?.venueName ?? event.venueName}</dd>
          </div>
        </Glass>
      </Surface>

      <div className="ck-layout">
        <section aria-labelledby="ck-cart" className="ck-step">
          <div className="ck-step__head">
            <h2 id="ck-cart">Your event cart</h2>
            <Button href={`/events/${event.slug}`} size="sm" variant="ghost">
              Back to event
            </Button>
          </div>

          {selection ? (
            <div className="ck-row">
              <Icon
                name={selection.kind === "division" ? "tournament" : "pass"}
              />
              <span className="ck-option__text">
                <small>
                  {selection.kind === "division"
                    ? "Player entry"
                    : isVip
                      ? "VIP experience"
                      : "Spectator access"}
                </small>
                <strong>{selection.item.name}</strong>
                <small>
                  {selection.kind === "division"
                    ? `${selection.item.teamSize ?? 1}-player team · ${selection.item.description ?? "Eligible players are checked before payment."}`
                    : `${selection.quantity} ${selection.quantity === 1 ? "ticket" : "tickets"} · ${selection.item.description ?? "Event access included."}`}
                </small>
              </span>
              <span className="ck-money">
                {itemPrice === 0 || itemPrice === undefined
                  ? "Free"
                  : formatMoney(
                      itemPrice,
                      itemCurrency ?? event.price.currency,
                    )}
              </span>
            </div>
          ) : (
            <EmptyState
              actions={
                <Button href={`/events/${event.slug}`} variant="primary">
                  Choose options
                </Button>
              }
              description="Select a player division or ticket on the event page; your cart will stay in view before you create an account."
              icon="pass"
              title="Choose what you want to reserve."
            />
          )}

          <p className="ck-fact">
            <Icon name="check" />
            <span className="ck-option__text">
              <strong>No account wall before this point.</strong>
              <small>
                You will add your team, accept any event agreements, and pay
                after securely signing in or creating your free Duna account.
              </small>
            </span>
          </p>
        </section>

        <aside aria-labelledby="ck-identity" className="ck-summary">
          <Chip kind="taxonomy">One last step</Chip>
          <h2 className="ck-h2" id="ck-identity">
            Make the registration yours.
          </h2>
          <p className="ck-copy">
            Your account keeps your confirmation, payment, teammates, and event
            updates together. It is free to create.
          </p>
          {selection ? (
            <div className="ck-stack">
              <Button
                block
                href={signUpHref}
                iconEnd={<Icon name="chevron-right" />}
                size="lg"
                variant="primary"
              >
                Create free account
              </Button>
              <Button block href={signInHref} size="lg" variant="secondary">
                I already have Duna
              </Button>
            </div>
          ) : (
            <p className="ck-copy" role="status">
              Choose a division or a ticket first; then this is where you create
              your account or sign in.
            </p>
          )}
          <p className="ck-trust">
            <Icon name="policy" size="inline" />
            Secure sign-in · your cart stays with you
          </p>
        </aside>
      </div>
    </main>
  );
}
