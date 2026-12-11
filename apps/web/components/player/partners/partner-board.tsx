"use client";

/**
 * The partner board (`/app/partners`): players across Duna looking for a
 * tournament partner. Each post says the event, the division and its rules,
 * the Duna Rating range the player wants, and whether you fit. "Team up"
 * works like joining an open match: after one confirmation you take the
 * open place on a registered team (then pay your own spot, if the captain
 * didn't pay for the whole team), or register with a free agent as your
 * teammate. Outside the Duna Rating range they want, or as an adult
 * answering a junior's post, you ask instead, with a short note, and the
 * poster (or the junior's parent or guardian) decides. A guardian looking
 * for their junior acts for them (`forPersonId`). Juniors are shown by first
 * name and last initial, without a photo. Your own posts can be taken down
 * here.
 */
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Card,
  Chip,
  EmptyState,
  Field,
  Notice,
  Rise,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  closePartnerPostAction,
  joinPartnerPostAction,
  requestPartnerPostAction,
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

const NOTE_MAX = 140;

function fitChip(post: PartnerPost): {
  readonly tone: "positive" | "neutral" | "info";
  readonly label: string;
} {
  if (post.fit.eligible)
    return {
      tone: "positive",
      label: post.request?.status === "approved" ? "Approved" : "You fit",
    };
  if (post.request?.status === "pending")
    return { tone: "info", label: "Asked" };
  if (post.request?.status === "declined")
    return { tone: "neutral", label: "Declined" };
  if (post.fit.canRequest) return { tone: "neutral", label: "Ask first" };
  return { tone: "neutral", label: "Not a fit" };
}

/** Who decides a request, in words. */
function decidesWords(post: PartnerPost): string {
  return post.fit.needs.includes("guardian")
    ? `${post.poster.displayName} is a junior, so their parent or guardian decides.`
    : `${post.poster.displayName} decides.`;
}

