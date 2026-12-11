"use client";

/**
 * The partner board (`/app/partners`): players across Duna looking for a
 * tournament partner. Each post says the event, the division and its rules,
 * the Duna Rating range the player wants, and whether you fit. "Team up"
 * works like joining an open match: after one confirmation you take the
 * open place on a registered team (then pay your own spot, if the captain
 * didn't pay for the whole team), or register with a free agent as your
 * teammate. Your own posts can be taken down here.
 */
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  Notice,
  Rise,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  closePartnerPostAction,
  joinPartnerPostAction,
} from "@/app/(next)/(app)/app/partners/actions";
import { unwrap } from "../action-result";
import type { PartnerPost, PartnerPostJoin } from "../api-types";
import { OfflineNotice } from "../states";

export function rangeLabel(minimum?: number, maximum?: number): string {
  if (minimum !== undefined && maximum !== undefined)
    return `${minimum.toFixed(1)} to ${maximum.toFixed(1)}`;
  if (minimum !== undefined) return `${minimum.toFixed(1)} or higher`;
  if (maximum !== undefined) return `${maximum.toFixed(1)} or lower`;
  return "Any Duna Rating";
}

const GENDER: Record<string, string> = {
  mens: "Men",
  womens: "Women",
  coed: "Coed",
  open: "Open",
};

function divisionRules(division: PartnerPost["division"]): string {
  const age =
    division.ageMinimum !== undefined && division.ageMaximum !== undefined
      ? `Ages ${division.ageMinimum} to ${division.ageMaximum}`
      : division.ageMinimum !== undefined
        ? `Ages ${division.ageMinimum}+`
        : division.ageMaximum !== undefined
          ? `Ages ${division.ageMaximum} and under`
          : undefined;
  return [
    division.teamSize === 2 ? "Doubles" : `Teams of ${division.teamSize}`,
    division.gender ? (GENDER[division.gender] ?? division.gender) : undefined,
    age,
  ]
    .filter(Boolean)
    .join(" · ");
}

function when(post: PartnerPost, iso: string, withTime = false): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: post.event.timezone,
  }).format(new Date(iso));
}

