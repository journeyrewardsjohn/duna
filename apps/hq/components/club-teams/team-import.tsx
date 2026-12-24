"use client";

import type { ClubRosterImport } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  Button,
  type RosterImportView,
  RosterReview,
  successToast,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  addSourceAction,
  keepImportAction,
  saveImportAction,
} from "@/app/(next)/(hq)/training/teams/actions";
import { MoneyActionError, unwrap } from "../money/money-action-result";
import type { MoneyActionResult } from "../money/money-action-result";
import { plural } from "./team-model";

/** Sends one file to be read; the route answers like a server action. */
async function sendFile(importId: string, file: File) {
  const form = new FormData();
  form.set("importId", importId);
  form.set("file", file);
  const response = await fetch("/api/club-teams/roster-file", {
    method: "POST",
    body: form,
  });
  if (!response.ok) {
    throw new MoneyActionError(
      response.status === 413
        ? "This file is too large to send. Paste the names instead."
        : "Duna couldn't read this. Try it again.",
      "failed",
    );
  }
  return unwrap((await response.json()) as MoneyActionResult<ClubRosterImport>);
}

/** The club's own roster import: what was found, checked, then kept. */
export function TeamImport({
  initial,
  website,
  now,
}: {
  readonly initial: RosterImportView;
  readonly website?: string;
  readonly now: string;
}) {
  const router = useRouter();
  const importId = initial.id;
  return (
    <RosterReview
      now={new Date(now)}
      onFile={(file) => sendFile(importId, file)}
      onKeep={async (version) => {
        const kept = unwrap(
          await keepImportAction({
            importId,
            version,
            idempotencyKey: `keep-${importId}-${version}`,
          }),
        );
        successToast(
          `${plural(kept.teams, "team")} and ${plural(kept.players, "player")} saved`,
        );
        router.push(hqHref("clubTeams"));
      }}
      onSave={async (draft, version) =>
        unwrap(await saveImportAction({ importId, version, draft }))
      }
      onText={async (text) =>
        unwrap(
          await addSourceAction({ importId, source: { kind: "text", text } }),
        )
      }
      onWebsite={async (url, allowReading) =>
        unwrap(
          await addSourceAction({
            importId,
            source: { kind: "website", url, allowReading },
          }),
        )
      }
      secondary={
        <Button href={hqHref("clubTeams")} variant="ghost">
          Finish later
        </Button>
      }
      value={initial}
      website={website}
    />
  );
}
