"use client";

/**
 * `useProIdentityCheck({ claimId, newTab })`: the ID check on a professional
 * profile claim, for any web surface (the onboarding "Verify it's you" step
 * uses it with `newTab`). `start()` opens Stripe's hosted check; Stripe
 * returns to `/identity-check/return`, which lands on `/app/identity-check`.
 * The hook reads the status when it mounts, when the tab becomes visible
 * again, and every few seconds while a check is in progress.
 */
import type { ProfileClaimIdentityView } from "@duna/api";
import { useCallback, useEffect, useState } from "react";
import {
  identityCheckStatusAction,
  sendWithoutVerifyingAction,
  startIdentityCheckAction,
} from "@/app/(next)/(app)/app/identity-check/actions";

export type ProIdentityStatus = ProfileClaimIdentityView["status"];

export const PRO_IDENTITY_WHY =
  "Pro profiles need a quick ID check. Stripe checks your ID and a selfie; Duna only receives your verified name and date of birth.";

export interface ProIdentityCheck {
  /** Undefined until the first read. */
  readonly view?: ProfileClaimIdentityView;
  readonly status: ProIdentityStatus;
  readonly busy: boolean;
  readonly error?: string;
  /** Opens the Stripe-hosted check (document and selfie). */
  readonly start: () => Promise<void>;
  /** Sends the claim to review marked unverified; true when it went. */
  readonly sendWithoutVerifying: () => Promise<boolean>;
  readonly refresh: () => Promise<void>;
}

const POLL_MS = 4_000;

export function useProIdentityCheck({
  claimId,
  newTab = false,
}: {
  readonly claimId: string;
  /**
   * Open the hosted check in a new tab so this page (the onboarding) stays
   * where it is; the result is read when the player comes back to it.
   */
  readonly newTab?: boolean;
}): ProIdentityCheck {
  const [view, setView] = useState<ProfileClaimIdentityView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const refresh = useCallback(async () => {
    const answer = await identityCheckStatusAction(claimId);
    if (answer.ok) {
      setView(answer.value);
      setError(undefined);
    } else {
      setError(answer.message);
    }
  }, [claimId]);

  useEffect(() => {
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const inProgress = view?.status === "in-progress";
  useEffect(() => {
    if (!inProgress) return;
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [inProgress, refresh]);

  const start = useCallback(async () => {
    setBusy(true);
    setError(undefined);
    // Opened inside the click, before the await, so browsers don't block it.
    const tab = newTab ? window.open("", "_blank") : null;
    const answer = await startIdentityCheckAction(claimId);
    if (!answer.ok) {
      tab?.close();
      setError(answer.message);
      setBusy(false);
      return;
    }
    if (answer.value.url) {
      if (tab) {
        tab.opener = null;
        tab.location.href = answer.value.url;
        setBusy(false);
        await refresh();
      } else {
        window.location.assign(answer.value.url);
      }
      return;
    }
    tab?.close();
    setBusy(false);
    await refresh();
  }, [claimId, newTab, refresh]);

  const sendWithoutVerifying = useCallback(async () => {
    setBusy(true);
    setError(undefined);
    const answer = await sendWithoutVerifyingAction(claimId);
    if (answer.ok) setView(answer.value);
    else setError(answer.message);
    setBusy(false);
    return answer.ok;
  }, [claimId]);

  return {
    ...(view ? { view } : {}),
    status: view?.status ?? "not-started",
    busy,
    ...(error ? { error } : {}),
    start,
    sendWithoutVerifying,
    refresh,
  };
}
