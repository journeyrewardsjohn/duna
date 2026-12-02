"use client";

import type { ConnectSiteOrigins } from "@duna/api";
import { report } from "@duna/observability";
import { Button, Field, Input, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  addSiteOriginAction,
  removeSiteOriginAction,
} from "@/app/(next)/(hq)/settings/actions";
import { unwrap } from "./settings-result";

const dateWords = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * Club website sign-in (CONNECT): the exact website addresses allowed to
 * receive Duna sign-in for the club's members. Adding one is confirmed;
 * removing one is confirmed as destructive, because every member signed in
 * there is signed out.
 */
export function SiteOrigins({
  value,
  canChange,
  organization,
}: {
  readonly value: ConnectSiteOrigins;
  readonly canChange: boolean;
  readonly organization: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [draft, setDraft] = useState("");
  const full = value.origins.length >= value.limit;

  const add = () => {
    const origin = draft.trim();
    if (!origin) return;
    void confirm
      .run({
        tier: "confirm",
        title: `Allow ${origin} to sign members in?`,
        description: `Members of ${organization} who sign in with Duna on this website are sent back to it signed in. Only add a website your club controls.`,
        verb: "Allow website",
        cancelLabel: "Not now",
        agentConfirm: `Allows ${origin} to receive Duna sign-in for the club`,
        perform: async ({ idempotencyKey }) =>
          unwrap(await addSiteOriginAction({ origin, idempotencyKey })),
        success: `${origin} can now sign members in`,
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setDraft("");
          router.refresh();
        }
      });
  };

  const remove = (origin: ConnectSiteOrigins["origins"][number]) =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Remove ${origin.host}?`,
        description:
          origin.signedInMembers > 0
            ? `${origin.signedInMembers} ${origin.signedInMembers === 1 ? "member is" : "members are"} signed in there with Duna and will be signed out. The website can't sign anyone in until it's added again.`
            : "The website can't sign anyone in with Duna until it's added again.",
        verb: "Remove website",
        cancelLabel: "Keep it",
        agentConfirm: `Removes ${origin.origin} and signs its members out`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await removeSiteOriginAction({
              originId: origin.id,
              idempotencyKey,
            }),
          ),
        success: `${origin.host} removed`,
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });

  return (
    <div className="st-form">
      {value.origins.length === 0 ? (
        <p className="st-quiet">No websites yet.</p>
      ) : (
        <ul aria-label="Allowed websites" className="st-origins">
          {value.origins.map((origin) => (
            <li className="st-origins__row" key={origin.id}>
              <div>
                <p className="st-origins__origin">{origin.origin}</p>
                <p className="st-quiet">
                  Added {dateWords.format(new Date(origin.addedAt))}
                  {origin.addedBy ? ` by ${origin.addedBy}` : ""} ·{" "}
                  {origin.signedInMembers === 1
                    ? "1 member signed in"
                    : `${origin.signedInMembers} members signed in`}
                </p>
              </div>
              {canChange ? (
                <Button onClick={() => remove(origin)} variant="secondary">
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canChange ? (
        full ? (
          <p className="st-quiet">
            A club can list up to {value.limit} websites. Remove one to add
            another.
          </p>
        ) : (
          <form
            aria-label="Add a website"
            className="st-form"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <Field
              hint="The address exactly as it appears in the browser, like https://yourclub.com. https only; http works only for localhost while testing."
              label="Website address"
            >
              <Input
                autoComplete="url"
                inputMode="url"
                onChange={(event) => setDraft(event.target.value)}
                placeholder="https://yourclub.com"
                type="url"
                value={draft}
              />
            </Field>
            <div className="st-actions">
              <Button disabled={!draft.trim()} type="submit" variant="primary">
                Add website
              </Button>
            </div>
          </form>
        )
      ) : (
        <p className="st-quiet">
          Only an owner or manager of {organization} can change these.
        </p>
      )}
      {confirm.dialog}
    </div>
  );
}
