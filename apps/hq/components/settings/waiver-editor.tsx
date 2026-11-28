"use client";

import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import {
  Button,
  buttonClassName,
  Checkbox,
  Field,
  Input,
  Notice,
  NumberInput,
  Select,
  Textarea,
  useConfirm,
  useLeaveGuard,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { saveWaiverAction } from "@/app/(next)/(hq)/settings/actions";
import {
  emptyWaiverDraft,
  hasWaiverProblems,
  type WaiverDraft,
  type WaiverProblems,
  waiverProblems,
  type WaiverSectionDraft,
} from "./settings-model";
import { unwrap } from "./settings-result";

const ageOptions = [
  { value: "none", label: "No, a parent or guardian signs for them" },
  ...[13, 14, 15, 16, 17].map((age) => ({
    value: String(age),
    label: `Yes, from age ${age}`,
  })),
];

type ImportState =
  | { readonly status: "idle" }
  | { readonly status: "reading"; readonly name: string }
  | { readonly status: "ready"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

/**
 * Add a waiver to the library, or a new version of one: its text (pasted or
 * read from a document), who signs and how, where it is required, and the
 * key sections that need their own "I have read this". ONE primary action,
 * confirmed first: once saved, everyone who signs from then on signs this
 * exact version.
 */
export function WaiverEditor({
  initial,
  reviseId,
  reviseVersion,
  organization,
}: {
  readonly initial?: WaiverDraft;
  /** The waiver this is a new version of. */
  readonly reviseId?: string;
  readonly reviseVersion?: number;
  readonly organization: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const fileId = useId();
  const start = initial ?? emptyWaiverDraft;
  const [draft, setDraft] = useState<WaiverDraft>(start);
  const [problems, setProblems] = useState<WaiverProblems>({ sections: {} });
  const [source, setSource] = useState<{ name?: string; type?: string }>({});
  const [importing, setImporting] = useState<ImportState>({ status: "idle" });
  const [saved, setSaved] = useState(false);
  const dirty = !saved && JSON.stringify(draft) !== JSON.stringify(start);
  useLeaveGuard(dirty);

  const update = (patch: Partial<WaiverDraft>) =>
    setDraft((before) => ({ ...before, ...patch }));
  const updateSection = (index: number, patch: Partial<WaiverSectionDraft>) =>
    update({
      keySections: draft.keySections.map((section, at) =>
        at === index ? { ...section, ...patch } : section,
      ),
    });

  const importDocument = async (file?: File) => {
    if (!file) return;
    setImporting({ status: "reading", name: file.name });
    setSource({ name: file.name, type: file.type || "text/markdown" });
    try {
      const payload = new FormData();
      payload.set("file", file);
      const response = await fetch("/api/waivers/import", {
        method: "POST",
        body: payload,
      });
      const result = (await response.json()) as {
        title?: string;
        markdown?: string;
        keySections?: WaiverSectionDraft[];
        error?: string;
      };
      if (!response.ok || !result.markdown) {
        throw new Error(result.error ?? "The document couldn't be read.");
      }
      setDraft((before) => ({
        ...before,
        title: before.title.trim() ? before.title : (result.title ?? ""),
        markdown: result.markdown ?? "",
        keySections: result.keySections?.length
          ? result.keySections
          : before.keySections,
      }));
      setImporting({
        status: "ready",
        message: result.keySections?.length
          ? `Read ${file.name}. Check the text and the ${result.keySections.length} key sections Duna suggested before saving.`
          : `Read ${file.name}. Check the text before saving.`,
      });
    } catch (error) {
      setImporting({
        status: "error",
        message:
          error instanceof Error && error.message
            ? error.message
            : "The document couldn't be read. Paste the text instead.",
      });
    }
  };

  const where = [
    draft.appliesToMembers ? "every member" : undefined,
    draft.appliesToBookings ? "anyone booking or registering" : undefined,
  ].filter(Boolean);
  const title = draft.title.trim();
  const nextVersion = reviseVersion ? reviseVersion + 1 : undefined;

  const save = () => {
    const found = waiverProblems(draft);
    setProblems(found);
    if (hasWaiverProblems(found)) return;
    void confirm
      .run({
        tier: "confirm",
        title: reviseId
          ? `Save version ${nextVersion ?? "2"} of ${title}?`
          : `Add ${title} to the library?`,
        description: where.length
          ? `It is required for ${where.join(" and ")} at ${organization}. From now on, people sign this exact text.`
          : "It is saved to the library. Nobody is asked to sign it until you require it for members, bookings or an offering.",
        affected: reviseId
          ? "Signatures already collected stay with the version that was signed."
          : undefined,
        verb: reviseId ? "Save new version" : "Add to library",
        cancelLabel: "Keep editing",
        agentConfirm: reviseId
          ? `Saves a new version of the ${title} waiver`
          : `Adds the ${title} waiver to the club's library`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await saveWaiverAction({
              draft,
              waiverDocumentId: reviseId,
              sourceFilename: source.name,
              sourceMimeType: source.type,
              idempotencyKey,
            }),
          ),
        success: reviseId
          ? `Version ${nextVersion ?? "2"} of ${title} saved`
          : `${title} added to the library`,
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setSaved(true);
          router.push(hqHref("settingsWaivers"));
          router.refresh();
        }
      });
  };

  const problemCount =
    (problems.title ? 1 : 0) +
    (problems.markdown ? 1 : 0) +
    (problems.signatureValidityDays ? 1 : 0) +
    Object.keys(problems.sections).length;

  return (
    <form
      aria-label={reviseId ? "New version of the waiver" : "New waiver"}
      className="st-form st-waiver"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {problemCount ? (
        <Notice
          role="alert"
          title="Check the highlighted answers"
          tone="warning"
        >
          {problemCount === 1
            ? "One answer needs attention before saving."
            : `${problemCount} answers need attention before saving.`}
        </Notice>
      ) : null}

      <fieldset className="st-fieldset">
        <legend>The waiver</legend>
        <Field error={problems.title} label="Name">
          <Input
            maxLength={180}
            onValueChange={(value) => update({ title: String(value ?? "") })}
            placeholder="Participation waiver"
            value={draft.title}
          />
        </Field>
        <div className="st-import">
          <label
            className={buttonClassName({ variant: "secondary", size: "sm" })}
            htmlFor={fileId}
          >
            Read it from a document
          </label>
          <input
            accept=".md,.markdown,.txt,.pdf,.docx"
            className="td-sr"
            id={fileId}
            onChange={(event) => void importDocument(event.target.files?.[0])}
            type="file"
          />
          <span className="st-quiet">
            PDF, Word, Markdown or text. Duna copies the text in and suggests
            key sections for you to check.
          </span>
        </div>
        {importing.status === "reading" ? (
          <p className="st-quiet" role="status">
            Reading {importing.name}…
          </p>
        ) : importing.status === "ready" ? (
          <Notice role="status" tone="positive">
            {importing.message}
          </Notice>
        ) : importing.status === "error" ? (
          <Notice role="alert" tone="danger">
            {importing.message}
          </Notice>
        ) : null}
        <Field
          error={problems.markdown}
          hint="Markdown works for headings, lists and bold text. This exact text is what people sign."
          label="Full text"
        >
          <Textarea
            onValueChange={(value) => update({ markdown: String(value ?? "") })}
            rows={12}
            value={draft.markdown}
          />
        </Field>
      </fieldset>

      <fieldset className="st-fieldset">
        <legend>Who signs, and how</legend>
        <Checkbox
          checked={draft.requiresParentForMinors}
          description="Anyone under 18 needs a parent or guardian Duna has verified."
          label="A parent or guardian signs for players under 18"
          onCheckedChange={(checked) =>
            update({ requiresParentForMinors: checked === true })
          }
        />
        <Field label="Do older juniors also confirm the key sections themselves?">
          <Select
            onValueChange={(value) =>
              update({
                playerAcknowledgementMinimumAge:
                  value && value !== "none" ? Number(value) : undefined,
              })
            }
            options={ageOptions}
            value={
              draft.playerAcknowledgementMinimumAge
                ? String(draft.playerAcknowledgementMinimumAge)
                : "none"
            }
          />
        </Field>
        <Checkbox
          checked={draft.requiresSignature}
          description="Without it, ticking the box records their agreement."
          label="Sign by typing their full legal name"
          onCheckedChange={(checked) =>
            update({ requiresSignature: checked === true })
          }
        />
        <Field
          error={problems.signatureValidityDays}
          hint="365 days asks everyone to sign again each year."
          label="A signature lasts (days)"
        >
          <NumberInput
            max={3650}
            min={1}
            onValueChange={(value) =>
              update({ signatureValidityDays: value ?? 0 })
            }
            value={draft.signatureValidityDays}
          />
        </Field>
      </fieldset>

      <fieldset className="st-fieldset">
        <legend>Where it is required</legend>
        <Checkbox
          checked={draft.appliesToMembers}
          label="Every member of the club"
          onCheckedChange={(checked) =>
            update({ appliesToMembers: checked === true })
          }
        />
        <Checkbox
          checked={draft.appliesToBookings}
          label="Anyone booking or registering"
          onCheckedChange={(checked) =>
            update({ appliesToBookings: checked === true })
          }
        />
        <p className="st-quiet">
          To require it for one offering only, choose it in that offering&apos;s
          settings.
        </p>
      </fieldset>

      <fieldset className="st-fieldset">
        <legend>Key sections</legend>
        <p className="st-quiet">
          Parts that deserve their own &ldquo;I have read this&rdquo;, like a
          release of liability or an arbitration clause.
        </p>
        {draft.keySections.map((section, index) => (
          <div className="st-keysection" key={index}>
            <Field
              error={problems.sections[index]}
              label={`Section ${index + 1} title`}
            >
              <Input
                maxLength={160}
                onValueChange={(value) =>
                  updateSection(index, { title: String(value ?? "") })
                }
                value={section.title}
              />
            </Field>
            <Field label={`Section ${index + 1} text`}>
              <Textarea
                onValueChange={(value) =>
                  updateSection(index, { markdown: String(value ?? "") })
                }
                rows={4}
                value={section.markdown}
              />
            </Field>
            <div className="st-keysection__foot">
              <Checkbox
                checked={section.acknowledgementRequired}
                label="Needs its own tap"
                onCheckedChange={(checked) =>
                  updateSection(index, {
                    acknowledgementRequired: checked === true,
                  })
                }
              />
              <Button
                onClick={() =>
                  update({
                    keySections: draft.keySections.filter(
                      (_, at) => at !== index,
                    ),
                  })
                }
                size="sm"
                variant="ghost"
              >
                Remove section {index + 1}
              </Button>
            </div>
          </div>
        ))}
        {draft.keySections.length < 20 ? (
          <div>
            <Button
              onClick={() =>
                update({
                  keySections: [
                    ...draft.keySections,
                    {
                      id: `section-${draft.keySections.length + 1}`,
                      title: "",
                      markdown: "",
                      acknowledgementRequired: true,
                    },
                  ],
                })
              }
              size="sm"
              variant="secondary"
            >
              Add a key section
            </Button>
          </div>
        ) : null}
      </fieldset>

      <div className="st-actions st-actions--bar">
        <Button href={hqHref("settingsWaivers")} variant="ghost">
          Cancel
        </Button>
        <Button type="submit" variant="primary">
          {reviseId ? "Save new version" : "Add to library"}
        </Button>
      </div>
      {confirm.dialog}
    </form>
  );
}
