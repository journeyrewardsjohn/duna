"use client";

import { Button } from "@duna/ui/tideline";
import { rememberAccept } from "./accept-after-sign-in";

/**
 * Signed out: the same one button accepts. It makes the account on the way,
 * and the invitation is accepted when the person comes back.
 */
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
    <div className="jn-invite__act">
      <Button
        href={`/sign-up?${back}`}
        onClick={onClick}
        size="lg"
        variant="primary"
      >
        {remember ? "Accept invitation" : "Create free account"}
      </Button>
      <p className="td-meta">
        {remember
          ? "You'll make a free Duna account on the way. "
          : "You'll review and accept next. "}
        <a href={`/sign-in?${back}`} onClick={onClick}>
          I already have an account
        </a>
      </p>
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
