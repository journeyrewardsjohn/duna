import "@/components/join/join.css";

import type { Metadata } from "next";
import { pageViewer } from "@/components/club/viewer";
import { OrganizationInvitation } from "@/components/join/organization-invitation";
import { JoinMissing } from "@/components/join/join-states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = {
  title: "Club invitation",
  robots: { index: false, follow: false },
};

export default async function Page({
  params,
}: {
  readonly params: Promise<{ inviteToken: string }>;
}) {
  const { inviteToken } = await params;
  const caller = await getServerCaller();
  const [invitation, viewer] = await Promise.all([
    caller.public.playerInvitation({ inviteToken }).catch(() => undefined),
    pageViewer(),
  ]);
  if (!invitation) return <JoinMissing askWho="the club" what="invitation" />;
  return (
    <OrganizationInvitation
      invitation={invitation}
      inviteToken={inviteToken}
      viewer={viewer}
    />
  );
}
