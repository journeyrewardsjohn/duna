import "@/components/join/join.css";

import type { ClubInvitationPage } from "@duna/api";
import type { Metadata } from "next";
import { pageViewer } from "@/components/club/viewer";
import {
  ClubInvitation,
  type HouseholdChild,
} from "@/components/join/club-invitation";
import { JoinMissing } from "@/components/join/join-states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = {
  title: "Your club’s invitation",
  robots: { index: false, follow: false },
};

/** Where the link in a director's email preview leads. */
const PREVIEW = "preview";
const sampleInvitation: ClubInvitationPage = {
  status: "open",
  recipient: "player",
  playerFirstName: "Your player",
  inviterName: "you",
  club: { name: "Your club" },
};

export default async function Page({
  params,
}: {
  readonly params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (token === PREVIEW) {
    return (
      <ClubInvitation
        householdChildren={[]}
        invitation={sampleInvitation}
        sample
        token={token}
        viewer={{ signedIn: true }}
      />
    );
  }
  const caller = await getServerCaller();
  const [invitation, viewer] = await Promise.all([
    caller.public.clubEntries.invitation({ token }).catch(() => undefined),
    pageViewer(),
  ]);
  if (!invitation) {
    return <JoinMissing askWho="your club" what="invitation" />;
  }
  const settings =
    viewer.signedIn &&
    invitation.status === "open" &&
    invitation.recipient === "guardian"
      ? await caller.player.settings().catch(() => undefined)
      : undefined;
  const householdChildren: HouseholdChild[] = (settings?.household ?? [])
    .filter((member) => member.role === "dependent")
    .map(({ person }) => ({ personId: person.id, name: person.displayName }));
  return (
    <ClubInvitation
      householdChildren={householdChildren}
      invitation={invitation}
      token={token}
      viewer={viewer}
    />
  );
}
