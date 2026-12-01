"use client";

import { buttonClassName } from "@duna/ui/tideline";
import { type ComponentType, useEffect, useState } from "react";
import { firstViewSettled } from "./first-view";
import { siteLinks } from "./links";

interface AccountLinkProps {
  /** Whether sign-in is configured on this deployment. */
  readonly configured: boolean;
  readonly block?: boolean;
}

/**
 * The kit's secondary button, as the plain link it renders for an address:
 * both destinations are full page loads, and the header needs none of the
 * Button's pending-state script for a link.
 */
function AccountButton({
  block,
  href,
  children,
}: {
  readonly block?: boolean;
  readonly href: string;
  readonly children: string;
}) {
  return (
    <a
      className={buttonClassName(
        { block, size: "sm", variant: "secondary" },
        "site-account",
      )}
      href={href}
    >
      <span className="td-btn__label">{children}</span>
    </a>
  );
}

function SignIn({ block }: { readonly block?: boolean }) {
  return (
    <AccountButton block={block} href={siteLinks.signIn}>
      Sign in
    </AccountButton>
  );
}

type SessionProbe = ComponentType<{
  readonly onSignedIn: (signedIn: boolean) => void;
}>;

/**
 * Whether the visitor is signed in, asked once the first screen has settled.
 * The session provider and its request are loaded then, for this link alone:
 * no provider wraps the public pages, so a page that is read and left never
 * pays for a session it did not need.
 */
function SignedInAware({ block }: { readonly block?: boolean }) {
  const [Probe, setProbe] = useState<SessionProbe | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let live = true;
    void firstViewSettled()
      .then(() => import("./account-session"))
      .then((module) => {
        if (live) setProbe(() => module.AccountSession);
      });
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      {Probe ? <Probe onSignedIn={setSignedIn} /> : null}
      {signedIn ? (
        <AccountButton block={block} href={siteLinks.app}>
          Open Duna
        </AccountButton>
      ) : (
        <SignIn block={block} />
      )}
    </>
  );
}

/**
 * Sign in, or, for a visitor who is already signed in, the way into the app.
 * Without sign-in configured it is a plain link to the sign-in page, which
 * explains that state itself.
 */
export function AccountLink({ configured, block }: AccountLinkProps) {
  return configured ? (
    <SignedInAware block={block} />
  ) : (
    <SignIn block={block} />
  );
}
