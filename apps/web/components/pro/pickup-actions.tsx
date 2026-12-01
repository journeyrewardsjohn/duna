"use client";

import type { PickupManagementSummary } from "@duna/api";
import {
  pickupInviteActionLabel,
  pickupInviteExplanation,
  pickupInviteResult,
  type PersonSummary,
} from "@duna/core";
import {
  Avatar,
  Button,
  Checkbox,
  Field,
  Icon,
  Input,
  StatusChip,
  Textarea,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { type ReactNode, useState, useTransition } from "react";
import {
  searchTeammatesAction,
  startEventCheckoutAction,
} from "@/app/(next)/(app)/app/checkout/[slug]/actions";
import {
  cancelPickupAction,
  createPlayerEventNoteAction,
  invitePickupPlayersAction,
  leavePickupAction,
  reportPickupAttendanceAction,
  requestPickupJoinAction,
  reviewPickupJoinRequestAction,
} from "@/app/(next)/(site)/events/[slug]/pickup/actions";
import { LinkButton } from "@/components/site/link-button";
import Link from "@/components/site/site-link";

type PickupPlayerResult = {
  readonly person: PersonSummary;
  readonly eligible: boolean;
  readonly eligibilityReasons: readonly string[];
};

type Phase = "upcoming" | "live" | "completed" | "cancelled";

function Status({ children }: { readonly children: ReactNode }) {
  return (
    <p className="pro-pickup__status" role="status">
      {children}
    </p>
  );
}

/** A player's private note after the game, optionally shared with the host. */
function MatchNote({
  activityId,
  slug,
}: {
  readonly activityId: string;
  readonly slug: string;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [shared, setShared] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <section aria-labelledby="pickup-note" className="pro-pickup__block">
      <h2 className="site-h4" id="pickup-note">
        Your match note
      </h2>
      <p className="site-meta">
        Capture what you learned while it is fresh. Private unless you share it.
      </p>
      <Field label="Note">
        <Textarea
          maxLength={5000}
          onChange={(event) => setBody(event.target.value)}
          placeholder="What worked? What do you want to repeat next time?"
          value={body}
        />
      </Field>
      <Checkbox
        checked={shared}
        label="Share this note with the host"
        onCheckedChange={(value) => setShared(Boolean(value))}
      />
      <div className="site-actions">
        <Button
          disabled={!body.trim()}
          loading={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await createPlayerEventNoteAction({
                activityType: "pickup",
                activityId,
                body: body.trim(),
                visibility: shared ? "shared-with-host" : "private",
                slug,
                idempotencyKey: crypto.randomUUID(),
              });
              setMessage(
                result.ok ? "Saved to your match notes." : result.error,
              );
              if (result.ok) {
                setBody("");
                router.refresh();
              }
            })
          }
          variant="secondary"
        >
          Save note
        </Button>
      </div>
      {message ? <Status>{message}</Status> : null}
    </section>
  );
}

