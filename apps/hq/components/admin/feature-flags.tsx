"use client";

import type {
  DemoDataControl,
  FeatureFlagCollection,
  FeatureFlagSummary,
} from "@duna/api";
import type { OrganizationSummary } from "@duna/core";
import { featureFlagKeys, featureFlagRegistry } from "@duna/core/flags";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Notice,
  Select,
  Switch,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageSection } from "@/components/shell/page-header";
import { unwrap } from "../setup/setup-result";
import {
  createFeatureFlagAction,
  setDemoDataAction,
  updateFeatureFlagAction,
} from "./admin-actions";

/**
 * Feature flags and the demo dataset (H-LAST-2). Every platform
 * administrator reads them; only a Super Admin changes them, with a reason
 * that is written to the audit log and a question before anything changes.
 */

const failed = (event: string) => (error: unknown) =>
  void report(error, { event });

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));

function scopeWords(flag: FeatureFlagSummary): string {
  if (flag.organizationName && flag.market)
    return `${flag.organizationName}, ${flag.market}`;
  return flag.organizationName ?? flag.market ?? "Everywhere";
}

const isJsonObject = (source: string) => {
  try {
    const parsed: unknown = JSON.parse(source.trim() || "{}");
    return (
      Boolean(parsed) && typeof parsed === "object" && !Array.isArray(parsed)
    );
  } catch {
    return false;
  }
};

/** The fields every flag change shares: its settings and why. */
function ReasonFields({
  configuration,
  onConfiguration,
  reason,
  onReason,
  tried,
  reasonHint,
}: {
  readonly configuration?: string;
  readonly onConfiguration?: (value: string) => void;
  readonly reason: string;
  readonly onReason: (value: string) => void;
  readonly tried: boolean;
  readonly reasonHint: string;
}) {
  return (
    <>
      {configuration !== undefined && onConfiguration ? (
        <Field
          error={
            tried && !isJsonObject(configuration)
              ? 'This must be a JSON object, like {} or {"limit": 5}.'
              : undefined
          }
          hint="A JSON object the feature reads. Leave {} for none."
          label="Settings"
        >
          <Textarea
            onChange={(event) => onConfiguration(event.currentTarget.value)}
            rows={5}
            spellCheck={false}
            value={configuration}
          />
        </Field>
      ) : null}
      <Field
        error={
          tried && reason.trim().length < 10
            ? "Give a reason of at least 10 characters."
            : undefined
        }
        hint={reasonHint}
        label="Reason"
      >
        <Textarea
          maxLength={500}
          onChange={(event) => onReason(event.currentTarget.value)}
          rows={2}
          value={reason}
        />
      </Field>
    </>
  );
}

// ── One flag ─────────────────────────────────────────────────────────────────

