"use client";

import { Button } from "@duna/ui/tideline";
import { rememberAccept } from "./accept-after-sign-in";

/** Signed out: make an account or sign in, and join with the same press. */
export function AccountChoice({
  here,
  inviteToken,
  remember = true,
}: {
  /** This page's path, to come back to. */
  readonly here: string;
  readonly inviteToken: string;
  /** False when accepting needs its own decision (a parent for a child). */
  readonly remember?: boolean;
}) {
  const back = `returnTo=${encodeURIComponent(here)}`;
  const onClick = remember ? () => rememberAccept(inviteToken) : undefined;
  return (
    <div className="jn-actions">
      <Button
        href={`/sign-up?${back}`}
        onClick={onClick}
        size="lg"
        variant="primary"
      >
        {remember ? "Create account and join" : "Create free account"}
      </Button>
      <Button
        href={`/sign-in?${back}`}
        onClick={onClick}
        size="lg"
        variant="secondary"
      >
        I have an account
      </Button>
    </div>
  );
}

export function SignedInAs({
  name,
  here,
}: {
  readonly name?: string | undefined;
  readonly here: string;
}) {
  return name ? (
    <p className="td-meta">
      Signed in as {name}.{" "}
      <a href={`/sign-in?returnTo=${encodeURIComponent(here)}`}>Not you?</a>
    </p>
  ) : null;
}