/** Find Duna players, then invite them or pay for their places. */
function PlayerAdder({
  pickupSessionId,
  slug,
  management,
  paidMatch,
}: {
  readonly pickupSessionId: string;
  readonly slug: string;
  readonly management: PickupManagementSummary;
  readonly paidMatch: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly PickupPlayerResult[]>([]);
  const [selected, setSelected] = useState<readonly PickupPlayerResult[]>([]);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");

  const search = () =>
    startTransition(async () => {
      const response = await searchTeammatesAction({
        query: query.trim() || undefined,
      });
      if (!response.ok) {
        setMessage(response.error);
        return;
      }
      setResults(response.results);
    });

  const invite = () =>
    startTransition(async () => {
      const response = await invitePickupPlayersAction({
        pickupSessionId,
        slug,
        personIds: selected.map(({ person }) => person.id),
        idempotencyKey: crypto.randomUUID(),
      });
      setMessage(
        response.ok
          ? pickupInviteResult({
              invitedCount: response.result.invitedPersonIds.length,
              alreadyActiveCount: response.result.alreadyActivePersonIds.length,
              paidMatch,
            })
          : response.error,
      );
      if (response.ok) setSelected([]);
    });

  const cover = () =>
    startTransition(async () => {
      const response = await startEventCheckoutAction({
        sessionId: pickupSessionId,
        slug,
        teamPaymentMode: "team",
        teamRoster: selected.map(({ person }) => ({
          personId: person.id,
          displayName: person.displayName,
        })),
        acceptedPolicyIds: [],
        readPolicyIds: [],
        isDunaPlus: false,
        idempotencyKey: crypto.randomUUID(),
      });
      if (!response.ok) {
        setMessage(response.error);
        return;
      }
      if (response.result.checkoutUrl) {
        window.location.assign(response.result.checkoutUrl);
        return;
      }
      setMessage(
        response.result.mode === "waitlist"
          ? "The game filled while you were choosing, so the waitlist applies."
          : `${selected.length} ${selected.length === 1 ? "place" : "places"} confirmed.`,
      );
      setSelected([]);
    });

  if (!management.canAddPlayers) return null;
  return (
    <section aria-label="Add players" className="pro-pickup__block">
      <Button
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        variant="secondary"
      >
        {open ? "Close the player search" : "Add players"}
      </Button>
      {open ? (
        <>
          <p className="site-meta td-num">
            {management.spotsRemaining} open of {management.capacity}
            {management.waitlistEnabled ? ", waitlist on" : ", waitlist off"}
          </p>
          <form
            className="pro-pickup__search"
            onSubmit={(event) => {
              event.preventDefault();
              search();
            }}
          >
            <Field label="Search Duna players">
              <Input
                onChange={(event) => setQuery(event.target.value)}
                value={query}
              />
            </Field>
            <Button loading={pending} type="submit" variant="secondary">
              Search
            </Button>
          </form>
          {results.length > 0 ? (
            <ul aria-label="Players found" className="pro-pickup__people">
              {results.map((result) => {
                const chosen = selected.some(
                  ({ person }) => person.id === result.person.id,
                );
                return (
                  <li key={result.person.id}>
                    <button
                      aria-pressed={chosen}
                      className="pro-pickup__person"
                      disabled={!result.eligible}
                      onClick={() =>
                        setSelected((current) =>
                          chosen
                            ? current.filter(
                                ({ person }) => person.id !== result.person.id,
                              )
                            : [...current, result],
                        )
                      }
                      type="button"
                    >
                      <Avatar
                        name={result.person.displayName}
                        size="sm"
                        src={result.person.avatarUrl}
                      />
                      <span>
                        <b>{result.person.displayName}</b>
                        <span className="site-meta td-num">
                          Sand Rating {result.person.rating.display.toFixed(2)}
                        </span>
                      </span>
                      {chosen ? <Icon name="check" size="control" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {selected.length > 0 ? (
            <>
              <p className="site-meta">{pickupInviteExplanation(paidMatch)}</p>
              <div className="site-actions">
                <Button loading={pending} onClick={invite} variant="secondary">
                  {pickupInviteActionLabel(selected.length)}
                </Button>
                {paidMatch ? (
                  <Button
                    disabled={
                      pending || selected.length > management.spotsRemaining
                    }
                    onClick={cover}
                    variant="secondary"
                  >
                    {`Pay and confirm ${selected.length}`}
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
          {message ? <Status>{message}</Status> : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * Joining or hosting a pickup game: ask to join, the host's requests,
 * adding players, attendance while live, edit and cancel, and the note
 * after the game. Every change goes through a server action; this part
 * only gathers the choice and says what happened.
 */
export function PickupActions({
  pickupSessionId,
  slug,
  approvalRequired,
  paidMatch,
  phase,
  management,
}: {
  readonly pickupSessionId: string;
  readonly slug: string;
  readonly approvalRequired: boolean;
  readonly paidMatch: boolean;
  readonly phase: Phase;
  readonly management?: PickupManagementSummary;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const run = (
    action: () => Promise<{ readonly ok: boolean; readonly error?: string }>,
    success: string,
  ) => {
    setMessage("");
    startTransition(async () => {
      const result = await action();
      setMessage(result.ok ? success : (result.error ?? "Try again."));
      if (result.ok) router.refresh();
    });
  };
  const checkout = `/app/checkout/${slug}`;

  if (phase === "cancelled") {
    return (
      <div className="pro-pickup">
        <StatusChip tone="warn">Cancelled</StatusChip>
        <p>
          <b>This pickup was cancelled.</b> Its roster and details stay here for
          reference.
        </p>
      </div>
    );
  }

  if (phase === "completed") {
    return (
      <div className="pro-pickup">
        <StatusChip tone="ok">Ended</StatusChip>
        <p>
          <b>This pickup has ended.</b> Review the result or any recordings from
          the game.
        </p>
        <div className="site-actions">
          <Link className="site-link" href="/app/matches">
            <span>Results</span>
            <Icon name="chevron-right" size="inline" />
          </Link>
          <Link className="site-link" href="/app/video">
            <span>Recordings</span>
            <Icon name="chevron-right" size="inline" />
          </Link>
        </div>
        {management?.isParticipant ? (
          <MatchNote activityId={pickupSessionId} slug={slug} />
        ) : null}
      </div>
    );
  }

  if (phase === "live" && management) {
    const absent = management.participants.filter(
      (participant) =>
        !participant.isHost && participant.status === "confirmed",
    );
    return (
      <div className="pro-pickup">
        <StatusChip tone="live">Live now</StatusChip>
        <p>
          <b>Keep the game moving.</b> Score it or record it with Duna. The host
          can replace a player who did not come before the final point.
        </p>
        <div className="site-actions">
          <LinkButton
            href={`/app/score?event=${encodeURIComponent(pickupSessionId)}`}
            variant="primary"
          >
            Keep score
          </LinkButton>
          <LinkButton
            href={`/app/video?event=${encodeURIComponent(pickupSessionId)}`}
            variant="secondary"
          >
            Record video
          </LinkButton>
        </div>
        {management.isHost ? (
          <>
            <PlayerAdder
              management={management}
              paidMatch={paidMatch}
              pickupSessionId={pickupSessionId}
              slug={slug}
            />
            {absent.length > 0 ? (
              <section aria-label="Attendance" className="pro-pickup__block">
                <h2 className="site-h4">Player missing?</h2>
                <div className="site-actions">
                  {absent.map((participant) => (
                    <Button
                      disabled={pending}
                      key={participant.id}
                      onClick={() =>
                        run(
                          () =>
                            reportPickupAttendanceAction({
                              pickupSessionId,
                              participantId: participant.id,
                              status: "no-show",
                              slug,
                              idempotencyKey: crypto.randomUUID(),
                            }),
                          `${participant.displayName} marked as not present.`,
                        )
                      }
                      variant="ghost"
                    >
                      {`Report ${participant.displayName} absent`}
                    </Button>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : null}
        {message ? <Status>{message}</Status> : null}
      </div>
    );
  }

  if (!management) {
    return approvalRequired ? (
      <div className="pro-pickup">
        <StatusChip tone="neutral">Host approval</StatusChip>
        <p>
          <b>The host approves each player.</b> Sign in to ask for a spot. You
          are not charged yet.
        </p>
        <div className="site-actions">
          <LinkButton
            arrow
            href={`/sign-in?returnTo=${encodeURIComponent(`/events/${slug}`)}`}
            variant="primary"
          >
            Sign in to ask
          </LinkButton>
        </div>
      </div>
    ) : (
      <div className="pro-pickup">
        <p>
          <b>Open to join.</b> Choose your place and pay at checkout.
        </p>
        <div className="site-actions">
          <LinkButton arrow href={checkout} variant="primary">
            Join this pickup
          </LinkButton>
        </div>
      </div>
    );
  }

  if (management.isHost) {
    return (
      <div className="pro-pickup">
        <StatusChip tone="ok">You’re hosting</StatusChip>
        <p>
          <b>
            {management.requests.length > 0
              ? `${management.requests.length} waiting for your review.`
              : "Your pickup is open."}
          </b>
        </p>
        {management.requests.length > 0 ? (
          <ul aria-label="Requests to join" className="pub-rows">
            {management.requests.map((request) => (
              <li className="pub-row pro-pickup__request" key={request.id}>
                <span className="pro-pickup__who">
                  <Avatar
                    name={request.displayName}
                    size="sm"
                    src={request.avatarUrl}
                  />
                  <span className="pub-row__main">
                    <b>{request.displayName}</b>
                    <span className="site-meta">
                      {request.note || "Asked to join your game"}
                    </span>
                  </span>
                </span>
                <span className="pub-row__end">
                  <Button
                    aria-label={`Approve ${request.displayName}`}
                    disabled={pending}
                    onClick={() =>
                      run(
                        () =>
                          reviewPickupJoinRequestAction({
                            requestId: request.id,
                            decision: "approved",
                            slug,
                            idempotencyKey: crypto.randomUUID(),
                          }),
                        `${request.displayName} can now finish booking.`,
                      )
                    }
                    size="sm"
                    variant="secondary"
                  >
                    Approve
                  </Button>
                  <Button
                    aria-label={`Decline ${request.displayName}`}
                    disabled={pending}
                    onClick={() =>
                      run(
                        () =>
                          reviewPickupJoinRequestAction({
                            requestId: request.id,
                            decision: "rejected",
                            slug,
                            idempotencyKey: crypto.randomUUID(),
                          }),
                        "Request declined.",
                      )
                    }
                    size="sm"
                    variant="ghost"
                  >
                    Decline
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {management.canEdit ? (
          <div className="site-actions">
            <Link
              className="site-link"
              href={`/app/pickup/${encodeURIComponent(slug)}/edit`}
            >
              <span>Edit pickup</span>
              <Icon name="chevron-right" size="inline" />
            </Link>
          </div>
        ) : null}
        <PlayerAdder
          management={management}
          paidMatch={paidMatch}
          pickupSessionId={pickupSessionId}
          slug={slug}
        />
        {management.canCancel ? (
          <div className="site-actions">
            <Button
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    cancelPickupAction({
                      pickupSessionId,
                      slug,
                      idempotencyKey: crypto.randomUUID(),
                    }),
                  "Pickup cancelled.",
                )
              }
              variant="danger"
            >
              Cancel pickup
            </Button>
          </div>
        ) : (
          <p className="site-meta">
            Once another player joins, the host can remove themself but cannot
            cancel the game for everyone.
          </p>
        )}
        {management.canLeave && !management.canCancel ? (
          <div className="site-actions">
            <Button
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    leavePickupAction({
                      pickupSessionId,
                      slug,
                      idempotencyKey: crypto.randomUUID(),
                    }),
                  "You removed yourself from the player list.",
                )
              }
              variant="danger"
            >
              Remove myself
            </Button>
          </div>
        ) : null}
        {message ? <Status>{message}</Status> : null}
      </div>
    );
  }

  if (management.canLeave) {
    return (
      <div className="pro-pickup">
        <StatusChip tone="ok">You’re in</StatusChip>
        <PlayerAdder
          management={management}
          paidMatch={paidMatch}
          pickupSessionId={pickupSessionId}
          slug={slug}
        />
        <div className="site-actions">
          <Button
            disabled={pending}
            onClick={() =>
              run(
                () =>
                  leavePickupAction({
                    pickupSessionId,
                    slug,
                    idempotencyKey: crypto.randomUUID(),
                  }),
                "You left this pickup.",
              )
            }
            variant="danger"
          >
            Remove my spot
          </Button>
        </div>
        {message ? <Status>{message}</Status> : null}
      </div>
    );
  }

  if (management.ownRequestStatus === "approved") {
    return (
      <div className="pro-pickup">
        <StatusChip tone="ok">Approved</StatusChip>
        <p>
          <b>You’re approved.</b> Finish booking to confirm your spot.
        </p>
        <div className="site-actions">
          <LinkButton arrow href={checkout} variant="primary">
            Finish booking
          </LinkButton>
        </div>
      </div>
    );
  }

  if (management.ownRequestStatus === "requested") {
    return (
      <div className="pro-pickup">
        <StatusChip tone="neutral">Request sent</StatusChip>
        <p>
          <b>Your request is with the host.</b> You can book once they approve
          you.
        </p>
      </div>
    );
  }

  if (!approvalRequired) {
    return (
      <div className="pro-pickup">
        <div className="site-actions">
          <LinkButton arrow href={checkout} variant="primary">
            Join this pickup
          </LinkButton>
        </div>
      </div>
    );
  }

  return (
    <div className="pro-pickup">
      <p>
        <b>Ask the host for a spot.</b> No charge is attempted until you are
        approved.
      </p>
      <Field label="Note to the host" optional>
        <Textarea
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          value={note}
        />
      </Field>
      <div className="site-actions">
        <Button
          loading={pending}
          onClick={() =>
            run(
              () =>
                requestPickupJoinAction({
                  pickupSessionId,
                  slug,
                  note: note.trim() || undefined,
                  idempotencyKey: crypto.randomUUID(),
                }),
              "Request sent to the host.",
            )
          }
          variant="primary"
        >
          Ask to join
        </Button>
      </div>
      {message ? <Status>{message}</Status> : null}
    </div>
  );
}