export function PartnerBoard({
  posts: initial,
  emptyHint,
  forPersonId,
  forName,
  viewerIsJunior = false,
}: {
  readonly posts: readonly PartnerPost[];
  readonly emptyHint: string;
  /** A junior the signed-in guardian is looking for. */
  readonly forPersonId?: string;
  readonly forName?: string;
  /** A junior's own account: a parent or guardian teams up for them. */
  readonly viewerIsJunior?: boolean;
}) {
  const confirm = useConfirm();
  const router = useRouter();
  const [posts, setPosts] = useState(initial);
  const [asking, setAsking] = useState<string>();
  const [note, setNote] = useState("");
  const subject = forPersonId ? { subjectPersonId: forPersonId } : {};
  const who = forName ?? "You";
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
            ? forName
              ? `Put ${forName} on ${post.poster.displayName}’s team?`
              : `Join ${post.poster.displayName}’s team?`
            : forName
              ? `Team ${forName} up with ${post.poster.displayName}?`
              : `Team up with ${post.poster.displayName}?`,
        description:
          post.kind === "team"
            ? `${post.division.name} at ${post.event.title}, ${when(post, post.event.startsAt)}. ${who} take${forName ? "s" : ""} the open place on their team now; the Duna profile is checked against the division’s rules. Paying the spot comes next, if the captain didn’t pay for the whole team.${forName ? " As their parent or guardian, this is your approval of the partner." : ""}`
            : `${post.division.name} at ${post.event.title}, ${when(post, post.event.startsAt)}. ${who} register${forName ? "s" : ""} with ${post.poster.displayName} as the teammate, or invite${forName ? "s" : ""} them to the team if there already is one here. They accept as usual.`,
        verb: post.kind === "team" ? "Take the place" : "Team up",
        cancelLabel: "Not now",
        agentConfirm: `Teams up with ${post.poster.displayName} for ${post.division.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await joinPartnerPostAction({
              postId: post.id,
              ...subject,
              idempotencyKey,
            }),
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
            `/app/checkout/${result.eventSlug}?division=${result.divisionId}&partner=${result.postId}${forPersonId ? `&for=${forPersonId}` : ""}`,
          );
          return;
        }
        setDone({ post, result });
        setPosts((current) => current.filter((item) => item.id !== post.id));
      });

  const askToTeamUp = (post: PartnerPost) =>
    void confirm
      .run({
        tier: "confirm",
        title: `Ask ${post.poster.displayName} to team up?`,
        description: `${post.division.name} at ${post.event.title}. ${decidesWords(post)} You’ll hear when they answer, and nothing is charged until you register or pay for the spot.`,
        verb: "Send request",
        cancelLabel: "Not now",
        agentConfirm: `Asks to team up with ${post.poster.displayName} for ${post.division.name}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await requestPartnerPostAction({
              postId: post.id,
              ...subject,
              ...(note.trim() ? { note: note.trim() } : {}),
              idempotencyKey,
            }),
          ),
        success: "Request sent",
        report: (error) =>
          report(error, { event: "web.partner_board.request_failed" }),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        const result = outcome.result;
        setAsking(undefined);
        setNote("");
        setPosts((current) =>
          current.map((item) =>
            item.id === post.id
              ? { ...item, request: { id: result.id, status: result.status } }
              : item,
          ),
        );
      });

  const takeDown = (post: PartnerPost) =>
    void confirm
      .run({
        tier: "confirm",
        title: "Take this post down?",
        description: `Players stop seeing this post on the partner board for ${post.division.name} at ${post.event.title}. The registration doesn’t change.`,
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
                  : forName
                    ? `${forName} is on the team`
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
                  href={`/app/checkout/${done.post.event.slug}?division=${done.post.division.id}&team=${done.result.claimToken}${forPersonId ? `&for=${forPersonId}` : ""}`}
                  size="sm"
                  variant="primary"
                >
                  {forName ? `Pay for ${forName}’s spot` : "Pay for my spot"}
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
                  {post.poster.junior ? (
                    <Chip kind="identity">Junior</Chip>
                  ) : null}
                  {post.own ? (
                    <Chip kind="status" tone="info">
                      {forName || post.poster.junior
                        ? "Your junior’s post"
                        : "Your post"}
                    </Chip>
                  ) : (
                    <Chip kind="status" tone={fitChip(post).tone}>
                      {fitChip(post).label}
                    </Chip>
                  )}
                  <span className="pp-plan__kind">{post.division.name}</span>
                </div>
                <div className="pp-plan__group">
                  <Avatar
                    name={post.poster.displayName}
                    size="sm"
                    src={post.poster.junior ? undefined : post.poster.avatarUrl}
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
                  <p className="td-meta">
                    {post.fit.reasons.join(". ")}.
                    {post.fit.canRequest && !post.request
                      ? ` You can ask to team up${post.fit.needs.includes("guardian") ? "" : `, and ${post.poster.displayName} decides`}.`
                      : ""}
                    {post.request?.status === "pending"
                      ? " You’ve asked. You’ll hear when they answer."
                      : ""}
                    {post.request?.status === "declined"
                      ? " They said no this time. Other players are looking below."
                      : ""}
                  </p>
                ) : null}
                {post.request?.status === "approved" && !post.own ? (
                  <p className="td-meta">
                    Your request was approved. Take the place before
                    registration closes.
                  </p>
                ) : null}
                {asking === post.id ? (
                  <Field
                    hint={`Up to ${NOTE_MAX} characters.`}
                    label={`A note to ${post.poster.junior ? "their parent or guardian" : post.poster.displayName}`}
                    optional
                  >
                    <Textarea
                      maxLength={NOTE_MAX}
                      onChange={(event) => setNote(event.currentTarget.value)}
                      rows={2}
                      value={note}
                    />
                  </Field>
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
                  ) : viewerIsJunior ? (
                    <p className="td-meta">
                      A parent or guardian teams up for you from their Duna
                      account.
                    </p>
                  ) : post.fit.eligible ? (
                    <Button
                      onClick={() => teamUp(post)}
                      size="sm"
                      variant="primary"
                    >
                      {post.kind === "team" ? "Take the open place" : "Team up"}
                    </Button>
                  ) : post.fit.canRequest && !post.request ? (
                    asking === post.id ? (
                      <>
                        <Button
                          onClick={() => askToTeamUp(post)}
                          size="sm"
                          variant="primary"
                        >
                          Send request
                        </Button>
                        <Button
                          onClick={() => setAsking(undefined)}
                          size="sm"
                          variant="ghost"
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        onClick={() => {
                          setNote("");
                          setAsking(post.id);
                        }}
                        size="sm"
                        variant="secondary"
                      >
                        Ask to team up
                      </Button>
                    )
                  ) : (
                    <Button disabled size="sm" variant="primary">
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
