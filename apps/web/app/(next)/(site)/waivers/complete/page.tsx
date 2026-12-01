import "@/components/join/join.css";
import "@/components/waiver/waiver.css";

import { Button, EmptyState, ErrorState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { JoinFrame } from "@/components/join/join-frame";
import { WaiverAppHandoff } from "@/components/waiver/waiver-app-handoff";
import { WaiverSignaturePanel } from "@/components/waiver/waiver-signature-panel";
import { getServerCaller, getServerContext } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = {
  title: "Finish the waiver",
  robots: { index: false, follow: false },
};

function isUuid(value: string | undefined): value is string {
  return Boolean(
    value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    ),
  );
}

const onward = (
  <>
    <Button href="/app/play" variant="primary">
      Your plans
    </Button>
    <Button href="/" variant="secondary">
      Duna home
    </Button>
  </>
);

/**
 * The link a required signer opens to finish a participation waiver after a
 * purchase (`/waivers/complete?organizationId&waiverDocumentId&subjectPersonId`).
 * Signed out: sign in and come back here. A link that names nothing, a waiver
 * this account may not sign, and one already signed each say so.
 */
export default async function CompleteWaiverPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    organizationId?: string;
    waiverDocumentId?: string;
    subjectPersonId?: string;
  }>;
}) {
  const query = await searchParams;
  if (
    !isUuid(query.organizationId) ||
    !isUuid(query.waiverDocumentId) ||
    !isUuid(query.subjectPersonId)
  ) {
    return (
      <JoinFrame
        lead="The link is missing part of its address, so Duna can’t tell which waiver it is for. Nothing was signed."
        title="We couldn’t open this waiver link."
      >
        <EmptyState
          actions={onward}
          description="Open the link again from the message it came in, or ask the club to send it again."
          icon="waiver"
          title="This waiver link isn’t complete"
        />
      </JoinFrame>
    );
  }
  const { organizationId, waiverDocumentId, subjectPersonId } = query;
  const returnTo = `/waivers/complete?organizationId=${organizationId}&waiverDocumentId=${waiverDocumentId}&subjectPersonId=${subjectPersonId}`;
  const context = await getServerContext();
  if (!context.actor) {
    redirect(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  }
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    return caller.player
      .waiverRequirements({
        organizationId,
        subjectPersonId,
        waiverDocumentIds: [waiverDocumentId],
      })
      .catch((error: unknown) => {
        const code = (error as { code?: unknown })?.code;
        if (
          code === "FORBIDDEN" ||
          code === "NOT_FOUND" ||
          code === "UNAUTHORIZED" ||
          code === "PRECONDITION_FAILED" ||
          code === "BAD_REQUEST"
        )
          return null;
        throw error;
      });
  }, "web.waiver.read_failed");

  if (!loaded.ok) {
    return (
      <JoinFrame
        lead="The purchase is already complete. Only the waiver is waiting."
        title="Finish the waiver."
      >
        <ErrorState
          action={
            <Button href="/app/play" variant="secondary">
              Your plans
            </Button>
          }
          message={
            loaded.busy
              ? "Duna is busy for a moment. Wait a few seconds and reload this page."
              : "Something went wrong on our side, not yours. Reload this page. If it keeps happening, send Duna support the reference below."
          }
          reference={loaded.reference}
          title={loaded.busy ? "Duna is busy" : "The waiver didn’t load"}
        />
      </JoinFrame>
    );
  }
  if (loaded.value === null) {
    return (
      <JoinFrame
        lead="Nothing was signed, and the purchase is unchanged."
        title="This waiver isn’t for this account."
      >
        <EmptyState
          actions={
            <>
              <Button
                href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}
                variant="primary"
              >
                Use a different account
              </Button>
              <Button href="/app/play" variant="secondary">
                Your plans
              </Button>
            </>
          }
          description="A waiver is signed by the player, or by the parent or guardian linked to them in Duna. Sign in with that account and open the link again."
          icon="waiver"
          title="This account can’t sign it"
        />
      </JoinFrame>
    );
  }
  const requirements = loaded.value;
  const requirement = requirements[0];
  if (!requirement) {
    return (
      <JoinFrame
        lead="There is no waiver waiting behind this link for this player."
        title="Nothing to sign here."
      >
        <EmptyState
          actions={onward}
          description="It may already be signed, or the club may have replaced the document. Your plans show anything still needed."
          icon="waiver"
          title="No waiver is waiting"
        />
      </JoinFrame>
    );
  }

  return (
    <JoinFrame
      facts={[
        {
          icon: "waiver",
          title: requirement.title,
          text: requirement.complete
            ? "Signed. Nothing more is needed for this document."
            : "Required before the participant can take part.",
        },
      ]}
      lead="This is required before the participant can take part. The purchase is already complete."
      title="Finish the waiver."
      wide
    >
      <div className="jn-actions">
        <WaiverAppHandoff
          organizationId={organizationId}
          subjectPersonId={subjectPersonId}
          waiverDocumentId={waiverDocumentId}
        />
        <Button href="/app/play" variant="ghost">
          Your plans
        </Button>
      </div>
      <WaiverSignaturePanel
        organizationId={organizationId}
        requirements={requirements}
      />
    </JoinFrame>
  );
}
