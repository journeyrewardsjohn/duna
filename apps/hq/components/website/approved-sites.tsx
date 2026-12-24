"use client";

import { Icon } from "@duna/ui/icons";
import {
  type ActionContext,
  Button,
  Field,
  IconButton,
  Input,
  useAction,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  approveDomainAction,
  removeDomainAction,
} from "@/app/(next)/(hq)/website/actions";
import type { WebsiteView } from "./website-data";
import { messageOf, reportFailure, unwrap } from "./website-result";

/**
 * The websites Duna may read words and pictures from. Duna can open nothing
 * else, so a link pasted into a request works only once its site is here.
 */
export function ApprovedSites({ view }: { readonly view: WebsiteView }) {
  const router = useRouter();
  const siteId = view.site.siteId;
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState<string>();
  const onError = (error: unknown) =>
    setProblem(messageOf(error, "Nothing changed. Try again."));
  const reportList = reportFailure("hq.website.domain_list_failed");
  const approve = useAction(
    async () => unwrap(await approveDomainAction({ siteId, domain: address })),
    {
      onError,
      report: reportList,
      messages: { success: "Duna can read it from the next request" },
      onSuccess: () => {
        setAddress("");
        router.refresh();
      },
    },
  );
  const remove = useAction(
    async (_context: ActionContext, domain: string) =>
      unwrap(await removeDomainAction({ siteId, domain })),
    { onError, report: reportList, onSuccess: () => router.refresh() },
  );
  return (
    <div className="ws-approved">
      <p className="ws-quiet">
        Duna reads words and pictures only from the websites listed here. Add
        ones the club owns or may use, then ask, for example “Bring over the
        coaches from our old site”.
      </p>
      {view.domains.length ? (
        <ul className="ws-rows">
          {view.domains.map((row) => (
            <li className="ws-row" key={row.domain}>
              <span className="ws-row__text">
                <span className="ws-row__title">{row.domain}</span>
                {row.approvedBy ? (
                  <span className="ws-row__meta">
                    Added by {row.approvedBy.displayName}
                  </span>
                ) : null}
              </span>
              <IconButton
                label={`Remove ${row.domain}`}
                disabled={remove.pending}
                onClick={() => void remove.run(row.domain)}
                variant="ghost"
              >
                <Icon name="close" size="inline" />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="ws-inline-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!address.trim()) {
            setProblem("Write the website, like yourclub.com.");
            return;
          }
          setProblem(undefined);
          void approve.run();
        }}
      >
        <Field error={problem} label="Website Duna may read">
          <Input
            autoComplete="off"
            inputMode="url"
            onChange={(event) => {
              setAddress(event.currentTarget.value);
              if (problem) setProblem(undefined);
            }}
            placeholder="yourclub.com"
            value={address}
          />
        </Field>
        <Button loading={approve.pending} type="submit" variant="secondary">
          Allow this website
        </Button>
      </form>
      {view.setup.reader ? null : (
        <p className="ws-quiet">
          Reading whole pages isn&apos;t set up here yet; Duna can bring over
          single pictures by their address.
        </p>
      )}
    </div>
  );
}