export function PartnerBoard({
  posts: initial,
  emptyHint,
}: {
  readonly posts: readonly PartnerPost[];
  readonly emptyHint: string;
}) {
  const confirm = useConfirm();
  const router = useRouter();
  const [posts, setPosts] = useState(initial);
  const [done, setDone] = useState<{
    readonly post: PartnerPost;
    readonly result: PartnerPostJoin;
  }>();

  const teamUp = (post: PartnerPost) =>
    void confirm
      .run({
        tier: "confirm",
        title:
          post.kind === "team"
            ? `Join ${post.poster.displayName}’s team?`
            : `Team up with ${post.poster.displayName}?`,
        description:
          post.kind === "team"
            ? `${post.division.name} at ${post.event.title}, ${when(post, post.event.startsAt)}. You take the open place on their team now; your Duna profile is checked against the division’s rules. Paying your own spot comes next, if the captain didn’t pay for the whole team.`
            : `${post.division.name} at ${post.event.title}, ${when(post, post.event.startsAt)}. You register with ${post.poster.displayName} as your teammate, or invite them to your team if you already have one here. They accept as usual.`,
        verb: post.kind === "team" ? "Take the place" : "Team up",
        cancelLabel: "Not now",
        agentConfirm: `Teams up with ${post.poster.displayName} for ${post.division.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await joinPartnerPostAction({ postId: post.id, idempotencyKey }),
          ),
        success: (result) =>
          result.next === "register"
            ? "Next, register with them as your teammate"
            : result.next === "invited"
              ? `${post.poster.displayName} is invited to your team`
              : "You’re on the team",
        report: (error) =>
          report(error, { event: "web.partner_board.join_failed" }),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        const result = outcome.result;
        if (result.next === "register") {
          router.push(
            `/app/checkout/${result.eventSlug}?division=${result.divisionId}&partner=${result.postId}`,
          );
          return;
        }
        setDone({ post, result });
        setPosts((current) => current.filter((item) => item.id !== post.id));
      });

  const takeDown = (post: PartnerPost) =>
    void confirm
      .run({
        tier: "confirm",
        title: "Take your post down?",
        description: `Players stop seeing you on the partner board for ${post.division.name} at ${post.event.title}. Your registration doesn’t change.`,
        verb: "Take it down",
        cancelLabel: "Keep it up",
        agentConfirm: `Takes down the partner board post for ${post.division.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await closePartnerPostAction({ postId: post.id, idempotencyKey }),
          ),
        success: "Post taken down",
        report: (error) =>
          report(error, { event: "web.partner_board.close_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done")
          setPosts((current) => current.filter((item) => item.id !== post.id));
      });

  return (
    <div className="pp-stack">
      <OfflineNotice />
      {done ? (
        <Rise>
          <Notice
            title={
              done.result.next === "invited"
                ? `${done.post.poster.displayName} is invited`
                : done.result.next === "pay-or-done" && done.result.teamComplete
                  ? "Your team is complete"
                  : "You’re on the team"
            }
            tone="positive"
          >
            {done.result.next === "invited"
              ? "They get the team link in Duna. Your team stays pending until they accept and every spot is paid."
              : done.result.next === "pay-or-done" &&
                  done.result.paymentRequired
                ? "Pay for your spot to finish the entry. The team stays pending until every spot is paid, and it’s withdrawn and refunded if it isn’t complete when registration closes."
                : "Open the event for the schedule and updates."}
            <div className="pp-row-actions">
              {done.result.next === "pay-or-done" &&
              done.result.paymentRequired ? (
                <Button
                  href={`/app/checkout/${done.post.event.slug}?division=${done.post.division.id}&team=${done.result.claimToken}`}
                  size="sm"
                  variant="primary"
                >
                  Pay for my spot
                </Button>
              ) : null}
              <Button
                href={
                  done.result.next === "invited"
                    ? `/app/team/claim/${done.result.claimToken}`
                    : `/events/${done.post.event.slug}`
                }
                size="sm"
                variant="secondary"
              >
                {done.result.next === "invited"
                  ? "See your team"
                  : "View the event"}
              </Button>
            </div>
          </Notice>
        </Rise>
      ) : null}
      {posts.length === 0 ? (
        <EmptyState
          actions={
            <Button href="/events" variant="secondary">
              Browse events
            </Button>
          }
          description={emptyHint}
          icon="users"
          title="No one is looking here yet"
        />
      ) : (
        <ul className="pp-cards" aria-label="Players looking for a partner">
          {posts.map((post) => (
            <li key={post.id}>
              <Card className="pp-plan">
                <div className="pp-plan__top">
                  <Chip kind="taxonomy">
                    {post.kind === "team" ? "Registered" : "Free agent"}
                  </Chip>
                  {post.own ? (
                    <Chip kind="status" tone="info">
                      Your post
                    </Chip>
                  ) : (
                    <Chip
                      kind="status"
                      tone={post.fit.eligible ? "positive" : "neutral"}
                    >
                      {post.fit.eligible ? "You fit" : "Not a fit"}
                    </Chip>
                  )}
                  <span className="pp-plan__kind">{post.division.name}</span>
                </div>
                <div className="pp-plan__group">
                  <Avatar
                    name={post.poster.displayName}
                    size="sm"
                    src={post.poster.avatarUrl}
                  />
                  <p className="pp-plan__title">{post.poster.displayName}</p>
                  {post.poster.rating !== undefined ? (
                    <Chip kind="metric">
                      <span className="td-num">
                        {post.poster.rating.toFixed(1)}
                      </span>
                    </Chip>
                  ) : null}
                </div>
                {post.note ? <p className="td-body">“{post.note}”</p> : null}
                <p className="pp-plan__when">
                  {post.event.title} · {when(post, post.event.startsAt)}
                </p>
                <p className="pp-plan__where">
                  {[post.event.venueName, post.event.place]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <dl className="pp-plan__terms">
                  <div>
                    <dt>Looking for</dt>
                    <dd className="td-num">
                      {rangeLabel(post.ratingMinimum, post.ratingMaximum)}
                    </dd>
                  </div>
                  <div>
                    <dt>Division</dt>
                    <dd>{divisionRules(post.division)}</dd>
                  </div>
                  <div>
                    <dt>Until</dt>
                    <dd className="td-num">
                      {when(post, post.expiresAt, true)}, when registration
                      closes
                    </dd>
                  </div>
                </dl>
                {!post.own && !post.fit.eligible ? (
                  <p className="td-meta">{post.fit.reasons.join(". ")}.</p>
                ) : null}
                <div className="pp-row-actions">
                  {post.own ? (
                    <Button
                      onClick={() => takeDown(post)}
                      size="sm"
                      variant="secondary"
                    >
                      Take it down
                    </Button>
                  ) : (
                    <Button
                      disabled={!post.fit.eligible}
                      onClick={() => teamUp(post)}
                      size="sm"
                      variant="primary"
                    >
                      {post.kind === "team" ? "Take the open place" : "Team up"}
                    </Button>
                  )}
                  <Button
                    href={`/events/${post.event.slug}`}
                    size="sm"
                    variant="ghost"
                  >
                    The event
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {confirm.dialog}
    </div>
  );
}
