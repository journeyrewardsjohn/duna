"use client";
import { Button, Field, Input, Select } from "@duna/ui/tideline";
import type { AdminOrganizationDetail } from "@duna/api";
import { useActionState, useState } from "react";
import {
  grantOrganizationAccessAction,
  type OperatorActionState,
} from "@/app/actions";
import { FormNotice } from "./tool-parts";
const initialState: OperatorActionState = { status: "idle", message: "" };
export function OrganizationAccessControls({
  organizationId,
  canManage,
}: {
  readonly organizationId: AdminOrganizationDetail["organization"]["id"];
  readonly canManage: boolean;
}) {
  const [state, action, pending] = useActionState(
    grantOrganizationAccessAction,
    initialState,
  );
  const [deliveryMode, setDeliveryMode] = useState<"link-only" | "send">(
    "link-only",
  );
  const [copied, setCopied] = useState(false);
  if (!canManage) {
    return (
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Super Admin only</span>
            <h2>Organization access</h2>
            <p className="adm-quiet">
              Only a Super Admin can add people to another organization.
            </p>
          </div>
        </header>
      </section>
    );
  }
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Organization access</span>
          <h2>Add a staff member</h2>
          <p className="adm-quiet">
            Someone who already has a Duna account joins straight away with this
            role. Someone new gets a private invitation link.
          </p>
        </div>
      </header>
      <form action={action} className="adm-form">
        <input name="organizationId" type="hidden" value={organizationId} />
        <div className="adm-fields">
          <Field label="Email">
            <Input
              name="email"
              type="email"
              placeholder="teammate@club.com"
              required
            />
          </Field>
          <Field label="Role">
            <Select
              name="role"
              defaultValue="manager"
              options={[
                { value: "director", label: "Director" },
                { value: "manager", label: "Manager" },
                { value: "coach", label: "Coach" },
                { value: "front-desk", label: "Front desk" },
                { value: "accountant", label: "Accountant" },
              ]}
            />
          </Field>
          <Field label="Name — required only for a new invite">
            <Input name="displayName" placeholder="Jordan Lee" />
          </Field>
          <Field label="Worker classification">
            <Select
              name="workerClassification"
              defaultValue="1099-contractor"
              options={[
                { value: "1099-contractor", label: "1099 contractor" },
                { value: "w2-employee", label: "W-2 employee" },
              ]}
            />
          </Field>
          <Field label="New-user delivery" className="adm-wide">
            <Select
              name="deliveryMode"
              value={deliveryMode}
              onValueChange={(value) =>
                setDeliveryMode((value ?? "") as "link-only" | "send")
              }
              options={[
                { value: "link-only", label: "Create a private claim link" },
                { value: "send", label: "Email the invitation from Duna" },
              ]}
            />
          </Field>
        </div>
        <p className="adm-quiet">
          A Director joins the club&apos;s leadership but doesn&apos;t become
          the owner. Ownership stays with the original Director until they hand
          it over in HQ.
        </p>
        {state.privateClaimLink && (
          <div className="adm-stack" role="status">
            <div className="adm-row-main">
              <span className="td-meta">Private invitation link</span>
              <span>Ready to share. It expires after 7 days.</span>
            </div>
            <div className="adm-inline">
              <Input
                readOnly
                aria-label="Private claim link"
                value={String(state.privateClaimLink)}
              />
              <Button
                onClick={() => {
                  void navigator.clipboard
                    .writeText(state.privateClaimLink!)
                    .then(() => setCopied(true));
                }}
                type="button"
                variant="secondary"
                size="sm"
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
        <FormNotice state={state} />
        <div className="adm-actions">
          <span className="td-meta">Recorded in the audit log</span>
          <Button disabled={pending} type="submit" variant="primary">
            {pending ? "Adding…" : "Add to organization"}
          </Button>
        </div>
      </form>
    </section>
  );
}
