"use client";

import type { MessagingModerationCase } from "@duna/messaging-client";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  EmptyState,
  Field,
  Textarea,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { unwrap } from "../setup/setup-result";
import { reviewSafetyCaseAction, type SafetyDecision } from "./admin-actions";

const when = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** The note saved with a decision when the reviewer writes none. */
export const defaultSafetyNote: Record<SafetyDecision, string> = {
  cleared:
    "A Super Admin reviewed the held message and cleared it for delivery with guardian visibility.",
  restricted:
    "A Super Admin reviewed the held message and kept it blocked from delivery.",
  escalated:
    "A Super Admin reviewed the held message and escalated it for further review.",
};

const decisionWords: Record<
  SafetyDecision,
  { verb: string; title: string; tier: "confirm" | "strong" }
> = {
  cleared: {
    verb: "Deliver the message",
    title: "Deliver this held message?",
    tier: "confirm",
  },
  restricted: {
    verb: "Keep it blocked",
    title: "Keep this message blocked?",
    tier: "confirm",
  },
  escalated: {
    verb: "Escalate",
    title: "Escalate this message?",
    tier: "confirm",
  },
};

/**
 * Held messages involving minors, each with why it was held and its
 * attachments. A Super Admin delivers it, keeps it blocked or escalates it,
 * with a note; screening holds delivery but never decides a penalty.
 */
export function MessageSafetyQueue({
  cases,
}: {
  readonly cases: readonly MessagingModerationCase[];
}) {
  if (cases.length === 0) {
    return (
      <EmptyState
        description="Held messages appear here with the reason they were held."
        title="No messages need review"
      />
    );
  }
  return (
    <ul aria-label="Held messages" className="adm-cases">
      {cases.map((item) => (
        <li key={item.id}>
          <SafetyCase item={item} />
        </li>
      ))}
    </ul>
  );
}

function SafetyCase({ item }: { readonly item: MessagingModerationCase }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [note, setNote] = useState("");
  const decide = useAction(async (_context, decision: SafetyDecision) => {
    const words = decisionWords[decision];
    const outcome = await confirm.run({
      tier: words.tier,
      title: words.title,
      description: `${item.conversationTitle}. ${note.trim() || defaultSafetyNote[decision]}`,
      affected:
        decision === "cleared"
          ? "The message is delivered; guardians can see it."
          : "The sender and recipients are not told of the decision.",
      verb: words.verb,
      cancelLabel: "Not yet",
      agentConfirm: `Decides a held message: ${decision}`,
      perform: async () =>
        unwrap(
          await reviewSafetyCaseAction({
            caseId: item.id,
            decision,
            note: note.trim() || defaultSafetyNote[decision],
          }),
        ),
      success: "Decision saved",
      report,
    });
    if (outcome.status === "done") router.refresh();
  });
  const severe = item.severity === "high" || item.severity === "critical";
  return (
    <article aria-label={item.conversationTitle} className="adm-case">
      {confirm.dialog}
      <header className="adm-case__head">
        <strong>{item.conversationTitle}</strong>
        <Chip kind="status" tone={severe ? "danger" : "attention"}>
          {item.severity}
        </Chip>
      </header>
      <blockquote className="adm-case__quote">
        {item.messagePreview ?? "The message isn't shown in this view."}
      </blockquote>
      {item.attachments.length > 0 ? (
        <ul aria-label="Held attachments" className="adm-case__files">
          {item.attachments.map((attachment) => (
            <li key={attachment.id}>
              {attachment.kind === "image" && attachment.downloadUrl ? (
                <a
                  href={attachment.downloadUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  <img
                    alt={`Held attachment: ${attachment.fileName}`}
                    src={attachment.downloadUrl}
                  />
                  <span>{attachment.fileName}</span>
                </a>
              ) : attachment.downloadUrl ? (
                <a
                  href={attachment.downloadUrl}
                  rel="noreferrer"
                  target="_blank"
                >
                  {attachment.kind === "video" ? "Review video: " : ""}
                  {attachment.fileName}
                </a>
              ) : (
                <span className="td-meta">
                  {attachment.fileName} (not available)
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="td-body">{item.explanation}</p>
      <div className="adm-chips">
        {item.categories.map((category) => (
          <Chip key={category} kind="taxonomy">
            {category.replaceAll("-", " ")}
          </Chip>
        ))}
      </div>
      <p className="td-meta td-num">
        {when.format(new Date(item.createdAt))}
        {item.minorPresent ? " · A minor is in the conversation" : ""}
      </p>
      <Field
        hint="Saved with the decision. Leave it empty for the standard note."
        label="Review note"
        optional
      >
        <Textarea
          maxLength={2000}
          onChange={(event) => setNote(event.currentTarget.value)}
          rows={2}
          value={note}
        />
      </Field>
      <div className="adm-actions">
        <Button
          loading={decide.pending}
          onClick={() => void decide.run("cleared")}
          size="sm"
          variant="secondary"
        >
          Clear
        </Button>
        <Button
          disabled={decide.pending}
          onClick={() => void decide.run("escalated")}
          size="sm"
          variant="secondary"
        >
          Escalate
        </Button>
        <Button
          disabled={decide.pending}
          onClick={() => void decide.run("restricted")}
          size="sm"
          variant="primary"
        >
          Keep blocked
        </Button>
      </div>
    </article>
  );
}
