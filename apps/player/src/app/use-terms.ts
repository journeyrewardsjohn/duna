/**
 * Whether this player still has to agree to the current terms
 * (`player.legal.terms`). Asked once as the app opens. If the answer comes
 * after the app is open, or can't be read (offline), the player is asked the
 * next time they open it, so a match in play is never interrupted.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { createDunaApiClient } from "../../mobile-api";

type Client = ReturnType<typeof createDunaApiClient>;

export function useTerms({
  client,
  enabled,
  opened,
}: {
  readonly client: Client;
  /** Signed in. */
  readonly enabled: boolean;
  /** The player is past the opening screens. */
  readonly opened: boolean;
}) {
  const [pendingVersion, setPendingVersion] = useState<string>();
  const [passed, setPassed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Read through a ref: a refreshed session makes a new client, and must not
  // ask again while the app is open.
  const clientRef = useRef(client);
  useEffect(() => {
    clientRef.current = client;
  }, [client]);

  useEffect(() => {
    setPendingVersion(undefined);
    setPassed(false);
    setError(undefined);
    if (!enabled) return;
    let active = true;
    void clientRef.current.player.legal.terms
      .query()
      .then((terms) => {
        if (active && !terms.accepted) setPendingVersion(terms.version);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled]);

  // The app opened with nothing to ask: don't ask until it opens again.
  useEffect(() => {
    if (opened && !pendingVersion) setPassed(true);
  }, [opened, pendingVersion]);

  const agree = useCallback(async () => {
    if (!pendingVersion) return;
    setBusy(true);
    setError(undefined);
    try {
      await clientRef.current.player.legal.acceptTerms.mutate({
        version: pendingVersion,
        surface: "player-app",
      });
      setPassed(true);
    } catch {
      setError(
        "Your answer wasn’t saved. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }, [pendingVersion]);

  return { needed: Boolean(pendingVersion) && !passed, busy, error, agree };
}
