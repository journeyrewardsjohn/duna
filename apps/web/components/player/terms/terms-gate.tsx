"use client";

import "./terms-gate.css";

import { legalDocument } from "@duna/core/legal-documents";
import { report } from "@duna/observability";
import { Button, useAction } from "@duna/ui/tideline";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { AppLink } from "../../app-shell/navigation";
import { ActionError, unwrap } from "../action-result";
import { acceptTermsAction } from "./actions";
import { termsScreenApplies } from "./terms-paths";

function DocumentLink({ slug }: { readonly slug: "terms" | "privacy" }) {
  return (
    <a href={legalDocument(slug).path} rel="noopener" target="_blank">
      {slug === "terms" ? "Terms of Service" : "Privacy Policy"}
      <span className="td-sr"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * The one-time screen for a player whose account hasn't agreed to the
 * current terms. It takes the page's place inside the shell until they agree.
 */
export function TermsGate({
  children,
  effective,
  underage,
  version,
}: {
  readonly children: ReactNode;
  /** The day the terms take effect, written out. */
  readonly effective: string;
  readonly underage: boolean;
  readonly version: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const accept = useAction(
    async () => unwrap(await acceptTermsAction(version)),
    {
      messages: {
        error: (error) =>
          error instanceof ActionError
            ? error.message
            : "Your answer wasn’t saved. Try again.",
      },
      report: (error) =>
        report(error, { event: "web.legal.accept_terms_failed" }),
      onSuccess: () => router.refresh(),
    },
  );
  if (!termsScreenApplies(pathname)) return children;
  return (
    <section aria-labelledby="terms-gate-title" className="tgate">
      <h1 className="td-display" id="terms-gate-title">
        Please agree to our new terms
      </h1>
      <p className="td-lead">
        We&rsquo;ve rewritten the terms for using Duna. Read them and agree to
        keep going. We ask once, and your bookings and results stay as they are.
      </p>
      <ul className="tgate__points">
        <li>
          <strong>Disputes go to individual arbitration.</strong> Most disputes
          with Duna are decided by an arbitrator, not a judge, jury or class
          action. You can opt out within 30 days of agreeing by emailing
          legal@duna.coach.
        </li>
        <li>
          <strong>They&rsquo;re an agreement with Duna, LLC.</strong> The new
          terms are dated {effective}.
        </li>
        {underage ? (
          <li>
            <strong>You need a parent or guardian.</strong> If you&rsquo;re
            under 18, read these with them. They have to agree with you.
          </li>
        ) : null}
      </ul>
      <p className="td-body tgate__agree">
        By choosing Agree and continue, you agree to the{" "}
        <DocumentLink slug="terms" /> and confirm you have read the{" "}
        <DocumentLink slug="privacy" />.
      </p>
      <div>
        <Button
          loading={accept.pending}
          className="tgate__button"
          onClick={() => void accept.run()}
          size="lg"
          variant="primary"
        >
          Agree and continue
        </Button>
      </div>
      <p className="td-meta">
        Not ready? <AppLink href="/app/settings">Settings</AppLink> stays open,
        so you can download your data, close your account or sign out.
      </p>
    </section>
  );
}
