"use client";

import type { VideoServiceDetailView } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Field,
  Input,
  Notice,
  Select,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { failureMessage, unwrap } from "../setup/setup-result";
import { PageSection } from "../shell/page-header";
import {
  disconnectVideoServiceAction,
  saveVideoServiceAction,
  testVideoServiceAction,
} from "./admin-actions";

const when = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});
const at = (iso: string | null) => (iso ? when.format(new Date(iso)) : null);

const REASON_MIN = 10;

const modelWords: Record<string, string> = {
  "bytedance/seedance-2.0/image-to-video": "Seedance 2.0",
  "bytedance/seedance-2.5/image-to-video": "Seedance 2.5",
  "kling-video/o3/first-last-frame": "Kling O3",
};
const modelName = (model: string) => modelWords[model] ?? model;

type Check = {
  readonly outcome: "accepted" | "rejected" | "unreachable" | "nothing-to-test";
  readonly tested: "pasted" | "saved" | "server-setting" | null;
};

const testedWords = {
  pasted: "the key pasted here",
  saved: "the key saved here",
  "server-setting": "the server setting",
} as const;

const sourceWords = {
  saved: "Saved here",
  "server-setting": "Server setting",
} as const;

const problemWords: Record<
  NonNullable<VideoServiceDetailView["problem"]>,
  string
> = {
  database: "Duna Database didn't answer.",
  "key-not-configured":
    "This server no longer has the key that sealed them (PLATFORM_SECRETS_KEY).",
  "key-invalid":
    "The server setting PLATFORM_SECRETS_KEY isn't a base64-encoded 32-byte key.",
  "key-unavailable":
    "They were sealed with an earlier key that this server doesn't hold (PLATFORM_SECRETS_OLD_KEYS).",
  tampered:
    "They don't open with this server's key: the key changed, or the saved rows were altered.",
  incomplete: "The API key is missing.",
};

/** "Ending in 1a2b", "Saved", or that nothing is saved here. */
function savedWords(field: VideoServiceDetailView["apiToken"]) {
  if (!field.saved) return "Not saved here";
  return field.endingIn ? (
    <>
      Ending in <code className="adm-streams__host">{field.endingIn}</code>
    </>
  ) : (
    "Saved"
  );
}

/**
 * Video service (VAULT): what the connection is, and the three things a
 * Super Admin can do to it: test it, save or replace the pasted API key
 * (asked first, with a reason kept in the audit log), and disconnect.
 *
 * The key field is never pre-filled and is emptied after a save; the
 * server never sends a saved value back.
 */
export function VideoService({
  detail,
}: {
  readonly detail: VideoServiceDetailView;
}) {
  const saved = detail.apiToken.saved;
  return (
    <>
      <PageSection id="video-service-status" title="Connection">
        <ConnectionStatus detail={detail} />
      </PageSection>
      <PageSection
        id="video-service-connect"
        title={saved ? "Replace API key" : "Connect API key"}
      >
        <ConnectForm detail={detail} saved={saved} />
      </PageSection>
      {saved ? (
        <PageSection id="video-service-disconnect" title="Disconnect">
          <Disconnect detail={detail} />
        </PageSection>
      ) : null}
    </>
  );
}

function ConnectionStatus({
  detail,
}: {
  readonly detail: VideoServiceDetailView;
}) {
  return (
    <div className="adm-streams">
      {detail.problem ? (
        <Notice title="The saved values can't be read" tone="danger">
          {problemWords[detail.problem]} The service counts as not connected
          until this is fixed; the server settings are not used in their place.
          Replace the saved values below, or disconnect.
        </Notice>
      ) : null}
      <dl aria-label="Connection" className="adm-facts">
        <div>
          <dt className="td-meta">Status</dt>
          <dd>
            <Chip
              kind="status"
              tone={detail.connected ? "positive" : "attention"}
            >
              {detail.connected ? "Connected" : "Not connected"}
            </Chip>
          </dd>
        </div>
        <div>
          <dt className="td-meta">Source in use</dt>
          <dd>{detail.source ? sourceWords[detail.source] : "None"}</dd>
        </div>
        <div>
          <dt className="td-meta">Connected since</dt>
          <dd>
            {at(detail.connectedSince) ??
              (detail.source === "server-setting"
                ? "Set on the server; no date is kept"
                : "Not connected")}
          </dd>
        </div>
        <div>
          <dt className="td-meta">Last changed by</dt>
          <dd>
            {detail.changedAt
              ? `${detail.changedByName ?? "A Super Admin"} · ${at(detail.changedAt)}`
              : "Nobody yet"}
          </dd>
        </div>
        <div>
          <dt className="td-meta">Last successful check</dt>
          <dd>{at(detail.lastVerifiedAt) ?? "Not checked yet"}</dd>
        </div>
        <div>
          <dt className="td-meta">API key</dt>
          <dd>{savedWords(detail.apiToken)}</dd>
        </div>
        <div>
          <dt className="td-meta">Video model</dt>
          <dd>{modelName(detail.model)}</dd>
        </div>
      </dl>
      {detail.source === "server-setting" ? (
        <p className="adm-quiet">
          The service is connected through the server settings. Values saved
          here are used first, as soon as you save them.
        </p>
      ) : null}
    </div>
  );
}

