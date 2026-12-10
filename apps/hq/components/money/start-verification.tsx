"use client";

import { Button, Notice, useAction } from "@duna/ui/tideline";
import { useState } from "react";
import { startOnboardingAction } from "@/app/(next)/(hq)/money/actions";
import { unwrap } from "./money-action-result";

/**
 * Opens identity verification. The backend returns a hosted link (opened
 * at once, it expires in minutes) or says it is not configured, or not
 * enabled (Duna cannot open accounts for new clubs yet). HQ asks for the
 * hosted flow, which needs no extra script on the page. Single flight: a
 * double click opens one session.
 */
export function StartVerificationButton({ label }: { readonly label: string }) {
  const [answer, setAnswer] = useState<
    "not-configured" | "not-enabled" | "unavailable" | null
  >(null);
  const start = useAction(
    async () => {
      const session = unwrap(await startOnboardingAction());
      if (session.state === "hosted") {
        window.location.assign(session.url);
        return session;
      }
      if (session.state === "embedded") {
        // HQ requests the hosted flow; an embedded answer means the server
        // chose it, so fall back to asking again later rather than guessing.
        setAnswer("unavailable");
        return session;
      }
      setAnswer(session.state);
      return session;
    },
    { messages: { error: "Verification didn't open. Nothing was changed." } },
  );
  return (
    <div className="money-verify-start">
      <Button {...start.buttonProps} variant="primary">
        {label}
      </Button>
      {answer === "not-configured" ? (
        <Notice role="status" title="Not switched on yet" tone="info">
          Duna Pay isn't switched on for your club yet, so verification can't
          open. Nothing was changed.
        </Notice>
      ) : answer === "not-enabled" ? (
        <Notice
          role="status"
          title="Duna Pay isn't open for new clubs yet"
          tone="info"
        >
          Nothing is wrong on your side, and nothing was changed. Duna is
          finishing its own set-up for taking payments; try again later, or
          contact Duna support to hear when it opens.
        </Notice>
      ) : answer === "unavailable" ? (
        <Notice
          role="status"
          title="Verification isn't available right now"
          tone="info"
        >
          Verification didn't open. Nothing was changed; try again later, or
          contact Duna support.
        </Notice>
      ) : null}
    </div>
  );
}
