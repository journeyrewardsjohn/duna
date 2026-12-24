"use client";

import { Button, Checkbox, Field, Input } from "@duna/ui/tideline";
import { startTransition, useActionState } from "react";
import {
  connectWebsiteAction,
  type OrganizationPlanActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";

const initialState: OrganizationPlanActionState = {
  status: "idle",
  message: "",
};

/** Point the club's website at its code and hosting, so the club can edit it. */
export function OrganizationWebsiteConnect({
  canManage,
  organizationId,
  organizationSlug,
}: {
  readonly canManage: boolean;
  readonly organizationId: string;
  readonly organizationSlug: string;
}) {
  const [state, action, pending] = useActionState(
    connectWebsiteAction,
    initialState,
  );
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Website</span>
          <h2>Connect a website</h2>
          <p>
            Once connected, the club can ask for changes on its Website page.
            Connect it again after publishing the site by hand.
          </p>
        </div>
      </header>
      {!canManage ? (
        <p>Super Admin access is required to connect a website.</p>
      ) : (
        <form
          onSubmit={(event) => {
            // Not `action={…}`: that clears every answer when one is refused.
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            startTransition(() => action(data));
          }}
        >
          <input name="organizationId" type="hidden" value={organizationId} />
          <input
            name="organizationSlug"
            type="hidden"
            value={organizationSlug}
          />
          <div className="adm-fields">
            <Field label="Website name">
              <Input maxLength={100} minLength={2} name="name" required />
            </Field>
            <Field hint="Without https://" label="Address">
              <Input
                autoCapitalize="none"
                maxLength={253}
                name="address"
                pattern="[a-z0-9\-]+(\.[a-z0-9\-]+)+"
                placeholder="club.duna.page"
                required
                spellCheck={false}
              />
            </Field>
            <Field label="Repository">
              <Input
                autoCapitalize="none"
                maxLength={200}
                minLength={3}
                name="repository"
                placeholder="owner/name"
                required
                spellCheck={false}
              />
            </Field>
            <Field label="Folder">
              <Input
                autoCapitalize="none"
                maxLength={200}
                name="directory"
                placeholder="sites/club"
                required
                spellCheck={false}
              />
            </Field>
            <Field label="Live branch">
              <Input
                autoCapitalize="none"
                maxLength={200}
                name="branch"
                required
                spellCheck={false}
              />
            </Field>
            <Field label="Hosting project ID">
              <Input
                autoCapitalize="none"
                maxLength={100}
                minLength={3}
                name="hostingProjectId"
                required
                spellCheck={false}
              />
            </Field>
          </div>
          <Checkbox
            label="I checked that the newest commit on this branch is what the address shows now."
            name="confirmed"
            required
            value="true"
          />
          <footer>
            <FormNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending ? "Connecting…" : "Connect the website"}
            </Button>
          </footer>
        </form>
      )}
    </section>
  );
}
