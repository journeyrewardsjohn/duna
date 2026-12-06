/**
 * A match's court and its join requests (`player.sharedBookings.match`):
 * the server's court line, whether the court is held, released, locked or
 * cancelled and until when, how many players it still needs, and the
 * auto-cancel time while the match is at risk; then the requests to join,
 * and the shared booking's state when the viewer is on it. A request that
 * sits in the match's own conversation is answered there, so here it is a
 * link to that conversation; one without a conversation is answered here.
 * Every word of the rule and every instant is the server's.
 */
import { formatVenueDateTime } from "@duna/core";
import { Icon } from "@duna/ui/icons";
import { Card } from "@duna/ui/tideline";
import { inDemoMatchConversation } from "../messages/demo-match-conversation";
import { JoinRequestCard, type MatchStatus } from "./join-requests";
import { RulesLink } from "./rules-dialog";
import { Countdown, SharedBookingCard } from "./shared-booking-card";
import {
  conversationHref,
  requestStateWords,
  type SharedBooking,
} from "./shared-model";
import "./shared.css";

type Court = NonNullable<MatchStatus["court"]>;

const COURT_STATE: Readonly<
  Record<
    Court["state"],
    {
      readonly label: string;
      readonly icon: "check" | "clock" | "close" | "info";
      readonly tone: "positive" | "attention" | "neutral";
    }
  >
> = {
  "not-held": { label: "No court held yet", icon: "info", tone: "neutral" },
  held: { label: "Court held", icon: "clock", tone: "attention" },
  released: { label: "Court released", icon: "info", tone: "neutral" },
  locked: { label: "Court locked in", icon: "check", tone: "positive" },
  cancelled: { label: "Cancelled", icon: "close", tone: "neutral" },
};

function CourtState({ court }: { readonly court: Court }) {
  const state = COURT_STATE[court.state];
  const atRisk =
    Boolean(court.cancelAt) &&
    court.state !== "locked" &&
    court.state !== "cancelled" &&
    court.playersNeeded > 0;
  return (
    <Card
      aria-label="This match’s court"
      className="sb-court"
      data-testid="match-court"
      role="group"
    >
      <div className="sb-card__top">
        <span className="sb-state" data-tone={state.tone}>
          <Icon name={state.icon} size="chip" />
          {state.label}
        </span>
        {court.courtName ? (
          <span className="sb-card__kind">{court.courtName}</span>
        ) : null}
      </div>
      <p className="sb-court__line" data-testid="match-court-line">
        {court.line}
      </p>
      <dl className="sb-court__facts">
        <div>
          <dt>Players</dt>
          <dd>
            {court.confirmedPlayers === 0
              ? `Nobody is in yet · ${court.requiredPlayers} needed`
              : `${court.confirmedPlayers} of ${court.requiredPlayers} confirmed${
                  court.playersNeeded > 0
                    ? ` · ${court.playersNeeded} more needed`
                    : ""
                }`}
          </dd>
        </div>
        {court.state === "held" && court.holdUntil ? (
          <div>
            <dt>Held until</dt>
            <dd>
              {formatVenueDateTime(new Date(court.holdUntil), court.timeZone)}
              {" · "}
              <Countdown until={court.holdUntil} />
            </dd>
          </div>
        ) : null}
        {atRisk && court.cancelAt ? (
          <div>
            <dt>Cancels itself at</dt>
            <dd>
              {formatVenueDateTime(new Date(court.cancelAt), court.timeZone)}
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="sb-actions">
        <RulesLink label="How open matches work" section="open-matches" />
      </div>
    </Card>
  );
}

export function MatchPanel({
  status,
  booking,
}: {
  readonly status: MatchStatus;
  /** The viewer's shared booking for this match's court, when they are on it. */
  readonly booking?: SharedBooking;
}) {
  const requests = status.joinRequests.map((request) =>
    inDemoMatchConversation(request),
  );
  if (!status.court && requests.length === 0 && !booking) return null;
  return (
    <section aria-label="Court and requests" className="sb-stack">
      {status.court ? <CourtState court={status.court} /> : null}
      {requests.length > 0 ? (
        <div className="sb-stack">
          <h2 className="sb-h2">
            Requests to join
            <span className="td-sr">, {requests.length}</span>
          </h2>
          <ul className="sb-list">
            {requests.map((request) => (
              <li key={request.id}>
                {request.conversationId && !request.viewerIsRequester ? (
                  <a
                    className="sb-update"
                    data-testid="join-request-link"
                    href={conversationHref(request.conversationId)}
                  >
                    <span className="sb-update__text">
                      <span className="sb-update__title">
                        {request.requester.displayName} asked to join
                      </span>
                      <span className="sb-update__body">
                        {request.status === "requested"
                          ? request.tally
                          : requestStateWords(request).label}
                        {request.mayDecide
                          ? " · Answer in the match conversation"
                          : " · In the match conversation"}
                      </span>
                    </span>
                    <Icon name="chevron-right" size="inline" />
                  </a>
                ) : (
                  <JoinRequestCard request={request} />
                )}
              </li>
            ))}
          </ul>
          <RulesLink label="How join requests work" section="join-requests" />
        </div>
      ) : null}
      {booking ? (
        <SharedBookingCard booking={booking} headingLevel={2} />
      ) : null}
    </section>
  );
}
