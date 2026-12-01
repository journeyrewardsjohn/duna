import "@/components/join/join.css";

import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { withAuth } from "@workos-inc/authkit-nextjs";
import type { Metadata } from "next";
import { OrganizationInvitation } from "@/components/join/organization-invitation";
import { JoinMissing } from "@/components/join/join-states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = {
  title: "Organization invitation",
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
    .playerInvitation({ inviteToken })
    .catch(() => undefined);
  if (!invitation)
    return <JoinMissing askWho="the organization" what="invitation" />;
  const signedIn = isWorkOSAuthKitConfigured()
    ? Boolean((await withAuth()).user)
    : true;
  return (
    <OrganizationInvitation
      invitation={invitation}
      inviteToken={inviteToken}
      signedIn={signedIn}
    />
  );
}
