import "@/components/join/join.css";

import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { withAuth } from "@workos-inc/authkit-nextjs";
import type { Metadata } from "next";
import { TeamInvitation } from "@/components/join/team-invitation";
import { JoinMissing } from "@/components/join/join-states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = {
  title: "Team invitation",
  robots: { index: false, follow: false },
};

export default async function Page({
  params,
}: {
  readonly params: Promise<{ inviteToken: string }>;
}) {
  const { inviteToken } = await params;
  const caller = await getServerCaller();
  const invitation = await caller.public
    .staffInvitation({ inviteToken })
    .catch(() => undefined);
  if (!invitation)
    return <JoinMissing askWho="the organization" what="team invitation" />;
  const signedIn = isWorkOSAuthKitConfigured()
    ? Boolean((await withAuth()).user)
    : true;
  return (
    <TeamInvitation
      invitation={invitation}
      inviteToken={inviteToken}
      signedIn={signedIn}
    />
  );
}
