import "@/components/player/player.css";
import "@/components/player/messages/messages.css";

import { Button, Card, Chip, Icon, Notice } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AppLink } from "@/components/app-shell/navigation";
import { getAppSession } from "@/components/app-shell/session";
import { ConnectionForm } from "@/components/player/messages/connection-form";
import {
  NotForThisAccount,
  OfflineNotice,
  ReadFailed,
} from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = { title: "Connect phone messaging" };

/**
 * Connect a phone (`/app/messages/connect`): text an existing club
 * conversation from the person's own phone. The server says whether phone
 * messaging is set up, whether this account may connect (adults only) and
 * what is connected now; the consent wording is kept word for word.
 */
export default async function ConnectPhonePage() {
  const session = await getAppSession();
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    try {
      const [status, inbox] = await Promise.all([
        caller.messaging.channelStatus(),
        caller.messaging.inbox({ asPrincipal: "user" }),
      ]);
      return { refused: false as const, status, inbox };
    } catch (error) {
      if ((error as { code?: unknown })?.code === "FORBIDDEN") {
        return { refused: true as const };
      }
      throw error;
    }
  }, "web.messages.connect.read_failed");

  const back = (
    <div>
      <AppLink className="ms-backlink" href="/app/messages">
        <Icon name="chevron-left" size="inline" />
        Back to messages
      </AppLink>
    </div>
  );
  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow ms-connect">
        {back}
        <h1 className="td-display pp-title">Connect your phone</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Phone messaging"
        />
      </div>
    );
  }
  if (loaded.value.refused) {
    return (
      <div className="pp pp--narrow ms-connect">
        <h1 className="td-display pp-title">Connect your phone</h1>
        <NotForThisAccount
          action={
            <Button href="/app/messages" variant="secondary">
              Back to messages
            </Button>
          }
          area="phone messaging"
          grantedBy="Duna Support"
        />
      </div>
    );
  }
  const { status, inbox } = loaded.value;
  const conversations = inbox.conversations.filter((conversation) =>
    conversation.participants.some(
      (participant) => participant.type === "organization",
    ),
  );
  return (
    <div className="pp pp--narrow ms-connect">
      {back}
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">Connect your phone</h1>
          <p className="td-lead">
            Text an existing club conversation from your phone. Your club,
            activity, and family permissions still apply.
          </p>
        </div>
      </header>
      <OfflineNotice />
      {session.actingFor ? (
        <Notice title="This is your own account" tone="info">
          A phone connects to your own messages, not{" "}
          {session.actingFor.firstName}
          ’s.
        </Notice>
      ) : null}

      {status.connections.length > 0 ? (
        <Card className="ms-connected" role="status">
          {status.connections.map((connection) => (
            <p className="ms-connected__row" key={connection.id}>
              <Chip kind="status" tone="positive">
                Connected
              </Chip>
              <span>
                <strong>Connected:</strong> phone ending{" "}
                <span className="td-num">{connection.phoneEnding}</span> ·{" "}
                {inbox.conversations.find(
                  (conversation) =>
                    conversation.id === connection.conversationId,
                )?.title ?? "Club conversation"}
              </span>
            </p>
          ))}
        </Card>
      ) : null}

      {!status.available ? (
        <Notice
          action={
            <Button href="/app/messages" size="sm" variant="secondary">
              Open messages
            </Button>
          }
          role="status"
          title="Phone messaging isn’t set up yet"
          tone="info"
        >
          Phone messaging is not available yet. You can keep messaging every
          club in Duna.
        </Notice>
      ) : !status.adult ? (
        <Notice
          action={
            <Button href="/app/messages" size="sm" variant="secondary">
              Open messages
            </Button>
          }
          title="For adult accounts"
          tone="info"
        >
          Phone connections are available to adult accounts. Parents and
          guardians can connect their own accounts.
        </Notice>
      ) : (
        <Card className="ms-connect__card">
          <p>
            Choose the conversation first, then verify your phone with a
            private, one-use code. Connecting does not send messages or enable
            marketing.
          </p>
          {conversations.length === 0 ? (
            <Notice
              action={
                <Button href="/app/discover" size="sm" variant="secondary">
                  Find clubs and games
                </Button>
              }
              tone="info"
            >
              Start a club conversation in Duna before connecting your phone.
            </Notice>
          ) : null}
          <ConnectionForm
            connected={status.connections.length > 0}
            conversations={conversations.map((conversation) => ({
              id: conversation.id,
              title: `${conversation.participants.find((participant) => participant.type === "organization")?.displayName} · ${conversation.title}`,
            }))}
          />
        </Card>
      )}
    </div>
  );
}
