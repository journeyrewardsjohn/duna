import "@/components/player/player.css";
import "@/components/player/messages/messages.css";

import type { ConversationSummary } from "@duna/messaging-client";
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Icon,
  Notice,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { Fragment } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { getAppSession } from "@/components/app-shell/session";
import { ClubContactForm } from "@/components/player/messages/club-contact-form";
import { Composer } from "@/components/player/messages/composer";
import {
  demoMatchConversation,
  demoMatchConversationOn,
  inDemoMatchConversation,
} from "@/components/player/messages/demo-match-conversation";
import { MessagingLiveRefresh } from "@/components/player/messages/live-refresh";
import { NewConversationForm } from "@/components/player/messages/new-conversation-form";
import { ThreadMessage } from "@/components/player/messages/thread";
import {
  BlockButton,
  SupportButton,
} from "@/components/player/messages/thread-actions";
import { NewestInView } from "@/components/player/messages/thread-client";
import { JoinRequestCard } from "@/components/player/shared/join-requests";
import { RulesLink } from "@/components/player/shared/rules-dialog";
import {
  anchorRequests,
  matchConversationSessionId,
  type JoinRequest,
} from "@/components/player/shared/shared-model";
import {
  NotForThisAccount,
  OfflineNotice,
  ReadFailed,
} from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = { title: "Messages" };

