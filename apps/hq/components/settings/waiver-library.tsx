"use client";

import type { WaiverWorkspace } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyFirstUse,
} from "@duna/ui/tideline";
import { useState } from "react";
import { signerSentence, validityLabel, whereRequired } from "./settings-model";
import { WaiverText } from "./waiver-text";

type LibraryWaiver = WaiverWorkspace["documents"][number];

const statusWords: Record<LibraryWaiver["status"], string> = {
  active: "In use",
  draft: "Draft",
  archived: "Retired",
};

/**
 * The club's waivers: each with its version, who signs, how long a
 * signature lasts and where it is required, a preview of what a signer
 * sees, and (for people who may change it) "New version". Signatures stay
 * tied to the exact version that was signed.
 */
export function WaiverLibrary({
  waivers,
  canChange,
}: {
  readonly waivers: WaiverWorkspace;
  readonly canChange: boolean;
}) {
  const [previewing, setPreviewing] = useState<LibraryWaiver>();
  if (waivers.documents.length === 0) {
    return (
      <EmptyFirstUse
        action={
          canChange ? (
            <Button href={hqHref("settingsWaiverNew")} variant="primary">
              Add a waiver
            </Button>
          ) : undefined
        }
        description={
          canChange
            ? "Add your waiver once, then require it for members, for anyone booking, or for chosen offerings."
            : "Nobody has added a waiver for this club yet."
        }
        icon="waiver"
        title="No waivers yet"
      />
    );
  }
  return (
    <>
      <ul aria-label="Waivers" className="st-rows">
        {waivers.documents.map((waiver) => (
          <li className="st-row st-row--waiver" key={waiver.id}>
            <div className="st-row__text">
              <p className="st-row__label">
                {waiver.title}
                <Chip
                  tone={waiver.status === "active" ? "positive" : "neutral"}
                >
                  {statusWords[waiver.status]}
                </Chip>
              </p>
              <p className="st-row__description">{signerSentence(waiver)}</p>
              <p className="st-row__meta">
                <span className="td-num">
                  {waiver.version
                    ? `Version ${waiver.version}`
                    : "No version yet"}
                </span>
                <span>{validityLabel(waiver.signatureValidityDays)}</span>
                {whereRequired(waiver.assignments).map((where) => (
                  <Chip key={where} kind="taxonomy">
                    {where}
                  </Chip>
                ))}
              </p>
            </div>
            <div className="st-row__buttons">
              <Button
                onClick={() => setPreviewing(waiver)}
                size="sm"
                variant="secondary"
              >
                Preview
              </Button>
              {canChange ? (
                <Button
                  href={`${hqHref("settingsWaiverNew")}?revise=${encodeURIComponent(waiver.id)}`}
                  size="sm"
                  variant="ghost"
                >
                  New version
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <Dialog
        onOpenChange={(open) => {
          if (!open) setPreviewing(undefined);
        }}
        open={Boolean(previewing)}
      >
        {previewing ? (
          <DialogContent
            className="st-preview"
            description="What a player or parent sees when this waiver is required. Nothing is signed or recorded here."
            title={`Preview: ${previewing.title}`}
          >
            <WaiverPreview waiver={previewing} />
            <DialogActions>
              <DialogClose>Close preview</DialogClose>
            </DialogActions>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}

/** The signing steps, in order, with the saved text and rules. */
function WaiverPreview({ waiver }: { readonly waiver: LibraryWaiver }) {
  const sections = waiver.keySections.filter(
    (section) => section.acknowledgementRequired,
  );
  return (
    <ol className="st-steps">
      <li>
        <p className="st-steps__title">Read the whole waiver</p>
        <div className="st-preview__reader" tabIndex={0}>
          <WaiverText markdown={waiver.markdown ?? ""} />
        </div>
        <p className="st-quiet">
          The next step unlocks once they reach the end.
        </p>
      </li>
      <li>
        <p className="st-steps__title">
          {sections.length
            ? `Confirm the ${sections.length} key section${sections.length === 1 ? "" : "s"}`
            : "Confirm they read it"}
        </p>
        {sections.length ? (
          <ul className="st-steps__list">
            {sections.map((section) => (
              <li key={section.id}>I have read: {section.title}</li>
            ))}
          </ul>
        ) : (
          <p className="st-quiet">One tap: I have read the full waiver.</p>
        )}
      </li>
      <li>
        <p className="st-steps__title">
          {waiver.requiresSignature
            ? "Sign with their full legal name"
            : "Record that they agree"}
        </p>
        <p className="st-quiet">{signerSentence(waiver)}</p>
      </li>
    </ol>
  );
}
