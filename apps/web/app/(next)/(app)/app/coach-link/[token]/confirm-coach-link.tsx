"use client";

import { Button, EmptyState, useAction } from "@duna/ui/tideline";
import { useState } from "react";
import { unwrap } from "@/components/player/action-result";
import { confirmCoachLinkAction } from "./actions";

/** The one button that connects, and what happens after. */
export function ConfirmCoachLink({
  token,
  staffDisplayName,
}: {
  readonly token: string;
  readonly staffDisplayName: string;
}) {
  const [done, setDone] = useState<string>();
  const confirm = useAction(
    async () => unwrap(await confirmCoachLinkAction({ token })),
    {
      messages: { error: "Nothing was connected. Try again." },
      onSuccess: (result) => setDone(result.organizationName),
    },
  );
  if (done) {
    return (
      <EmptyState
        actions={
          <Button href="/app/profile" variant="secondary">
            Your profile
          </Button>
        }
        description={`${done} now shows your player profile beside ${staffDisplayName}'s coaching. You can unlink it from Duna HQ at any time.`}
        icon="check"
        title="Connected"
      />
    );
  }
  return (
    <div className="pp-row-actions">
      <Button
        loading={confirm.showPending}
        onClick={() => void confirm.run()}
        variant="primary"
      >
        Show my player profile
      </Button>
      <Button href="/app" variant="ghost">
        Not now
      </Button>
    </div>
  );
}
