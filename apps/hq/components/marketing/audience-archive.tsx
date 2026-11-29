"use client";

import { report } from "@duna/observability";
import { Button, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { archiveAudienceAction } from "@/app/(next)/(hq)/marketing/actions";
import { unwrap } from "./marketing-result";

/** Archive an audience: its revisions stay; it can't be chosen for new campaigns. */
export function AudienceArchive({
  audienceId,
  name,
}: {
  readonly audienceId: string;
  readonly name: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  return (
    <>
      <Button
        onClick={() =>
          void confirm
            .run({
              tier: "confirm",
              destructive: true,
              title: `Archive ${name}?`,
              description:
                "It can't be chosen for new campaigns. Campaigns already sent keep their list, and every revision is kept.",
              verb: "Archive audience",
              cancelLabel: "Keep it",
              agentConfirm: `Archives the ${name} audience`,
              perform: async ({ idempotencyKey }) =>
                unwrap(
                  await archiveAudienceAction({ audienceId, idempotencyKey }),
                ),
              success: `${name} archived`,
              report,
            })
            .then((outcome) => {
              if (outcome.status === "done") {
                router.push("/marketing/audiences");
                router.refresh();
              }
            })
        }
        variant="ghost"
      >
        Archive
      </Button>
      {confirm.dialog}
    </>
  );
}
