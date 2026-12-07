"use client";

/**
 * Keeps Messages current: the cursor sync wakes the page when something new
 * arrives (and every 15 s as a fallback), and the page re-reads the inbox
 * and the open conversation from the server. Nothing runs while the tab is
 * hidden; coming back to it syncs at once.
 */
import { createCursorSyncEngine } from "@duna/messaging-client/delivery";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import { useAppShell } from "@/components/app-shell/shell-context";

export function MessagingLiveRefresh({
  conversationId,
}: {
  readonly conversationId?: string;
}) {
  const router = useRouter();
  // Viewing as a demo member: HQ's preview refresh keeps the page current,
  // and the messaging routes are refused for a view-as browser.
  const viewingAs = Boolean(useAppShell().session.viewAs);

  useEffect(() => {
    if (viewingAs) return;
    let disposed = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (disposed || document.visibilityState === "hidden") return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        startTransition(() => router.refresh());
      }, 250);
    };
    const engine = createCursorSyncEngine({
      baseUrl: "/api/messaging",
      pollIntervalMs: 15_000,
    });
    const unsubscribe = engine.onWakeUp(refresh);
    engine.connect();
    if (conversationId) {
      void engine.syncConversation(conversationId).catch(() => undefined);
    }
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      void engine.syncAll().catch(() => undefined);
      if (conversationId) {
        void engine.syncConversation(conversationId).catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
      engine.disconnect();
      if (refreshTimer) clearTimeout(refreshTimer);
    };
  }, [conversationId, router, viewingAs]);

  return null;
}
