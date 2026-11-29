/**
 * The inbox Connect summarises (M-P7): the same `messaging.inbox` read the
 * shell already makes for the unread badge, read again when that count
 * changes, when the runtime syncs, and on pull to refresh. Preview builds
 * read the same labelled preview threads Messages shows. A failure carries
 * its reference; offline says offline. Logs carry no names or bodies.
 */
import type { MessagingPrincipal } from "@duna/messaging-client";
import { report } from "@duna/observability";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { previewInbox } from "../messages/preview-fixtures";
import type { InboxState } from "./connect-model";

export function useConnectInbox(unreadHint: number): {
  readonly me: MessagingPrincipal;
  readonly inbox: InboxState;
  readonly reload: () => Promise<void>;
} {
  const { client, dashboard, isOffline, lastSuccessfulSyncAt, mode } =
    usePlayerRuntime();
  const live = mode === "live" && Boolean(client);
  const player = dashboard?.player;
  const me = useMemo<MessagingPrincipal>(
    () => ({
      type: "user",
      id: player?.id ?? "10000000-0000-4000-8000-000000000010",
      displayName: player?.displayName ?? "You",
      ...(player?.avatarUrl ? { avatarUrl: player.avatarUrl } : {}),
    }),
    [player?.avatarUrl, player?.displayName, player?.id],
  );
  const [inbox, setInbox] = useState<InboxState>({ state: "loading" });

  const reload = useCallback(async () => {
    if (!live || !client) {
      const preview = previewInbox(me);
      setInbox({
        state: "ok",
        conversations: preview.conversations,
        totalUnread: preview.totalUnread,
      });
      return;
    }
    if (isOffline) {
      setInbox({ state: "offline" });
      return;
    }
    try {
      const next = await client.messaging.inbox.query({ asPrincipal: "user" });
      setInbox({
        state: "ok",
        conversations: next.conversations,
        totalUnread: next.totalUnread,
      });
    } catch (error) {
      setInbox({
        state: "error",
        reference: report(error, { event: "player.connect.inbox_failed" }),
      });
    }
  }, [client, isOffline, live, me]);

  useEffect(() => {
    void reload();
  }, [reload, unreadHint, lastSuccessfulSyncAt]);

  return { me, inbox, reload };
}
