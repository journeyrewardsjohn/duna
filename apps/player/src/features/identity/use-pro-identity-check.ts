/**
 * `useProIdentityCheck({ claimId, client })`: the ID check on a professional
 * profile claim, for the onboarding "Verify it's you" step (or any screen).
 *
 * `start()` opens Stripe's hosted check (document and live selfie) in the
 * in-app browser. Stripe returns to duna.coach, which hands back to
 * `duna://identity-check` and closes the browser; closing it by hand works
 * the same. Either way the hook reads the status and keeps reading every few
 * seconds while Stripe is still checking. The webhook decides the result.
 *
 * The native Stripe Identity SDK is not used: its iOS pod pins StripeCore
 * 25.15.x and the app's Stripe payments SDK pins 26.13.0, which CocoaPods
 * cannot install together (docs/product/identity-verification.md).
 */
import type { ProfileClaimIdentityView } from "@duna/api";
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DunaApiClient } from "../../../mobile-api";
import { displayError } from "../../shared/display-error";

export type ProIdentityStatus = ProfileClaimIdentityView["status"];

export const PRO_IDENTITY_RETURN_URL = "duna://identity-check";

export const PRO_IDENTITY_WHY =
  "Pro profiles need a quick ID check. Stripe checks your ID and a selfie; Duna only receives your verified name and date of birth.";

export interface ProIdentityCheck {
  /** Undefined until the first read. */
  readonly view?: ProfileClaimIdentityView;
  readonly status: ProIdentityStatus;
  readonly busy: boolean;
  readonly error?: string;
  /** Opens the hosted check; resolves when the browser closes. */
  readonly start: () => Promise<void>;
  /** Sends the claim to review marked unverified; true when it went. */
  readonly sendWithoutVerifying: () => Promise<boolean>;
  readonly refresh: () => Promise<void>;
}

const POLL_MS = 3_000;
/** Stop polling after about two minutes; the screen can refresh again. */
const POLL_LIMIT = 40;

export function useProIdentityCheck({
  claimId,
  client,
}: {
  /** Nothing is read while there is no claim yet. */
  readonly claimId: string | undefined;
  readonly client: DunaApiClient;
}): ProIdentityCheck {
  const [view, setView] = useState<ProfileClaimIdentityView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const polls = useRef(0);
  const key = useRef(Crypto.randomUUID());

  const refresh = useCallback(async () => {
    if (!claimId) return;
    try {
      setView(
        await client.player.profileClaimIdentity.status.query({ claimId }),
      );
      setError(undefined);
    } catch (reason) {
      setError(displayError(reason));
    }
  }, [claimId, client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const inProgress = view?.status === "in-progress";
  useEffect(() => {
    if (!inProgress) {
      polls.current = 0;
      return;
    }
    const timer = setInterval(() => {
      polls.current += 1;
      if (polls.current > POLL_LIMIT) {
        clearInterval(timer);
        return;
      }
      void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [inProgress, refresh]);

  const start = useCallback(async () => {
    if (!claimId) return;
    setBusy(true);
    setError(undefined);
    try {
      const opened = await client.player.profileClaimIdentity.start.mutate({
        claimId,
        platform: "app",
        idempotencyKey: key.current,
      });
      key.current = Crypto.randomUUID();
      if (opened.url) {
        await WebBrowser.openAuthSessionAsync(
          opened.url,
          PRO_IDENTITY_RETURN_URL,
        );
      }
      polls.current = 0;
      await refresh();
    } catch (reason) {
      report(reason, { event: "player.identity_check.start_failed" });
      setError(displayError(reason));
    } finally {
      setBusy(false);
    }
  }, [claimId, client, refresh]);

  const sendWithoutVerifying = useCallback(async () => {
    if (!claimId) return false;
    setBusy(true);
    setError(undefined);
    try {
      setView(
        await client.player.profileClaimIdentity.sendWithoutVerifying.mutate({
          claimId,
        }),
      );
      return true;
    } catch (reason) {
      setError(displayError(reason));
      return false;
    } finally {
      setBusy(false);
    }
  }, [claimId, client]);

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