function CheckResult({ check }: { readonly check: Check | null }) {
  return (
    <div
      aria-label="Connection test"
      aria-live="polite"
      className="adm-streams__verdict"
      role="status"
    >
      {check === null ? (
        <p className="adm-quiet">
          Test connection makes one read-only request to the service. Nothing is
          generated and nothing is charged.
        </p>
      ) : check.outcome === "nothing-to-test" ? (
        <p className="adm-streams__verdict-line">
          <Chip kind="status" tone="attention">
            Nothing to test
          </Chip>
          <span>Paste the API key first.</span>
        </p>
      ) : (
        <>
          <p className="adm-streams__verdict-line">
            <Chip
              kind="status"
              tone={
                check.outcome === "accepted"
                  ? "positive"
                  : check.outcome === "rejected"
                    ? "danger"
                    : "attention"
              }
            >
              {check.outcome === "accepted"
                ? "Not refused"
                : check.outcome === "rejected"
                  ? "Refused"
                  : "No answer"}
            </Chip>
            <span>
              {check.outcome === "accepted"
                ? "The service answered and did not refuse this key. The first real generation is the final proof."
                : check.outcome === "rejected"
                  ? "The service refused this key. Copy it again from the Higgsfield console and paste it as-is."
                  : "The service didn't answer. Nothing was changed; try again in a minute."}
            </span>
          </p>
          {check.tested ? (
            <p className="td-meta">Tested: {testedWords[check.tested]}.</p>
          ) : null}
        </>
      )}
    </div>
  );
}