function relativeTime(value: string): string {
  const difference = Date.now() - new Date(value).getTime();
  if (difference < 60 * 60 * 1_000)
    return `${Math.max(1, Math.floor(difference / 60_000))}m`;
  if (difference < 24 * 60 * 60 * 1_000)
    return `${Math.floor(difference / (60 * 60 * 1_000))}h`;
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function ConversationMark({
  conversation,
}: {
  readonly conversation: ConversationSummary;
}) {
  if (conversation.type === "support" || conversation.type === "event") {
    return (
      <span aria-hidden="true" className="ms-mark">
        <Icon name={conversation.type === "support" ? "message" : "users"} />
      </span>
    );
  }
  return <Avatar decorative name={conversation.title} />;
}

/** The request cards that sit at one place in a match's conversation. */
function RequestCards({
  requests,
}: {
  readonly requests: readonly JoinRequest[];
}) {
  if (requests.length === 0) return null;
  return (
    <ul className="sb-list ms-requests">
      {requests.map((request) => (
        <li key={request.id}>
          <JoinRequestCard request={request} />
        </li>
      ))}
    </ul>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * Messages (`/app/messages`): the inbox beside the open conversation from
 * 1,024 px, one pane at a time on a phone with one way back to the inbox.
 * `?thread=` opens a conversation, `?compose=new` starts one, `?club=<slug>`
 * writes to a club. The server decides what is in the inbox and what the
 * person may post; the shell's top bar carries the unread count. A match's
 * own conversation also carries its requests to join, each a card after the
 * message that announced it.
 */
export default async function MessagesPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly thread?: string | string[];
    readonly compose?: string | string[];
    readonly club?: string | string[];
    readonly failed?: string | string[];
  }>;
}) {
  const [params, session] = await Promise.all([searchParams, getAppSession()]);
  const thread = first(params.thread);
  const club = first(params.club);
  const composing = first(params.compose) === "new";
  const failed = first(params.failed);

  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    try {
      const [inbox, composeOptions, clubContact] = await Promise.all([
        caller.messaging.inbox({ asPrincipal: "user" }),
        caller.messaging.composeOptions(),
        club
          ? caller.messaging.clubContact({ club }).catch(() => null)
          : Promise.resolve(undefined),
      ]);
      // Demo mode has no match conversation of its own: a sample one.
      const demoMatch = demoMatchConversationOn()
        ? demoMatchConversation(inbox.principal, new Date())
        : undefined;
      const conversations = demoMatch
        ? [demoMatch.summary, ...inbox.conversations]
        : inbox.conversations;
      const selected =
        !club && !composing && thread
          ? conversations.find((conversation) => conversation.id === thread)
          : undefined;
      const detail = !selected
        ? undefined
        : selected.id === demoMatch?.summary.id
          ? demoMatch.detail
          : await caller.messaging.conversation({
              conversationId: selected.id,
              asPrincipal: "user",
            });
      // A match's conversation carries its requests to join: a part that
      // can fail alone.
      const matchSessionId = matchConversationSessionId(
        detail?.conversation.context,
      );
      const matchRequests = matchSessionId
        ? await caller.player.sharedBookings
            .match({ pickupSessionId: matchSessionId })
            .then((status) =>
              status.joinRequests.map((request) =>
                inDemoMatchConversation(request),
              ),
            )
            .catch((): readonly JoinRequest[] => [])
        : [];
      return {
        refused: false as const,
        inbox,
        conversations,
        composeOptions,
        clubContact,
        selected,
        detail,
        sample: Boolean(detail && selected?.id === demoMatch?.summary.id),
        matchSessionId,
        matchRequests,
      };
    } catch (error) {
      if ((error as { code?: unknown })?.code === "FORBIDDEN") {
        return { refused: true as const };
      }
      throw error;
    }
  }, "web.messages.read.failed");

  if (!loaded.ok) {
    return (
      <div className="pp ms">
        <h1 className="td-display pp-title">Messages</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Your messages"
        />
      </div>
    );
  }
  if (loaded.value.refused) {
    return (
      <div className="pp ms">
        <h1 className="td-display pp-title">Messages</h1>
        <NotForThisAccount area="Messages" grantedBy="Duna Support" />
      </div>
    );
  }

  const {
    inbox,
    conversations,
    composeOptions,
    clubContact,
    selected,
    detail,
    sample,
    matchSessionId,
    matchRequests,
  } = loaded.value;
  const anchored = detail
    ? anchorRequests(
        matchRequests,
        detail.conversation.id,
        detail.messages.map((message) => message.id),
      )
    : undefined;
  const support = inbox.conversations.find((item) => item.type === "support");
  const blockTarget = detail?.participants.find(
    (participant) =>
      participant.principal.id !== inbox.principal.id &&
      participant.principal.type !== "agent",
  )?.principal;
  const pane =
    club !== undefined || composing || detail !== undefined ? "thread" : "list";
  const missingThread = Boolean(thread) && !club && !composing && !selected;
  const sendId = crypto.randomUUID();
  const responseId = crypto.randomUUID();
  const backToInbox = (
    <AppLink className="ms-back" href="/app/messages">
      <Icon name="chevron-left" />
      Inbox
    </AppLink>
  );

  return (
    <div className="pp ms" data-pane={pane}>
      <MessagingLiveRefresh
        conversationId={sample ? undefined : detail?.conversation.id}
      />
      <header className="pp-head ms-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">Messages</h1>
          <p className="td-lead">
            Event updates, group conversations, and Duna Support in one place.
          </p>
          <p className="ms-trustline td-meta">
            <Icon name="verified" size="inline" />
            <span>
              Relationship protected · No unsolicited organization marketing ·{" "}
              <AppLink className="ms-link" href="/app/messages/connect">
                Connect your phone
              </AppLink>
            </span>
          </p>
        </div>
        {composing || club !== undefined ? null : (
          <div className="pp-head__actions">
            <Button
              href="/app/messages?compose=new"
              icon={<Icon name="plus" />}
              variant="secondary"
            >
              New conversation
            </Button>
          </div>
        )}
      </header>

      <OfflineNotice />
      {session.actingFor ? (
        <Notice title="This is your own inbox" tone="info">
          You’re acting for {session.actingFor.firstName}, and messages stay
          with the signed-in adult. Duna adds verified guardians and safety
          screening whenever a minor is included.
        </Notice>
      ) : null}
      {failed ? (
        <Notice role="alert" title="That didn’t go through" tone="danger">
          Nothing was sent or changed. Try again.
          {failed === "refused" ? null : (
            <span className="ms-reference"> Reference: {failed}</span>
          )}
        </Notice>
      ) : null}
      {missingThread ? (
        <Notice role="status" tone="warning">
          That conversation isn’t in your inbox any more. Choose another one.
        </Notice>
      ) : null}

      <div className="ms-panes">
        <section aria-labelledby="ms-inbox" className="ms-list">
          <div className="ms-list__head">
            <h2 className="pp-h2" id="ms-inbox">
              Inbox
            </h2>
            {inbox.totalUnread > 0 ? (
              <Badge label="unread">{inbox.totalUnread}</Badge>
            ) : null}
          </div>
          {conversations.length > 0 ? (
            <nav aria-label="Message conversations">
              <ul className="ms-threads">
                {conversations.map((conversation) => (
                  <li key={conversation.id}>
                    <AppLink
                      aria-current={
                        conversation.id === selected?.id ? "page" : undefined
                      }
                      className="ms-thread"
                      href={`/app/messages?thread=${conversation.id}`}
                    >
                      <ConversationMark conversation={conversation} />
                      <span className="ms-thread__text">
                        <b>{conversation.title}</b>
                        <span className="td-meta">
                          {conversation.lastMessage?.body ??
                            "Conversation ready"}
                        </span>
                      </span>
                      <span className="ms-thread__side">
                        <time
                          className="td-meta td-num"
                          dateTime={conversation.updatedAt}
                        >
                          {relativeTime(conversation.updatedAt)}
                        </time>
                        {conversation.unreadCount > 0 ? (
                          <Badge label="unread">
                            {conversation.unreadCount}
                          </Badge>
                        ) : null}
                      </span>
                    </AppLink>
                  </li>
                ))}
              </ul>
            </nav>
          ) : (
            <EmptyState
              actions={
                <Button href="/app/discover" variant="primary">
                  Find a game
                </Button>
              }
              description="Join an event, lesson, league, or rental to start a conversation."
              icon="message"
              title="Your messages will appear here."
            />
          )}
          <div className="ms-list__foot">
            {support ? (
              <Button
                block
                href={`/app/messages?thread=${support.id}`}
                icon={<Icon name="message" />}
                variant="secondary"
              >
                Ask Duna Support
              </Button>
            ) : (
              <SupportButton />
            )}
          </div>
        </section>

        <section aria-labelledby="ms-open" className="ms-open">
          {club !== undefined ? (
            <>
              <header className="ms-open__head">
                {backToInbox}
                <div className="ms-open__title">
                  <h2 className="pp-h2" id="ms-open">
                    {clubContact
                      ? `Contact ${clubContact.name}`
                      : "Club contact unavailable"}
                  </h2>
                  <p className="td-meta">
                    Your message stays with the club you choose.
                  </p>
                </div>
              </header>
              {clubContact ? (
                <ClubContactForm
                  clientMessageId={sendId}
                  club={clubContact.slug}
                  name={clubContact.name}
                />
              ) : (
                <EmptyState
                  actions={
                    <Button href="/app/messages" variant="secondary">
                      Return to messages
                    </Button>
                  }
                  description="This club has not published a contact page, or is no longer available."
                  icon="info"
                  title="No message has been sent"
                />
              )}
            </>
          ) : composing ? (
            <>
              <header className="ms-open__head">
                {backToInbox}
                <div className="ms-open__title">
                  <h2 className="pp-h2" id="ms-open">
                    New conversation
                  </h2>
                  <p className="td-meta">
                    Mutual follows or your Pro followers
                  </p>
                </div>
              </header>
              <NewConversationForm
                fallbackMessageId={sendId}
                options={composeOptions}
              />
            </>
          ) : detail ? (
            <>
              <header className="ms-open__head">
                {backToInbox}
                <ConversationMark conversation={detail.conversation} />
                <div className="ms-open__title">
                  <h2 className="pp-h2" id="ms-open">
                    {detail.conversation.title}
                  </h2>
                  <p className="td-meta">
                    <span className="td-num">{detail.participants.length}</span>{" "}
                    people
                    {detail.conversation.context
                      ? ` · ${detail.conversation.context.label}`
                      : ""}
                  </p>
                </div>
              </header>
              <details className="ms-about">
                <summary>About this conversation</summary>
                <div className="ms-about__body">
                  <p>
                    {detail.conversation.type === "support"
                      ? "Duna Support can understand your account context without asking you to repeat it."
                      : "This conversation stays tied to the Duna activity that brought everyone together."}
                  </p>
                  <dl className="ms-facts">
                    <div>
                      <dt>People</dt>
                      <dd className="td-num">{detail.participants.length}</dd>
                    </div>
                    <div>
                      <dt>Posting</dt>
                      <dd>
                        {detail.conversation.announcementOnly
                          ? "Updates only"
                          : "Group"}
                      </dd>
                    </div>
                    <div>
                      <dt>Safety</dt>
                      <dd>
                        {detail.conversation.safety.screeningRequired
                          ? "Screened"
                          : "Protected"}
                      </dd>
                    </div>
                  </dl>
                  <div className="pp-row-actions">
                    {detail.conversation.context ? (
                      <Button
                        href={
                          matchSessionId
                            ? `/events/pickup-${matchSessionId}`
                            : "/app/play"
                        }
                        iconEnd={<Icon name="chevron-right" />}
                        size="sm"
                        variant="secondary"
                      >
                        View details
                      </Button>
                    ) : null}
                    {blockTarget &&
                    blockTarget.type !== "agent" &&
                    detail.permissions.canBlock ? (
                      <BlockButton
                        conversationId={detail.conversation.id}
                        displayName={blockTarget.displayName}
                        principalId={blockTarget.id}
                        principalType={blockTarget.type}
                      />
                    ) : null}
                  </div>
                </div>
              </details>
              {detail.conversation.safety.minorPresent ? (
                <Notice tone="info">
                  Messages are safety-screened and visible to verified parents
                  or guardians.
                </Notice>
              ) : null}
              <NewestInView
                label={`Messages in ${detail.conversation.title}`}
                newest={detail.messages[detail.messages.length - 1]?.id}
              >
                {detail.messages.length > 0 ? (
                  detail.messages.map((message) => (
                    <Fragment key={message.id}>
                      <ThreadMessage
                        message={message}
                        mine={message.sender.id === inbox.principal.id}
                      />
                      <RequestCards
                        requests={anchored?.after.get(message.id) ?? []}
                      />
                    </Fragment>
                  ))
                ) : (
                  <p className="ms-messages__empty td-meta">
                    {detail.permissions.canPost
                      ? "No messages yet. Write the first one below."
                      : "No messages yet."}
                  </p>
                )}
                <RequestCards requests={anchored?.atEnd ?? []} />
              </NewestInView>
              {matchRequests.length > 0 ? (
                <RulesLink
                  label="How join requests work"
                  section="join-requests"
                />
              ) : null}
              {detail.permissions.canPost ? (
                <Composer
                  conversationId={detail.conversation.id}
                  fallbackMessageId={sendId}
                  fallbackResponseId={responseId}
                  support={detail.conversation.type === "support"}
                />
              ) : (
                <p className="ms-readonly">
                  <Icon name="key" size="inline" />
                  <span>
                    This conversation is read-only.
                    {detail.permissions.reason
                      ? ` ${detail.permissions.reason}`
                      : ""}
                  </span>
                </p>
              )}
            </>
          ) : (
            <div className="ms-open__none">
              <h2 className="td-sr" id="ms-open">
                Conversation
              </h2>
              <EmptyState
                description="Choose a conversation from your inbox, or start a new one."
                icon="message"
                title="No conversation open"
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
