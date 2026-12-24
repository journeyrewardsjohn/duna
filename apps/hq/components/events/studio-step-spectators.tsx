"use client";

import { isAttendeeNamePolicy } from "@duna/core";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Checkbox,
  Field,
  Input,
  MoneyInput,
  Notice,
  NumberInput,
  RadioGroup,
  RadioOption,
  ReferenceLine,
  Select,
} from "@duna/ui/tideline";
import { useRef } from "react";
import { liveOf, spectatorCourtsOf } from "./studio-live";
import {
  moneyWords,
  newTicket,
  ticketSalesWords,
  wallWords,
  type StudioTicket,
} from "./studio-model";
import { Group, type StepProps } from "./studio-parts";
import type { SetupQuotes } from "./studio-quotes";

/**
 * Step 3: spectators. One choice (free to watch, or tickets), then each
 * ticket's price, how many, where it is sold and (optional) when it is on
 * sale: empty means on sale until the event. The all-in price is shown
 * as the buyer will see it when the person may see money; otherwise the
 * page says a service fee is added at checkout. No rate lives here.
 */
export function SpectatorsStep({
  draft,
  update,
  context,
  errorOf,
  quotes,
}: StepProps & { readonly quotes: SetupQuotes }) {
  // Switching to "free" and back keeps what was typed, for this visit.
  const stash = useRef<readonly StudioTicket[]>([]);
  const sold = draft.tickets.some((ticket) => ticket.hasHistory);
  const mode = draft.tickets.length ? "tickets" : "free";
  const setTicket = (key: string, change: Partial<StudioTicket>) =>
    update((current) => ({
      ...current,
      tickets: current.tickets.map((ticket) =>
        ticket.key === key ? { ...ticket, ...change } : ticket,
      ),
    }));
  const allIn = (ticket: StudioTicket) => {
    if (ticket.priceMinor === null) return undefined;
    if (ticket.priceMinor === 0) return "Free: nothing is charged.";
    if (!context.permissions.money) {
      return "The buyer also pays any service fee shown at checkout.";
    }
    const quote = quotes.quotes.get(ticket.priceMinor);
    if (!quote) {
      return quotes.state === "failed"
        ? "The buyer also pays any service fee shown at checkout."
        : "Working out the all-in price…";
    }
    if (quote.status === "unavailable") return quote.message;
    return `The buyer pays ${moneyWords(quote.playerPaysMinor, context.currency)} by card, all in.`;
  };
  return (
    <div className="ev-studio__fields">
      <Group title="Watching">
        <RadioGroup
          aria-label="Watching"
          onValueChange={(value) => {
            if (value === mode) return;
            if (value === "tickets") {
              const back = stash.current.length ? stash.current : [newTicket()];
              stash.current = [];
              update((current) => ({ ...current, tickets: [...back] }));
            } else if (!sold) {
              stash.current = draft.tickets;
              update((current) => ({ ...current, tickets: [] }));
            }
          }}
          value={mode}
        >
          <RadioOption
            description="Anyone can come and watch. Nothing to buy, nothing to scan."
            disabled={sold}
            label="Free to watch"
            value="free"
          />
          <RadioOption
            description="Spectators buy a ticket: general entry, VIP, hospitality."
            label="Tickets"
            value="tickets"
          />
        </RadioGroup>
        {sold ? (
          <p className="ev-quiet">
            Tickets have been sold, so they stay on sale here.
          </p>
        ) : null}
      </Group>

      {mode === "tickets" ? (
        <Group
          description="Apart from entries: players never need a ticket to play."
          title="Tickets"
        >
          {draft.tickets.map((ticket, index) => {
            const label = ticket.name.trim() || `Ticket ${index + 1}`;
            return (
              <div
                aria-label={label}
                className="ev-studio__card"
                key={ticket.key}
                role="group"
              >
                <div className="ev-form__row">
                  <div data-field={`tickets.${index}.name`}>
                    <Field
                      error={errorOf(`tickets.${index}.name`)}
                      label="Ticket"
                    >
                      <Input
                        maxLength={80}
                        onChange={(event) =>
                          setTicket(ticket.key, {
                            name: event.currentTarget.value,
                          })
                        }
                        value={ticket.name}
                      />
                    </Field>
                  </div>
                  <div data-field={`tickets.${index}.price`}>
                    <Field
                      error={errorOf(`tickets.${index}.price`)}
                      hint={
                        ticket.savedPriceMinor !== undefined &&
                        ticket.priceMinor !== ticket.savedPriceMinor
                          ? `${ticket.sold} sold keep the earlier price.`
                          : (allIn(ticket) ?? "0 if it's free.")
                      }
                      label="Price"
                    >
                      <MoneyInput
                        currency={context.currency}
                        onValueChange={(priceMinor) =>
                          setTicket(ticket.key, { priceMinor })
                        }
                        value={ticket.priceMinor}
                      />
                    </Field>
                  </div>
                  <Field hint="Empty for no limit." label="How many" optional>
                    <NumberInput
                      max={1_000_000}
                      min={1}
                      onValueChange={(quantity) =>
                        setTicket(ticket.key, { quantity: quantity ?? null })
                      }
                      value={ticket.quantity}
                    />
                  </Field>
                </div>
                <Field label="What it includes" optional>
                  <Input
                    maxLength={1_000}
                    onChange={(event) =>
                      setTicket(ticket.key, {
                        description: event.currentTarget.value,
                      })
                    }
                    value={ticket.description}
                  />
                </Field>
                <div className="ev-form__row">
                  <div data-field={`tickets.${index}.salesStartsAt`}>
                    <Field
                      error={errorOf(`tickets.${index}.salesStartsAt`)}
                      hint="Empty: on sale as soon as the event is published."
                      label="On sale from"
                      optional
                    >
                      <Input
                        max={ticket.salesEndsAt || draft.endsAt || undefined}
                        onChange={(event) =>
                          setTicket(ticket.key, {
                            salesStartsAt: event.currentTarget.value,
                          })
                        }
                        type="datetime-local"
                        value={ticket.salesStartsAt ?? ""}
                      />
                    </Field>
                  </div>
                  <div data-field={`tickets.${index}.salesEndsAt`}>
                    <Field
                      error={
                        errorOf(`tickets.${index}.salesEndsAt`) ??
                        (ticket.salesStartsAt &&
                        ticket.salesEndsAt &&
                        ticket.salesEndsAt <= ticket.salesStartsAt
                          ? "Sales must end after they start."
                          : undefined)
                      }
                      hint={`Empty: on sale until the event (${wallWords(draft.startsAt)}).`}
                      label="Sales end"
                      optional
                    >
                      <Input
                        min={ticket.salesStartsAt || undefined}
                        onChange={(event) =>
                          setTicket(ticket.key, {
                            salesEndsAt: event.currentTarget.value,
                          })
                        }
                        type="datetime-local"
                        value={ticket.salesEndsAt ?? ""}
                      />
                    </Field>
                  </div>
                </div>
                <p className="ev-quiet">
                  {ticketSalesWords(ticket)} Times are the event&apos;s own.
                  Outside them the public page says when sales open or that they
                  have ended, and checkout refuses the ticket.
                </p>
                <Field
                  hint="Each name is kept with its ticket and shown at the door."
                  label="Name on each ticket"
                >
                  <Select
                    onValueChange={(value) =>
                      setTicket(ticket.key, {
                        attendeeNames: isAttendeeNamePolicy(value)
                          ? value
                          : "off",
                      })
                    }
                    options={[
                      { value: "off", label: "Don't ask" },
                      { value: "optional", label: "Optional" },
                      { value: "required", label: "Required" },
                    ]}
                    value={ticket.attendeeNames ?? "off"}
                  />
                </Field>
                <div
                  className="ev-studio__checks"
                  data-field={`tickets.${index}.channels`}
                >
                  <Checkbox
                    checked={ticket.availableOnline}
                    label="Sold online"
                    onCheckedChange={(checked) =>
                      setTicket(ticket.key, {
                        availableOnline: Boolean(checked),
                      })
                    }
                  />
                  <Checkbox
                    checked={ticket.availableInPerson}
                    label="Sold at the desk"
                    onCheckedChange={(checked) =>
                      setTicket(ticket.key, {
                        availableInPerson: Boolean(checked),
                      })
                    }
                  />
                  <Checkbox
                    checked={ticket.waitlistEnabled}
                    label="Waitlist when sold out"
                    onCheckedChange={(checked) =>
                      setTicket(ticket.key, {
                        waitlistEnabled: Boolean(checked),
                      })
                    }
                  />
                  <Checkbox
                    checked={ticket.approvalRequired}
                    label="You approve each order"
                    onCheckedChange={(checked) =>
                      setTicket(ticket.key, {
                        approvalRequired: Boolean(checked),
                      })
                    }
                  />
                </div>
                {errorOf(`tickets.${index}.channels`) ? (
                  <p className="ev-studio__error" role="alert">
                    {errorOf(`tickets.${index}.channels`)}
                  </p>
                ) : null}
                {!ticket.hasHistory && draft.tickets.length > 1 ? (
                  <div className="ev-actions">
                    <Button
                      aria-label={`Remove ${label}`}
                      onClick={() =>
                        update((current) => ({
                          ...current,
                          tickets: current.tickets.filter(
                            (candidate) => candidate.key !== ticket.key,
                          ),
                        }))
                      }
                      size="sm"
                      variant="ghost"
                    >
                      Remove ticket
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
          <div className="ev-actions">
            <Button
              icon={<Icon name="plus" size="inline" />}
              onClick={() =>
                update((current) => ({
                  ...current,
                  tickets: [
                    ...current.tickets,
                    newTicket(current.tickets.length ? "VIP" : "Spectator"),
                  ],
                }))
              }
              size="sm"
              variant="secondary"
            >
              Add a ticket type
            </Button>
          </div>
          {quotes.state === "failed" && context.permissions.money ? (
            <Notice
              action={
                <Button onClick={quotes.retry} size="sm" variant="secondary">
                  Try again
                </Button>
              }
              role="status"
              title="The all-in price didn't load"
              tone="attention"
            >
              {quotes.message}
              {quotes.reference ? (
                <ReferenceLine reference={quotes.reference} />
              ) : null}
            </Notice>
          ) : null}
        </Group>
      ) : null}

      <Group title="What spectators see">
        <ul className="ev-setup__facts">
          <li>
            <Icon name="check" size="inline" />
            <span>
              {spectatorCourtsOf(liveOf(draft))
                ? "Court numbers, the bracket, pool tables and live scores are on the public page for everyone, once you publish the schedule."
                : "The bracket, pool tables and live scores are on the public page for everyone, once you publish the schedule. Court numbers are for players, guardians and staff only."}{" "}
              Court numbers follow &ldquo;Spectators see court numbers&rdquo; in
              Registration.
            </span>
          </li>
          <li>
            <Icon name="check" size="inline" />
            <span>
              A junior shows by first name and last initial, with no photo.
            </span>
          </li>
        </ul>
      </Group>
    </div>
  );
}
