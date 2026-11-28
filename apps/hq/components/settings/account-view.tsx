"use client";

import type { AccountDeletionReadiness } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  Chip,
  Field,
  Notice,
  Textarea,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  cancelAccountDeletionAction,
  exportMyDataAction,
  requestAccountDeletionAction,
} from "@/app/(next)/(hq)/account/actions";
import {
  deletionBlockers,
  deletionRequestLabel,
  formatDate,
} from "./settings-model";
import { failureMessage, unwrap } from "./settings-result";

/**
 * Signing in and out. HQ never shows a password field: the password and
 * sign-in methods live on Duna's sign-in screen, which signing out returns
 * to.
 */
export function SignInSection({
  email,
  authConfigured,
}: {
  readonly email?: string;
  readonly authConfigured: boolean;
}) {
  if (!authConfigured) {
    return (
      <p className="st-quiet">
        Sign-in isn&apos;t set up on this server, so there is nothing to sign in
        or out of. Duna support sets it up for production.
      </p>
    );
  }
  return (
    <div className="st-form">
      <p className="st-value">
        <span className="st-value__label">Signed in as</span>
        {email ?? "your Duna account"}
      </p>
      <p className="st-quiet">
        Your password and how you sign in are managed on Duna&apos;s sign-in
        screen, never in HQ. Sign out, then choose how to sign in there to
        change them.
      </p>
      <div className="st-actions">
        <SignOut />
      </div>
    </div>
  );
}

function SignOut() {
  const { signOut } = useAuth();
  const [pending, setPending] = useState(false);
  return (
    <Button
      loading={pending}
      onClick={async () => {
        setPending(true);
        try {
          await signOut({
            returnTo: new URL("/sign-in", window.location.origin).toString(),
          });
        } finally {
          setPending(false);
        }
      }}
      variant="secondary"
    >
      Sign out
    </Button>
  );
}

