"use client";
import { Button, Chip, Field, Input, Select } from "@duna/ui/tideline";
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
      <section className="adm-card adm-actions">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Super Admin only</span>
            <h2>Organization access</h2>
            <p>
              Only the Duna Super Admin can grant cross-organization access.
            </p>
          </div>
        </header>
      </section>
    );
  }
  return (
    <section className="adm-card adm-actions">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Super Admin · organization access</span>
          <h2>Add an existing user or create a secure invitation.</h2>
          <p>
            Existing Duna users are added immediately. Linked WorkOS users are
            given a synchronized organization membership while Duna keeps the
            selected staff role; new people receive a private claim link.
          </p>
        </div>
      </header>
      <form action={action}>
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
        <div>
          <p>
            Director adds organization leadership without creating another
            Owner. Ownership stays with the original Director until they
            transfer it to an active Director in HQ.
          </p>
        </div>
        {state.privateClaimLink && (
          <div role="status">
            <div>
              <span className="td-meta">Private claim link</span>
              <strong>Ready to share</strong>
              <p>This role-specific link expires after 7 days.</p>
            </div>
            <div>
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
          <Chip tone="warning">Audited role change</Chip>
          <Button disabled={pending} type="submit" variant="secondary">
            {pending ? "Saving access…" : "Grant organization access"}
          </Button>
        </div>
      </form>
    </section>
  );
}