function ConnectForm({
  detail,
  saved,
}: {
  readonly detail: VideoServiceDetailView;
  readonly saved: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [apiToken, setApiToken] = useState("");
  const [model, setModel] = useState(detail.savedModel ?? "");
  const [reason, setReason] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  const token = apiToken.trim();
  const modelChanged = model !== (detail.savedModel ?? "");
  const complete = saved ? Boolean(token || modelChanged) : Boolean(token);
  const ready =
    detail.saving.available && complete && reason.trim().length >= REASON_MIN;

  const test = async () => {
    setTesting(true);
    setTestError(null);
    try {
      setCheck(unwrap(await testVideoServiceAction({ apiToken: token })));
      router.refresh();
    } catch (error) {
      setCheck(null);
      setTestError(
        failureMessage(
          error,
          "The test didn't run. Nothing was changed; try again.",
        ),
      );
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (!ready) return;
    const fields = [
      ...(token ? ["API key"] : []),
      ...(modelChanged ? ["video model"] : []),
    ].join(", ");
    const outcome = await confirm.run({
      tier: "confirm",
      title: saved
        ? "Replace the saved video service settings?"
        : "Connect the video service with this API key?",
      description: `Changes: ${fields}. ${reason.trim()}`,
      affected:
        "Card backgrounds, logo improvement, player media and offer covers use it from the next request. The key is sealed in Duna Database and never shown again.",
      verb: saved ? "Replace" : "Save and connect",
      cancelLabel: "Not yet",
      agentConfirm: `Saves the video service connection (${fields})`,
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await saveVideoServiceAction({
            apiToken: token,
            model: modelChanged ? model : undefined,
            reason,
            idempotencyKey,
          }),
        ),
      success: saved ? "Saved settings replaced" : "API key saved",
      report,
    });
    if (outcome.status === "done") {
      // Never keep a pasted value on the page after it is saved.
      setApiToken("");
      setReason("");
      setCheck(outcome.result.check);
      router.refresh();
    }
  };

  return (
    <form
      className="adm-streams adm-streams__form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {confirm.dialog}
      {detail.saving.available ? null : (
        <Notice title="Saving here isn't available yet" tone="attention">
          {detail.saving.reason === "key-not-configured"
            ? `The server setting ${detail.saving.setting} isn't set. `
            : `The server setting ${detail.saving.setting} is set, but it isn't a base64-encoded 32-byte key. `}
          It is the key that seals what you paste here. Set it once on Duna
          Hosting, for HQ and for Web, then come back. You can still test values
          below.
        </Notice>
      )}
      <Field
        hint={
          saved
            ? "Paste the API key copied from console.higgsfield.ai. Paste it as-is. Leave it empty to keep the saved one."
            : "Paste the API key copied from console.higgsfield.ai. Paste it as-is."
        }
        label="API key"
      >
        <Input
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          data-1p-ignore
          maxLength={600}
          name="video-service-api-key"
          onChange={(event) => setApiToken(event.currentTarget.value)}
          spellCheck={false}
          type="password"
          value={apiToken}
        />
      </Field>
      <Field
        hint="The video model that animates card backgrounds."
        label="Video model"
        optional
      >
        <Select
          onValueChange={(value) => setModel(value ?? "")}
          options={[
            {
              value: "",
              label: `Default (${modelName(detail.models[0] ?? detail.model)})`,
            },
            ...detail.models.map((value) => ({
              value,
              label: modelName(value),
            })),
          ]}
          value={model}
        />
      </Field>
      <CheckResult check={check} />
      {testError ? (
        <Notice role="alert" tone="danger">
          {testError}
        </Notice>
      ) : null}
      <Field
        hint={`Kept in the audit log with your name and which values changed, never the values. At least ${REASON_MIN} characters.`}
        label="Reason for saving"
      >
        <Textarea
          maxLength={500}
          onChange={(event) => setReason(event.currentTarget.value)}
          rows={2}
          value={reason}
        />
      </Field>
      <div className="adm-actions">
        <Button
          disabled={confirm.open}
          loading={testing}
          onClick={() => void test()}
          type="button"
          variant="secondary"
        >
          Test connection
        </Button>
        <Button
          disabled={!ready}
          loading={confirm.open}
          type="submit"
          variant="primary"
        >
          {saved ? "Replace" : "Save"}
        </Button>
      </div>
    </form>
  );
}

function Disconnect({ detail }: { readonly detail: VideoServiceDetailView }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [reason, setReason] = useState("");
  const after = detail.serverSettingPresent
    ? "The server setting takes over, so the service stays connected through it."
    : "No server setting exists, so card backgrounds, logo improvement, player media and offer covers stop until a key is saved again.";

  const disconnect = async () => {
    const outcome = await confirm.run({
      tier: "confirm",
      destructive: true,
      title: "Disconnect the video service?",
      description: reason.trim(),
      affected: `The saved API key and video model are deleted from Duna Database. ${after}`,
      verb: "Disconnect",
      cancelLabel: "Not yet",
      agentConfirm: "Deletes the saved video service connection",
      perform: async ({ idempotencyKey }) =>
        unwrap(await disconnectVideoServiceAction({ reason, idempotencyKey })),
      success: detail.serverSettingPresent
        ? "Disconnected. The server settings are in use."
        : "Disconnected",
      report,
    });
    if (outcome.status === "done") {
      setReason("");
      router.refresh();
    }
  };

  return (
    <div className="adm-streams adm-streams__form">
      {confirm.dialog}
      <p className="adm-quiet">Deletes the values saved here. {after}</p>
      <Field
        hint={`Kept in the audit log. At least ${REASON_MIN} characters.`}
        label="Reason for disconnecting"
      >
        <Textarea
          maxLength={500}
          onChange={(event) => setReason(event.currentTarget.value)}
          rows={2}
          value={reason}
        />
      </Field>
      <div className="adm-actions">
        <Button
          disabled={reason.trim().length < REASON_MIN}
          loading={confirm.open}
          onClick={() => void disconnect()}
          type="button"
          variant="danger"
        >
          Disconnect
        </Button>
      </div>
    </div>
  );
}
