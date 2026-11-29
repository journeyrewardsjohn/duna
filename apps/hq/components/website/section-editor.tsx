"use client";

import { Button, Field, Input, Textarea, useAction } from "@duna/ui/tideline";
import { Icon } from "@duna/ui/icons";
import { useState } from "react";
import { saveSectionAction } from "@/app/(next)/(hq)/website/actions";
import {
  checkFields,
  FIELD_LIMITS,
  readSection,
  readTop,
  type SectionFields,
  type SectionRef,
  type TopFields,
  type WebsiteDocument,
} from "./website-model";
import { messageOf, reportFailure, unwrap } from "./website-result";

type Fields = Partial<TopFields & SectionFields>;

/**
 * Edits one section's words directly. The preview follows each keystroke;
 * Save keeps it as an unpublished change (single flight: a double press
 * saves once). Nothing is published from here.
 */
export function SectionEditor({
  siteId,
  baseVersionId,
  document,
  sectionRef,
  sectionKey,
  canEdit,
  onChange,
  onClose,
  onPreview,
}: {
  readonly siteId: string;
  readonly baseVersionId: string;
  readonly document: WebsiteDocument;
  readonly sectionRef: SectionRef;
  readonly sectionKey: string;
  readonly canEdit: boolean;
  /** The words as typed, for the preview; undefined when cancelled or saved. */
  readonly onChange: (fields: Fields | undefined) => void;
  readonly onClose: (saved: boolean) => void;
  /** On a phone: look at the change in the preview. */
  readonly onPreview: () => void;
}) {
  const initial: Fields =
    sectionRef.kind === "top"
      ? readTop(document)
      : (readSection(document, sectionRef) ?? { heading: "", body: "" });
  const [fields, setFields] = useState<Fields>(initial);
  const [problems, setProblems] = useState<
    Partial<Record<keyof Fields, string>>
  >({});
  const [failure, setFailure] = useState<string>();
  const dirty = JSON.stringify(fields) !== JSON.stringify(initial);

  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveSectionAction(
          { siteId, section: sectionKey, baseVersionId, fields },
          idempotencyKey,
        ),
      ),
    {
      messages: { success: "Saved. Not published yet" },
      onSuccess: () => {
        onChange(undefined);
        onClose(true);
      },
      onError: (error) =>
        setFailure(messageOf(error, "Nothing was saved. Try again.")),
      report: reportFailure("hq.website.edit_failed"),
    },
  );

  const set = (key: keyof Fields, value: string) => {
    const next = { ...fields, [key]: value };
    setFields(next);
    setProblems((current) => ({ ...current, [key]: undefined }));
    setFailure(undefined);
    onChange(next);
  };

  const field = (
    key: keyof Fields,
    label: string,
    multiline: boolean,
    hint?: string,
  ) => (
    <Field error={problems[key]} hint={hint} label={label}>
      {multiline ? (
        <Textarea
          disabled={!canEdit}
          maxLength={FIELD_LIMITS[key]}
          name={key}
          onChange={(event) => set(key, event.currentTarget.value)}
          rows={key === "body" ? 7 : 3}
          value={fields[key] ?? ""}
        />
      ) : (
        <Input
          disabled={!canEdit}
          maxLength={FIELD_LIMITS[key]}
          name={key}
          onChange={(event) => set(key, event.currentTarget.value)}
          value={fields[key] ?? ""}
        />
      )}
    </Field>
  );

  return (
    <form
      aria-label={
        sectionRef.kind === "top"
          ? "Edit the headline and introduction"
          : `Edit ${initial.heading ?? "section"}`
      }
      className="ws-editor-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const found = checkFields(fields);
        if (Object.keys(found).length) {
          setProblems(found);
          return;
        }
        void save.run();
      }}
    >
      <button
        className="ws-back"
        onClick={() => {
          onChange(undefined);
          onClose(false);
        }}
        type="button"
      >
        <Icon name="chevron-left" size="inline" />
        All sections
      </button>
      {sectionRef.kind === "top" ? (
        <>
          {field(
            "headline",
            "Headline",
            false,
            "The first words on the home page.",
          )}
          {field("introduction", "Introduction", true)}
          {field(
            "actionLabel",
            "Button",
            false,
            "Opens your club on Duna, where people book and join.",
          )}
        </>
      ) : (
        <>
          {field("heading", "Heading", false)}
          {field("body", "Text", true)}
        </>
      )}
      {failure ? (
        <p className="ws-error" role="alert">
          <Icon name="alert" size="inline" />
          {failure}
        </p>
      ) : null}
      <div className="ws-editor-form__actions">
        <Button
          className="ws-compact-only"
          onClick={onPreview}
          type="button"
          variant="ghost"
        >
          See it in the preview
        </Button>
        <Button
          disabled={!dirty || !canEdit}
          loading={save.pending}
          type="submit"
          variant="primary"
        >
          Save change
        </Button>
      </div>
      <p className="ws-quiet">
        Saved changes wait for Publish. Visitors don&apos;t see them until then.
      </p>
    </form>
  );
}
