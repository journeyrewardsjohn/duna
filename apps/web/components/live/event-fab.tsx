"use client";

import { Icon } from "@duna/ui/icons";
import { FloatingAction } from "@duna/ui/tideline";
import type { EventPhase } from "@/components/event/event-model";

/**
 * The event's one floating action, on phones (the stylesheet hides it from
 * 760 px, where the page's own button is in view): Register before the
 * event, "My court" on event day for someone playing in it, "Find a player"
 * for everyone else on event day. Nothing floats once the event is over.
 */
export function EventFloatingAction({
  event,
  phase,
  entrant,
  section,
  register,
}: {
  readonly event: { readonly slug: string; readonly title: string };
  readonly phase: EventPhase;
  readonly entrant: boolean;
  readonly section: string;
  /** Where Register goes and what it says (the page's own primary action). */
  readonly register?: { readonly label: string; readonly href: string };
}) {
  if (phase === "live") {
    if (entrant) {
      return (
        <FloatingAction
          className="live-fab"
          href={`/app/events/${event.slug}`}
          icon={<Icon name="lit-court" />}
          label="My court"
        />
      );
    }
    if (section === "players") return null;
    return (
      <FloatingAction
        className="live-fab"
        href={`/events/${event.slug}/players`}
        icon={<Icon name="search" />}
        label="Find a player"
      />
    );
  }
  if ((phase === "open" || phase === "waitlist") && register) {
    return (
      <FloatingAction
        className="live-fab"
        href={register.href}
        icon={<Icon name="plus" />}
        label={register.label}
      />
    );
  }
  return null;
}
