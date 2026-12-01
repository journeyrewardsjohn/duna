import "@/components/join/join.css";
import "@/components/vision/vision.css";

import type { Metadata } from "next";
import { JoinMissing } from "@/components/join/join-states";
import { VisionRemote } from "@/components/vision/vision-remote";
import { getServerCaller } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Duna Vision Remote",
  description: "Align and control a Duna Vision recording.",
  robots: { index: false, follow: false },
};

export default async function VisionRemotePage({
  params,
}: {
  readonly params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const caller = await getServerCaller();
  const session = await caller.public
    .visionRemoteSession({ token })
    .catch(() => undefined);
  if (!session) {
    return (
      <JoinMissing
        askWho="the person recording (Duna Vision on the recording phone shows a new remote link)"
        icon="video"
        what="remote link"
      />
    );
  }
  return <VisionRemote initialSession={session} token={token} />;
}
