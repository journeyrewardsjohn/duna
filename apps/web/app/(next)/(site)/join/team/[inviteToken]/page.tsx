import "@/components/join/join.css";

import type { Metadata } from "next";
import { pageViewer } from "@/components/club/viewer";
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
  const [invitation, viewer] = await Promise.all([
    caller.public.staffInvitation({ inviteToken }).catch(() => undefined),
    pageViewer(),
  ]);
  if (!invitation)
    return <JoinMissing askWho="the club" what="team invitation" />;
  return (
    <TeamInvitation
      invitation={invitation}
      inviteToken={inviteToken}
      viewer={viewer}
    />
  );
}
