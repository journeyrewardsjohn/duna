"use client";

import "./terms-gate.css";

import { hqRoutes } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import { Button, useAction } from "@duna/ui/tideline";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { acceptClubTermsAction } from "./actions";
import type { PendingClubTerms } from "./pending-terms";
import { clubTermsApply } from "./terms-paths";

class RefusedError extends Error {}

function DocumentLink({
  children,
  href,
}: {
  readonly children: ReactNode;
  readonly href: string;
}) {
  return (
    <a href={href} rel="noopener" target="_blank">
      {children}
      <span className="td-sr"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * The one-time screen for the owner of a club that hasn't agreed to the
 * current HQ Terms. It takes the page's place inside the shell until they
 * agree; the club's staff never see it.
 */
export function ClubTermsGate({
  children,
  club,
  pending,
}: {
  readonly children: ReactNode;
  readonly club: string;
  readonly pending: PendingClubTerms;
}) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const accept = useAction(
    async () => {
      const result = await acceptClubTermsAction(pending.version);
      if (!result.ok) throw new RefusedError(result.message);
    },
    {
      messages: {
        error: (error) =>
          error instanceof RefusedError
            ? error.message
            : "Your answer wasn’t saved. Try again.",
      },
      report: (error) => {
        // The server action already reported what it refused or failed on.
        if (!(error instanceof RefusedError))
          report(error, { event: "hq.legal.accept_terms_failed" });
      },
      onSuccess: () => router.refresh(),
    },
  );
  if (!clubTermsApply(pathname)) return children;
  return (
    <section aria-labelledby="club-terms-title" className="cterms">
      <h1 className="td-display" id="club-terms-title">
        Please agree to our new club terms
      </h1>
      <p className="td-lead">
        We&rsquo;ve rewritten the terms for running {club} on Duna. As its
        owner, you agree once for the whole club. Your team can keep working.
      </p>
      <ul className="cterms__points">
        <li>
          <strong>Duna collects payments for you.</strong> Duna is the
          club&rsquo;s limited payment collection agent. The club is the seller.
        </li>
        <li>
          <strong>
            Refunds, disputes and claims are the club&rsquo;s to pay.
          </strong>{" "}
          That includes chargebacks that arrive after a payout, and claims about
          your sessions, staff and venues.
        </li>
        <li>
          <strong>Your data duties are clearer.</strong> The club protects the
          player information it receives, and tells Duna within 72 hours if it
          is lost or misused.
        </li>
        <li>
          <strong>Duna&rsquo;s technology is protected.</strong> No copying it
          or building a competing product from it. AI assistants and bots may
          connect only through Duna&rsquo;s MCP server or another route Duna
          provides.
        </li>
        <li>
          <strong>Disputes go to individual arbitration.</strong> Most disputes
          with Duna are decided by an arbitrator, not a judge, jury or class
          action. The terms explain how to opt out within 30 days.
        </li>
      </ul>
      <p className="td-body">
        By choosing Agree for the club, you confirm you can sign for {club}, and
        agree for it to the{" "}
        <DocumentLink href={pending.links.terms}>Duna HQ Terms</DocumentLink>{" "}
        and the{" "}
        <DocumentLink href={pending.links.dunaPay}>Duna Pay Terms</DocumentLink>
        , dated {pending.effective}. The{" "}
        <DocumentLink href={pending.links.privacy}>Privacy Policy</DocumentLink>{" "}
        explains how Duna uses personal information.
      </p>
      <div>
        <Button
          className="cterms__button"
          loading={accept.pending}
          onClick={() => void accept.run()}
          size="lg"
          variant="primary"
        >
          Agree for the club
        </Button>
      </div>
      <p className="td-meta">
        Not ready? <Link href={hqRoutes.events}>Events</Link>,{" "}
        <Link href={hqRoutes.scheduleCheckIn}>check-in</Link>,{" "}
        <Link href={hqRoutes.settings}>Settings</Link> and{" "}
        <Link href={hqRoutes.account}>your account</Link> stay open.
      </p>
    </section>
  );
}
