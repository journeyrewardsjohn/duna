import "@/components/player/player.css";

import type { StaffLinkInvitation } from "@duna/api";
import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { getAppSession } from "@/components/app-shell/session";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";
import { ConfirmCoachLink } from "./confirm-coach-link";

export const metadata: Metadata = { title: "Show your player profile" };

const dateWords = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
  }).format(new Date(iso));

/**
 * A coach's one-time link (`/app/coach-link/[token]`): the signed-in player
 * account confirms showing its player profile on that coach's staff
 * profile. Only this account can confirm, once; an expired or used link
 * says how to get a new one. Signed out, the shell sends the person to sign
 * in and back here.
 */
export default async function CoachLinkPage({
  params,
}: {
  readonly params: Promise<{ readonly token: string }>;
}) {
  const [{ token }, session] = await Promise.all([params, getAppSession()]);
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    return caller.player.staffProfiles
      .linkInvitation({ token })
      .catch((error: unknown): StaffLinkInvitation | null => {
        const code = (error as { code?: unknown })?.code;
        if (code === "NOT_FOUND" || code === "BAD_REQUEST") return null;
        throw error;
      });
  }, "web.coach_link.read_failed");
  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">Show your player profile</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="This link"
        />
      </div>
    );
  }
  const invitation = loaded.value;
  if (
    !invitation ||
    invitation.state === "expired" ||
    invitation.state === "used"
  ) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">This link isn&rsquo;t open</h1>
        <EmptyState
          actions={
            <Button href="/app" variant="secondary">
              Back to Duna
            </Button>
          }
          description={
            invitation?.state === "used"
              ? "It was used already. Each link connects one account, once."
              : "It may have expired. Make a new one from your Profile in Duna HQ (Team, your name, Profile)."
          }
          icon="connect"
          title="Nothing to confirm here"
        />
      </div>
    );
  }
  const who = session.person?.displayName ?? "this account";
  return (
    <div className="pp pp--narrow">
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">
            Show your player profile at {invitation.organizationName}?
          </h1>
          <p className="td-lead">
            {invitation.state === "same-person"
              ? `This is the account that asked. Confirm to show your player profile on ${invitation.staffDisplayName}'s staff profile.`
              : `${invitation.staffDisplayName} asked to show the player profile of ${who} beside their coaching at ${invitation.organizationName}.`}
          </p>
        </div>
      </header>
      <ul className="pp-list">
        <li>
          The team sees your player name, handle and Duna Rating on the staff
          profile.
        </li>
        <li>
          If your player profile is public, the club&rsquo;s coach page links to
          it.
        </li>
        <li>
          Nothing else from your account is shared. You can unlink it any time.
        </li>
      </ul>
      {invitation.expiresAt ? (
        <p className="td-meta">
          The link works until {dateWords(invitation.expiresAt)}.
        </p>
      ) : null}
      <ConfirmCoachLink
        staffDisplayName={invitation.staffDisplayName}
        token={token}
      />
    </div>
  );
}