function ChangeFlag({
  flag,
  onDone,
}: {
  readonly flag: FeatureFlagSummary;
  readonly onDone: () => void;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(flag.enabled);
  const [configuration, setConfiguration] = useState(
    JSON.stringify(flag.configuration, null, 2),
  );
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const scope = scopeWords(flag);
  const review = () => {
    setTried(true);
    if (reason.trim().length < 10 || !isJsonObject(configuration)) return;
    void inline
      .run({
        tier: "strong",
        destructive: !enabled && flag.enabled,
        title: `${enabled ? "Turn on" : flag.enabled ? "Turn off" : "Keep off"} ${flag.key}?`,
        description: `${flag.key} will be ${enabled ? "on" : "off"} for: ${scope}.`,
        scope,
        affected:
          "It takes effect at once for everyone in that scope. Nobody is sent a message.",
        consequence: `Your name, the time and this reason go to the audit log: “${reason.trim()}”`,
        verb: enabled ? `Save ${flag.key} as on` : `Save ${flag.key} as off`,
        cancelLabel: "Go back",
        agentConfirm: `Sets the feature flag ${flag.key} to ${enabled ? "on" : "off"} for ${scope}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await updateFeatureFlagAction({
              flagId: flag.id,
              enabled,
              configuration,
              reason,
              idempotencyKey,
            }),
          ),
        success: (result) =>
          `${result.key} is ${result.enabled ? "on" : "off"} for ${scope}`,
        report: failed("hq.admin.flag_update_failed"),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setOpen(false);
        setReason("");
        setTried(false);
        onDone();
      });
  };
  return (
    <>
      <Button onClick={() => setOpen(true)} size="sm" variant="secondary">
        Change {flag.key}
      </Button>
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description={`Scope: ${scope}. Last changed ${when(flag.updatedAt)}${flag.updatedByName ? ` by ${flag.updatedByName}` : ""}.`}
          title={`Change ${flag.key}`}
        >
          <ConfirmSlot confirm={inline}>
            <div className="adm-form">
              <Switch
                checked={enabled}
                description="Off is the kill switch: the feature stops for this scope."
                label={`${flag.key} is on`}
                onCheckedChange={setEnabled}
              />
              <ReasonFields
                configuration={configuration}
                onConfiguration={setConfiguration}
                onReason={setReason}
                reason={reason}
                reasonHint="Why this is changing. Written to the audit log."
                tried={tried}
              />
              <DialogActions>
                <DialogClose>Close</DialogClose>
                <Button onClick={review} variant="primary">
                  Review
                </Button>
              </DialogActions>
            </div>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── A new flag ───────────────────────────────────────────────────────────────

function NewFlag({
  organizations,
  onDone,
}: {
  readonly organizations: readonly OrganizationSummary[];
  readonly onDone: () => void;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [market, setMarket] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [configuration, setConfiguration] = useState("{}");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const keyOk = /^[a-z0-9][a-zA-Z0-9._-]*$/.test(key.trim());
  const known = (featureFlagKeys as readonly string[]).includes(key.trim())
    ? featureFlagRegistry[key.trim() as (typeof featureFlagKeys)[number]]
    : undefined;
  const scope =
    [
      organizations.find((item) => item.id === organizationId)?.name,
      market.trim(),
    ]
      .filter(Boolean)
      .join(", ") || "Everywhere";
  const review = () => {
    setTried(true);
    if (!keyOk || reason.trim().length < 10 || !isJsonObject(configuration))
      return;
    void inline
      .run({
        tier: "strong",
        title: `Create ${key.trim()}, ${enabled ? "on" : "off"}?`,
        description: `A flag for ${key.trim()} is created ${enabled ? "on" : "off"} for: ${scope}. A narrower scope overrides a wider one.`,
        scope,
        affected:
          "It takes effect at once for everyone in that scope. Nobody is sent a message.",
        consequence: `Your name, the time and this reason go to the audit log: “${reason.trim()}”`,
        verb: `Create the flag ${enabled ? "on" : "off"}`,
        cancelLabel: "Go back",
        agentConfirm: `Creates the feature flag ${key.trim()} ${enabled ? "on" : "off"} for ${scope}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await createFeatureFlagAction({
              key,
              organizationId,
              market,
              enabled,
              configuration,
              reason,
              idempotencyKey,
            }),
          ),
        success: (result) =>
          `${result.key} was created ${result.enabled ? "on" : "off"} for ${scope}`,
        report: failed("hq.admin.flag_create_failed"),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setOpen(false);
        setKey("");
        setOrganizationId("");
        setMarket("");
        setEnabled(false);
        setConfiguration("{}");
        setReason("");
        setTried(false);
        onDone();
      });
  };
  return (
    <>
      <Button onClick={() => setOpen(true)} variant="primary">
        Create a flag
      </Button>
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Leave the organization and the market empty for a flag that applies everywhere. A narrower scope overrides a wider one."
          title="Create a flag"
        >
          <ConfirmSlot confirm={inline}>
            <div className="adm-form">
              <Field
                error={
                  tried && !keyOk
                    ? "Use a key like website.workspace: letters, numbers, dots, dashes."
                    : undefined
                }
                hint={
                  known?.description ?? "A key from the list, or a new one."
                }
                label="Flag key"
              >
                <Input
                  list="adm-flag-keys"
                  onChange={(event) => setKey(event.currentTarget.value)}
                  placeholder="website.workspace"
                  spellCheck={false}
                  value={key}
                />
              </Field>
              <datalist id="adm-flag-keys">
                {featureFlagKeys.map((item) => (
                  <option key={item} value={item}>
                    {featureFlagRegistry[item].description}
                  </option>
                ))}
              </datalist>
              <Field label="Organization">
                <Select
                  onValueChange={(next) => setOrganizationId(next ?? "")}
                  options={[
                    { value: "", label: "All organizations" },
                    ...organizations.map((item) => ({
                      value: item.id,
                      label: item.name,
                    })),
                  ]}
                  value={organizationId}
                />
              </Field>
              <Field label="Market" optional>
                <Input
                  maxLength={120}
                  onChange={(event) => setMarket(event.currentTarget.value)}
                  placeholder="South Bay"
                  value={market}
                />
              </Field>
              <Switch
                checked={enabled}
                description="Flags are kill switches: features ship on, and a flag turns one off for a scope."
                label="Create it on"
                onCheckedChange={setEnabled}
              />
              <ReasonFields
                configuration={configuration}
                onConfiguration={setConfiguration}
                onReason={setReason}
                reason={reason}
                reasonHint="Why this flag is being created. Written to the audit log."
                tried={tried}
              />
              <DialogActions>
                <DialogClose>Close</DialogClose>
                <Button onClick={review} variant="primary">
                  Review
                </Button>
              </DialogActions>
            </div>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── The demo dataset ─────────────────────────────────────────────────────────

function DemoData({
  control,
  onDone,
}: {
  readonly control: DemoDataControl;
  readonly onDone: () => void;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  if (!control.target) {
    return (
      <PageSection id="demo-data" title="Demo data">
        <EmptyState
          description="This control appears when the Beach Elite Academy (Demo) organization exists in Duna Database."
          title="Beach Elite Academy is not connected"
        />
      </PageSection>
    );
  }
  const next = !control.enabled;
  const review = () => {
    setTried(true);
    if (reason.trim().length < 10) return;
    void inline
      .run({
        tier: "strong",
        destructive: !next,
        title: next
          ? "Put the demo data into Beach Elite Academy?"
          : `Remove the demo data (${control.recordCount} rows)?`,
        description: next
          ? "Tournaments, divisions, waitlists, league stages, teams, brackets and matches, each labelled Demo, are added to the real QA account."
          : `Only the ${control.recordCount} rows tagged as this demo dataset are removed. Beach Elite Academy's own records are not touched.`,
        scope: "Beach Elite Academy (Demo) only",
        affected: "Nobody is sent a message.",
        consequence: `${next ? "" : "The removed rows cannot be brought back, only seeded again. "}Your name, the time and this reason go to the audit log: “${reason.trim()}”`,
        verb: next ? "Put the demo data in" : "Remove the demo data",
        cancelLabel: "Go back",
        agentConfirm: `${next ? "Seeds" : "Removes"} the demo dataset in Beach Elite Academy`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await setDemoDataAction({ enabled: next, reason, idempotencyKey }),
          ),
        success: next ? "The demo data is in" : "The demo data was removed",
        report: failed("hq.admin.demo_data_failed"),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setOpen(false);
        setReason("");
        setTried(false);
        onDone();
      });
  };
  return (
    <PageSection
      aside={
        <Chip tone={control.enabled ? "positive" : "neutral"}>
          {control.enabled ? "In the account" : "Not in the account"}
        </Chip>
      }
      id="demo-data"
      title="Demo data"
    >
      <p className="adm-quiet">
        Beach Elite Academy only. Clearly labelled demo tournaments, divisions,
        waitlists, league stages, teams, brackets and matches in the real QA
        account: {control.recordCount} rows today.
      </p>
      {control.canManage ? (
        <div className="adm-actions">
          <Button onClick={() => setOpen(true)} variant="secondary">
            {control.enabled ? "Remove the demo data" : "Put the demo data in"}
          </Button>
        </div>
      ) : null}
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description="Beach Elite Academy (Demo) only."
          title={
            control.enabled ? "Remove the demo data" : "Put the demo data in"
          }
        >
          <ConfirmSlot confirm={inline}>
            <div className="adm-form">
              <ReasonFields
                onReason={setReason}
                reason={reason}
                reasonHint={
                  control.enabled
                    ? "Why the demo data should be removed. Written to the audit log."
                    : "Why the demo data should be in the account. Written to the audit log."
                }
                tried={tried}
              />
              <DialogActions>
                <DialogClose>Close</DialogClose>
                <Button onClick={review} variant="primary">
                  Review
                </Button>
              </DialogActions>
            </div>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </PageSection>
  );
}

// ── The page ─────────────────────────────────────────────────────────────────

export function FeatureFlags({
  collection,
  organizations,
  demoData,
}: {
  readonly collection: FeatureFlagCollection;
  readonly organizations: readonly OrganizationSummary[];
  readonly demoData: DemoDataControl;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();
  return (
    <>
      {collection.canManage ? null : (
        <Notice role="status" title="You can read, not change" tone="info">
          Every platform administrator sees the flags. Only a Duna super
          administrator changes one.
        </Notice>
      )}
      <DemoData control={demoData} onDone={refresh} />
      <PageSection
        aside={
          collection.canManage ? (
            <NewFlag onDone={refresh} organizations={organizations} />
          ) : undefined
        }
        id="flags"
        title="Flags"
      >
        {collection.flags.length === 0 ? (
          <EmptyState
            description="Features ship switched on. A flag is a kill switch for one scope: create one when something has to be turned off."
            title="No flags yet"
          />
        ) : (
          <ul aria-label="Feature flags" className="adm-cases">
            {collection.flags.map((flag) => (
              <li className="adm-case" key={flag.id}>
                <div className="adm-case__head">
                  <strong>
                    <code>{flag.key}</code>
                  </strong>
                  <Chip tone={flag.enabled ? "positive" : "attention"}>
                    {flag.enabled ? "On" : "Off"}
                  </Chip>
                </div>
                <dl className="adm-facts">
                  <div>
                    <dt>Scope</dt>
                    <dd>{scopeWords(flag)}</dd>
                  </div>
                  <div>
                    <dt>Last changed</dt>
                    <dd>
                      {when(flag.updatedAt)}
                      {flag.updatedByName ? ` by ${flag.updatedByName}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Settings</dt>
                    <dd>
                      <code>{JSON.stringify(flag.configuration)}</code>
                    </dd>
                  </div>
                </dl>
                {collection.canManage ? (
                  <div className="adm-actions">
                    <ChangeFlag flag={flag} onDone={refresh} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </PageSection>
    </>
  );
}
