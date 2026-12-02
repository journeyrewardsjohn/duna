import { Button } from "@duna/ui/tideline";
import { AccessDeniedState } from "@/lib/access-state";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { getHqSession, getHqShellSession, hasScope } from "./hq-session";
import { PageHeader } from "./page-header";
import { parseSidebarMode, SIDEBAR_STORAGE_KEY } from "./nav-state";
import { inboxUnreadCount } from "../inbox/inbox-data";
import { peopleCapabilitiesNow } from "../people/people-data";
import { ShellFrame } from "./shell-frame";
import type { ShellSession } from "./session-types";

const playerAppUrl = (
  process.env.NEXT_PUBLIC_WEB_URL ?? "https://duna.coach"
).replace(/\/$/, "");

/** "You need access" for someone who is signed in but not staff here. */
export function NoHqAccess({ session }: { readonly session: ShellSession }) {
  if (session.access === "none") {
    return (
      <div className="hqs-state">
        <PageHeader title="Duna HQ" />
        <AccessDeniedState
          reason="signed-out"
          action={
            <Button href="/sign-in" variant="primary">
              Sign in
            </Button>
          }
          area="Duna HQ"
          grantedBy="your club's owner to invite you, then sign in"
        />
      </div>
    );
  }
  return (
    <div className="hqs-state">
      <PageHeader title="Duna HQ" />
      <AccessDeniedState
        reason="not-staff"
        action={
          <Button href={`${playerAppUrl}/app`} variant="secondary">
            Open Duna
          </Button>
        }
        area="Duna HQ"
        grantedBy="an owner of your club to add you to the team"
      />
    </div>
  );
}

/**
 * A page section that needs a permission scope: renders the kit's
 * "You need access" in its place when the person lacks it. The server
 * refuses the data too; this keeps the page honest instead of failing.
 *
 *   <RequireScope area="Money" scope="payments:read">…</RequireScope>
 */
export async function RequireScope({
  scope,
  area,
  children,
}: {
  readonly scope: string;
  readonly area: string;
  readonly children: ReactNode;
}) {
  const session = await getHqSession();
  if (hasScope(session, scope)) return children;
  return (
    <div className="hqs-state">
      <AccessDeniedState
        area={area}
        grantedBy={`an owner of ${session.organization?.name ?? "your club"}`}
      />
    </div>
  );
}

/**
 * The server half of the shell, used by `app/(next)/(hq)/layout.tsx`: reads
 * the session and the remembered sidebar, and renders the page inside the
 * shell, or "You need access" for people who do not work in HQ.
 */
export async function HqShell({ children }: { readonly children: ReactNode }) {
  // The inbox count needs nothing from the session, so it is read beside it.
  const [session, jar, unread] = await Promise.all([
    getHqShellSession(),
    cookies(),
    inboxUnreadCount(),
  ]);
  const sidebar = parseSidebarMode(jar.get(SIDEBAR_STORAGE_KEY)?.value);
  // People's import and merge appear in the palette only when their
  // procedures exist and this person may change people.
  const switched = peopleCapabilitiesNow();
  const canChangePeople =
    session.access === "operator" && hasScope(session, "members:write");
  // `unread` is Inbox's count beside its nav item (the club's shared read
  // state).
  return (
    <ShellFrame
      counts={unread ? { inbox: unread } : undefined}
      peopleCommands={{
        import: canChangePeople && switched.import,
        merge: canChangePeople && switched.merge,
      }}
      session={session}
      sidebar={sidebar}
    >
      {session.access === "operator" ? (
        children
      ) : (
        <NoHqAccess session={session} />
      )}
    </ShellFrame>
  );
}
