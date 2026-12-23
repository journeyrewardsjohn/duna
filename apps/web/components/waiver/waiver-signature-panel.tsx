"use client";

/**
 * The participation waiver a person signs after a purchase, or from the link
 * at `/waivers/complete`. The steps are the ones the record needs, unchanged:
 * the full document shown inline and scrolled to its end, the key sections
 * verified, the typed legal name where a signature is required, then one
 * press to sign. Another required signer gets a link to finish their part.
 */
import type { WaiverRequirement } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import { Button, Field, FilterChip, Input, Notice } from "@duna/ui/tideline";
import { useEffect, useRef, useState, useTransition } from "react";
import { executeWaiverAction } from "@/app/(next)/(site)/clubs/[slug]/products/[productSlug]/checkout/actions";
import { MarkdownContent } from "./markdown-content";

type SignerRole =
  "adult-player" | "parent-or-guardian" | "player-acknowledgement";

function signerLabel(role: SignerRole): string {
  return role === "parent-or-guardian"
    ? "parent or guardian"
    : role === "player-acknowledgement"
      ? "player"
      : "adult player";
}

export function WaiverSignaturePanel({
  organizationId,
  requirements,
  onSigned,
  onRecorded,
  title = "Complete the participation waiver",
  lead = "Required before participation. Your purchase is confirmed. Complete this before the player arrives or takes part in the activity.",
  signedMessage = "Signature recorded. This participant is cleared to take part.",
}: {
  readonly organizationId: string;
  readonly requirements: readonly WaiverRequirement[];
  readonly onSigned?: () => void;
  /** After any signature, with who still has to sign. */
  readonly onRecorded?: (remaining: readonly SignerRole[]) => void;
  /** The panel's own words, when it is signed before anything is paid. */
  readonly title?: string;
  readonly lead?: string;
  readonly signedMessage?: string;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [scrolledToEnd, setScrolledToEnd] = useState(false);
  const [verified, setVerified] = useState(false);
  const [typedLegalName, setTypedLegalName] = useState("");
  const [remainingSignerRoles, setRemainingSignerRoles] = useState<
    readonly SignerRole[]
  >([]);
  const [message, setMessage] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const readerRef = useRef<HTMLDivElement>(null);
  const requirement = requirements[currentIndex];
  const documentId = requirement?.documentId;
  // A document that fits the reader has nothing to scroll: it is all in view.
  useEffect(() => {
    const reader = readerRef.current;
    if (documentId && reader && reader.scrollHeight - reader.clientHeight < 8)
      setScrolledToEnd(true);
  }, [documentId]);
  if (!requirement) return null;
  const requiredSections = requirement.keySections.filter(
    (section) => section.acknowledgementRequired,
  );
  const sectionNames = requiredSections.map((section) => section.title);
  const verificationLabel = sectionNames.length
    ? `I verify I read ${sectionNames.join(", ")}.`
    : "I verify I read the full waiver.";
  const canSign =
    scrolledToEnd &&
    verified &&
    (!requirement.requiresSignature || typedLegalName.trim().length >= 3);
  const supportsShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const changeRequirement = (index: number) => {
    setCurrentIndex(index);
    setScrolledToEnd(false);
    setVerified(false);
    setTypedLegalName("");
    setRemainingSignerRoles([]);
    setMessage(undefined);
    setFailed(false);
    readerRef.current?.scrollTo({ top: 0 });
  };

  const completionUrl = () => {
    const url = new URL("/waivers/complete", window.location.origin);
    url.searchParams.set("organizationId", organizationId);
    url.searchParams.set("waiverDocumentId", requirement.documentId);
    url.searchParams.set("subjectPersonId", requirement.subjectPersonId);
    return url.toString();
  };

  const shareCompletionLink = async (role: SignerRole) => {
    const url = completionUrl();
    const text = `Please complete the ${requirement.title} for ${signerLabel(role)} eligibility.`;
    try {
      if (supportsShare) {
        await navigator.share({ title: requirement.title, text, url });
        setMessage("Secure completion link shared.");
      } else {
        await navigator.clipboard.writeText(url);
        setMessage(
          "Secure completion link copied. Send it to the required signer.",
        );
      }
    } catch {
      // The signer can continue here if they dismiss their share sheet.
    }
  };

  const sign = () => {
    if (!canSign) return;
    setMessage(undefined);
    setFailed(false);
    startTransition(async () => {
      const response = await executeWaiverAction({
        organizationId,
        waiverDocumentId: requirement.documentId,
        subjectPersonId: requirement.subjectPersonId,
        typedLegalName: requirement.requiresSignature
          ? typedLegalName
          : undefined,
        acknowledgedSectionIds: requiredSections.map((section) => section.id),
      });
      if (!response.ok) {
        setMessage(response.error);
        setFailed(true);
        return;
      }
      setRemainingSignerRoles(response.result.remainingSignerRoles);
      setMessage(
        response.result.remainingSignerRoles.length
          ? "Your signature is recorded. Another required signer can complete their part from the link below."
          : signedMessage,
      );
      onRecorded?.(response.result.remainingSignerRoles);
      if (response.result.remainingSignerRoles.length === 0) onSigned?.();
    });
  };

  return (
    <section aria-label="Participation waiver" className="wv">
      <header className="wv__head">
        <Icon name="waiver" />
        <div>
          <h2>{title}</h2>
          <p>{lead}</p>
        </div>
      </header>
      {requirements.length > 1 && (
        <div aria-label="Documents to sign" className="wv__tabs" role="group">
          {requirements.map((item, index) => (
            <FilterChip
              key={item.documentId}
              onPressedChange={() => changeRequirement(index)}
              pressed={index === currentIndex}
            >
              {item.complete ? "Signed: " : ""}
              {item.title}
            </FilterChip>
          ))}
        </div>
      )}
      <div
        aria-label={`${requirement.title}: full text`}
        className="wv__reader"
        onScroll={(event) => {
          const target = event.currentTarget;
          if (
            target.scrollHeight - target.scrollTop - target.clientHeight <
            8
          ) {
            setScrolledToEnd(true);
          }
        }}
        ref={readerRef}
        role="region"
        tabIndex={0}
      >
        <MarkdownContent className="wv-doc">
          {requirement.markdown}
        </MarkdownContent>
      </div>
      <p aria-live="polite" className="wv__status">
        <Icon name={scrolledToEnd ? "check" : "info"} size="inline" />
        <span>
          {scrolledToEnd
            ? "Full document reviewed. Verify the key sections to continue."
            : "Scroll to the end of the full waiver to continue."}
        </span>
      </p>
      {!verified ? (
        <div className="wv__actions">
          <Button
            disabled={!scrolledToEnd}
            icon={<Icon name="check" />}
            onClick={() => setVerified(true)}
            variant="secondary"
          >
            {verificationLabel}
          </Button>
        </div>
      ) : (
        <p className="wv__status" role="status">
          <Icon name="success" size="inline" />
          <span>
            Key sections verified. Add the legal name for the final signature.
          </span>
        </p>
      )}
      {verified && requirement.requiresSignature && (
        <Field label="Type your full legal name to sign">
          <Input
            autoComplete="name"
            onValueChange={(value) => setTypedLegalName(String(value ?? ""))}
            placeholder="Full legal name"
            value={typedLegalName}
          />
        </Field>
      )}
      {verified && (
        <div className="wv__actions">
          <Button
            data-agent-confirm={`Signs ${requirement.title}`}
            disabled={!canSign}
            loading={pending}
            onClick={sign}
            variant="primary"
          >
            {requirement.requiresSignature
              ? "Sign and agree"
              : "Record acknowledgement"}
          </Button>
        </div>
      )}
      {remainingSignerRoles.length > 0 && (
        <div className="wv__share">
          <strong>Another signature is required</strong>
          <p>
            Send a secure link to finish this player’s waiver on web or Duna.
          </p>
          <div className="wv__actions">
            {remainingSignerRoles.map((role) => (
              <Button
                icon={<Icon name={supportsShare ? "send" : "connect"} />}
                key={role}
                onClick={() => void shareCompletionLink(role)}
                size="sm"
                variant="secondary"
              >
                Send to {signerLabel(role)}
              </Button>
            ))}
          </div>
        </div>
      )}
      {message ? (
        <Notice
          role={failed ? "alert" : "status"}
          tone={failed ? "danger" : "positive"}
        >
          {message}
        </Notice>
      ) : null}
    </section>
  );
}