/** Download a copy of everything Duna holds about the person, as a file. */
export function DataExport({ available }: { readonly available: boolean }) {
  const download = useAction(async () => unwrap(await exportMyDataAction()), {
    onSuccess: ({ json }) => {
      const url = URL.createObjectURL(
        new Blob([json], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `duna-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    },
    messages: {
      success: "Your data is downloading",
      error: (error) =>
        failureMessage(error, "Your data couldn't be gathered. Try again."),
    },
    report,
  });
  if (!available) {
    return (
      <p className="st-quiet">
        Downloading your data isn&apos;t available yet.
      </p>
    );
  }
  return (
    <div className="st-form">
      <p className="st-lead">
        One file with the personal data Duna holds about you today, to keep or
        to take elsewhere.
      </p>
      <div className="st-actions">
        <Button {...download.buttonProps} variant="secondary">
          Download my data
        </Button>
      </div>
    </div>
  );
}

interface OpenRequest {
  readonly status: string;
  readonly requestedAt: string;
}

/**
 * Deleting the account: what stops it, then a request that restates
 * exactly what happens and is confirmed deliberately. Duna reviews a
 * request before anything is deleted, and it can be cancelled until then
 * (not while a legal hold applies).
 */
export function AccountDeletion({
  readiness,
  openRequest,
  available,
  timeZone,
}: {
  readonly readiness: AccountDeletionReadiness;
  readonly openRequest?: OpenRequest;
  readonly available: boolean;
  readonly timeZone: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [reviewing, setReviewing] = useState(false);
  const [reason, setReason] = useState("");
  const [forfeit, setForfeit] = useState(false);
  const blockers = deletionBlockers(readiness);
  const credits = readiness.totalOrganizationCredits;
  const ready =
    readiness.canRequestDeletion && (credits === 0 || forfeit) && available;

  if (!available) {
    return (
      <p className="st-quiet">
        Deleting your account from HQ isn&apos;t available yet. Ask Duna
        support.
      </p>
    );
  }

  if (openRequest) {
    const cancel = () =>
      void confirm
        .run({
          tier: "confirm",
          title: "Cancel your deletion request?",
          description:
            "Your account stays as it is and Duna stops reviewing the request.",
          verb: "Cancel deletion request",
          cancelLabel: "Keep the request",
          agentConfirm: "Cancels the person's account deletion request",
          perform: async ({ idempotencyKey }) =>
            unwrap(await cancelAccountDeletionAction({ idempotencyKey })),
          success: "Deletion request cancelled. Your account stays.",
          report,
        })
        .then((outcome) => {
          if (outcome.status === "done") router.refresh();
        });
    return (
      <div className="st-form">
        <p className="st-value">
          <span className="st-value__label">Request</span>
          <Chip tone="warning">{deletionRequestLabel(openRequest.status)}</Chip>
          <span className="td-num">
            Asked {formatDate(openRequest.requestedAt, timeZone)}
          </span>
        </p>
        {openRequest.status === "legal-hold" ? (
          <p className="st-quiet">
            A legal hold applies, so this request can&apos;t be cancelled or
            finished yet. Duna support can tell you more.
          </p>
        ) : (
          <div className="st-actions">
            <Button onClick={cancel} variant="secondary">
              Cancel the request
            </Button>
          </div>
        )}
        {confirm.dialog}
      </div>
    );
  }

  const request = () =>
    void confirm
      .run({
        tier: "strong",
        destructive: true,
        title: "Ask Duna to delete your account?",
        description:
          "Duna checks the request, then deletes your profile and personal data. Records the law requires are kept only in restricted form.",
        scope:
          "Your personal Duna account, in HQ and in the Duna app, for every club you belong to",
        consequence:
          credits > 0
            ? `${credits.toLocaleString("en-US")} club credits are given up. Once Duna finishes, the account can't be brought back. Until then you can cancel the request here.`
            : "Once Duna finishes, the account can't be brought back. Until then you can cancel the request here.",
        verb: "Request account deletion",
        cancelLabel: "Keep my account",
        agentConfirm: "Asks Duna to delete the signed-in person's account",
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await requestAccountDeletionAction({
              reason,
              forfeitOrganizationCredits: forfeit,
              idempotencyKey,
            }),
          ),
        success:
          "Deletion requested. Duna reviews it before anything is deleted.",
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setReviewing(false);
          router.refresh();
        }
      });

  if (!reviewing) {
    return (
      <div className="st-form">
        <p className="st-lead">
          Deleting your account removes your profile and personal data from
          Duna. Duna checks money, memberships and clubs you own first.
        </p>
        <div className="st-actions">
          <Button onClick={() => setReviewing(true)} variant="secondary">
            See what deleting needs
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="st-form">
      {blockers.length ? (
        <Notice title="Sort these out first" tone="warning">
          <ul className="st-list">
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </Notice>
      ) : (
        <Notice tone="info">Nothing stops a deletion request.</Notice>
      )}
      {credits > 0 ? (
        <Checkbox
          checked={forfeit}
          disabled={!readiness.canRequestDeletion}
          label={`I understand I give up ${credits.toLocaleString("en-US")} club credits, as the club's terms and the law allow.`}
          onCheckedChange={(checked) => setForfeit(checked === true)}
        />
      ) : null}
      <Field
        hint="Kept with your request."
        label="Anything we should know?"
        optional
      >
        <Textarea
          maxLength={1_000}
          onValueChange={(value) => setReason(String(value ?? ""))}
          rows={3}
          value={reason}
        />
      </Field>
      <div className="st-actions">
        <Button
          onClick={() => {
            setReviewing(false);
            setForfeit(false);
          }}
          variant="ghost"
        >
          Not now
        </Button>
        <Button disabled={!ready} onClick={request} variant="danger">
          Delete my account
        </Button>
      </div>
      {confirm.dialog}
    </div>
  );
}
