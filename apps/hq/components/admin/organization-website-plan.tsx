"use client";
import { Button, Checkbox, Chip, Field, Textarea } from "@duna/ui/tideline";
import type { AdminOrganizationDetail } from "@duna/api";
import { useActionState } from "react";
import {
  setWebsiteCompAction,
  type OrganizationPlanActionState,
} from "./tool-actions";
import { FormNotice } from "./tool-parts";

const initialState: OrganizationPlanActionState = {
  status: "idle",
  message: "",
};

/** Comp the club's website plan, for every website it has or gets. */
export function OrganizationWebsitePlan({
  canManage,
  organizationId,
  website,
}: {
  readonly canManage: boolean;
  readonly organizationId: string;
  readonly website: AdminOrganizationDetail["billing"]["website"];
}) {
  const [state, action, pending] = useActionState(
    setWebsiteCompAction,
    initialState,
  );
  const comped = Boolean(website.compedAt);
  const paying = website.payingSites.length > 0;
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Website</span>
          <h2>Website plan</h2>
          <p>
            Comping covers every website this club has or gets, with the same
            monthly credits as the paid plan.
          </p>
        </div>
        <Chip tone={comped || paying ? "positive" : "neutral"}>
          {comped ? "Comped" : paying ? "Paid by card" : "Not comped"}
        </Chip>
      </header>
      {paying ? (
        <p role="status">
          The club&apos;s card is charged for {website.payingSites.join(", ")}.{" "}
          {comped
            ? "End that plan so it isn't charged while it's comped."
            : "End that plan before comping it."}
        </p>
      ) : null}
      {!canManage ? (
        <p>Super Admin access is required to comp the website plan.</p>
      ) : paying && !comped ? null : (
        <form action={action} key={String(comped)}>
          <input name="organizationId" type="hidden" value={organizationId} />
          <input name="comped" type="hidden" value={String(!comped)} />
          <Field label="Audit reason">
            <Textarea
              maxLength={500}
              minLength={10}
              name="reason"
              placeholder="Why this club's website is comped, or no longer is"
              required
              rows={2}
            />
          </Field>
          <Checkbox
            label={
              comped
                ? "I understand Duna stops making changes to this club's website until it starts the paid plan. The site stays online."
                : "I understand this club gets the website plan and pays nothing for it until I end this."
            }
            name="confirmed"
            required
            value="true"
          />
          <footer>
            <FormNotice state={state} />
            <Button disabled={pending} type="submit" variant="primary">
              {pending
                ? "Saving…"
                : comped
                  ? "End the website comp"
                  : "Comp the website plan"}
            </Button>
          </footer>
        </form>
      )}
    </section>
  );
}
