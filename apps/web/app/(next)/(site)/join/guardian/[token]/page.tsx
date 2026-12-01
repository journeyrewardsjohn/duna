import "@/components/join/join.css";

import { GUARDIAN_CONSENT_DISCLOSURE } from "@duna/api";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { withAuth } from "@workos-inc/authkit-nextjs";
import type { Metadata } from "next";
import { GuardianInvitation } from "@/components/join/guardian-invitation";
import { JoinMissing } from "@/components/join/join-states";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = {
  title: "Guardian invitation",
  robots: { index: false, follow: false },
};

export default async function Page({
  params,
}: {
  readonly params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const caller = await getServerCaller();
  const invitation = await caller.public
    .guardianInvitation({ token })
    .catch(() => undefined);
  if (!invitation)
    return <JoinMissing askWho="the child" what="guardian invitation" />;
  const signedIn = isWorkOSAuthKitConfigured()
    ? Boolean((await withAuth()).user)
    : true;
  return (
    <GuardianInvitation
      consentDisclosure={GUARDIAN_CONSENT_DISCLOSURE}
      invitation={invitation}
      token={token}
      signedIn={signedIn}
    />
  );
}
