/**
 * The shared states of a link landing: a link Duna cannot open (invalid,
 * used up, or for someone else), one that expired or was cancelled, and an
 * action the server refused, with its reference.
 */
import { Button, EmptyState, Notice } from "@duna/ui/tideline";
import type { GlyphName } from "@duna/ui/icons";
import { JoinFrame } from "./join-frame";

/** The address names no invitation Duna can open. */
export function JoinMissing({
  what,
  askWho,
  icon = "mail",
}: {
  /** "invitation", "team invitation", "remote link". */
  readonly what: string;
  /** Who can send a new one: "the club", "the child". */
  readonly askWho: string;
  readonly icon?: GlyphName;
}) {
  return (
    <JoinFrame
      lead={`It may be mistyped, already used, or replaced by a newer one. Nothing on your account changed.`}
      title={`We couldn’t open this ${what}.`}
    >
      <EmptyState
        actions={
          <>
            <Button href="/app" variant="primary">
              Open Duna
            </Button>
            <Button href="/" variant="secondary">
              Duna home
            </Button>
          </>
        }
        description={`Ask ${askWho} to send a new link, and open it while signed in to the account it was sent to.`}
        icon={icon}
        title={`This ${what} isn’t open`}
      />
    </JoinFrame>
  );
}

/** Expired or cancelled: said once, in words, with who to ask. */
export function JoinClosed({
  status,
  expired,
  cancelled = "This invitation was cancelled.",
}: {
  readonly status: string;
  readonly expired: string;
  readonly cancelled?: string;
}) {
  if (status !== "expired" && status !== "cancelled") return null;
  return (
    <Notice
      role="alert"
      title={
        status === "expired" ? "This link expired" : "This link was cancelled"
      }
      tone="warning"
    >
      {status === "expired" ? expired : cancelled}
      <div className="jn-actions">
        <Button href="/app" size="sm" variant="secondary">
          Open Duna
        </Button>
      </div>
    </Notice>
  );
}

/** The server said no (wrong account, already used, no longer open). */
export function JoinRefused({
  message,
  reference,
  signInHref,
}: {
  readonly message: string;
  readonly reference?: string | undefined;
  /** Where to sign in as someone else and come back to this link. */
  readonly signInHref: string;
}) {
  return (
    <Notice role="alert" title="This wasn’t accepted" tone="danger">
      {message}
      <p className="td-meta">
        If this link was sent to a different account, sign in with that account
        and open it again. Nothing changed on this one.
        {reference ? ` Reference: ${reference}` : ""}
      </p>
      <div className="jn-actions">
        <Button href={signInHref} size="sm" variant="secondary">
          Use a different account
        </Button>
      </div>
    </Notice>
  );
}

export function errorWords(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
