"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  buttonClassName,
  Chip,
  Notice,
  OfflineBanner,
  OutcomeMoment,
  RallyLoader,
  Spinner,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  discardAction,
  publishAction,
  refreshAction,
  replyAction,
} from "@/app/(next)/(hq)/website/actions";
import { PageHeader, PageSection } from "@/components/shell/page-header";
import { LookAgain } from "./look-again";
import { PromptBox } from "./prompt-box";
import type { Change, WebsiteFrame } from "./website-data";
import { messageOf, reportFailure, unwrap } from "./website-result";
import {
  canDiscard,
  CHECK_NAMES,
  fileSize,
  onSiteHref,
  PAGE_KIND,
  pageAddress,
  STATUS,
  takesMessages,
  when,
} from "./website-words";

/**
 * One change: the conversation about it, its preview, what it touches and
 * its checks. A person asks for more until it is right; an owner publishes
 * it after a confirmation that says what changes.
 */
export function ChangeView({
  change,
  frame,
}: {
  readonly change: Change;
  readonly frame: WebsiteFrame;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [problem, setProblem] = useState<string>();
  const { site, permissions } = frame;
  const status = STATUS[change.status];
  const live = site.publishing;
  const goingLive =
    live?.changeId === change.changeId && live.status !== "failed";
  const siteBusy = live !== undefined && live.status !== "failed";
  const working = change.status === "in-progress";

  // The moment it lands: only for someone who watched it go live here.
  const watched = useRef(false);
  useEffect(() => {
    if (goingLive) watched.current = true;
  }, [goingLive]);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    if (change.status === "published" && watched.current) setLanded(true);
  }, [change.status]);

  const refresh = useAction(
    async () => unwrap(await refreshAction({ changeId: change.changeId })),
    {
      onSuccess: () => router.refresh(),
      onError: (error) =>
        setProblem(messageOf(error, "It couldn't be updated. Try again.")),
      report: reportFailure("hq.website.refresh_failed"),
    },
  );
  const publish = () =>
    void confirm
      .run({
        tier: "confirm",
        title: `Publish “${change.title}”?`,
        description: change.pages.length
          ? `It changes ${change.pages.map((page) => page.title).join(", ")}. It is live in a minute or two, and you can undo it.`
          : "It is live in a minute or two, and you can undo it.",
        affected: `Everyone who visits ${site.address ?? "the site"} sees it.`,
        verb: "Put it live",
        cancelLabel: "Not yet",
        agentConfirm: `Publishes change ${change.number} on the club's live website`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await publishAction(
              {
                changeId: change.changeId,
                version: change.version,
                confirmed: true,
              },
              idempotencyKey,
            ),
          ),
        success: "Going live. It takes a minute or two",
        report: reportFailure("hq.website.publish_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });
  const discard = () =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: "Discard this change?",
        description:
          "Its preview goes away and it can't be published. The live site doesn't change.",
        verb: "Discard the change",
        cancelLabel: "Keep it",
        agentConfirm: `Discards change ${change.number} on the club's website`,
        perform: async () =>
          unwrap(
            await discardAction({
              changeId: change.changeId,
              confirmed: true,
            }),
          ),
        success: "Discarded. The live site is unchanged",
        report: reportFailure("hq.website.discard_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") router.push(hqHref("website"));
      });

  return (
    <div className="ws">
      <LookAgain moving={working || siteBusy} />
      <PageHeader
        actions={
          <>
            {canDiscard(change.status) && !goingLive ? (
              <Button onClick={discard} variant="ghost">
                Discard
              </Button>
            ) : null}
            {frame.setup.onSite && canDiscard(change.status) && !goingLive ? (
              <a
                className={buttonClassName({ variant: "secondary" })}
                href={onSiteHref({ change: change.changeId })}
              >
                Edit on the site
              </a>
            ) : change.previewUrl && !working ? (
              <a
                className={buttonClassName({ variant: "secondary" })}
                href={change.previewUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                Open the preview
              </a>
            ) : null}
            {change.status === "ready-for-review" && permissions.publish ? (
              <Button disabled={siteBusy} onClick={publish} variant="primary">
                Publish
              </Button>
            ) : null}
          </>
        }
        back={{
          href: `${hqHref("website")}?site=${change.siteId}`,
          label: "Website",
        }}
        meta={
          <>
            <Chip tone={status.tone}>{status.label}</Chip>{" "}
            <span>
              #{change.number}
              {change.askedBy ? ` · ${change.askedBy.displayName}` : ""}
              {change.creditsSpent
                ? ` · ${change.creditsSpent} credits used`
                : ""}
            </span>
          </>
        }
        title={change.title}
      />
      <OfflineBanner writes="refused" />
      {landed ? (
        <div className="ws-landed" role="status">
          <OutcomeMoment kind="rally" powder />
          <p className="ws-landed__title">It&apos;s live</p>
          <p className="ws-quiet">Your visitors see it now.</p>
        </div>
      ) : null}
      {goingLive ? (
        <Notice role="status" tone="info" title="Going live now">
          It is live in a minute or two. The site stays up meanwhile.
        </Notice>
      ) : live?.changeId === change.changeId && live.status === "failed" ? (
        <Notice tone="warning" title="It didn't go live">
          {live.error ?? "The live site is unchanged. Publish it again."}
        </Notice>
      ) : null}
      {change.status === "out-of-date" ? (
        <Notice
          action={
            <Button
              loading={refresh.pending}
              onClick={() => void refresh.run()}
              size="sm"
              variant="secondary"
            >
              Update the preview
            </Button>
          }
          tone="warning"
          title="The live site changed since this preview"
        >
          Update it to see this change on the site as it is now. It costs
          nothing unless both changed the same words.
        </Notice>
      ) : null}
      {change.status === "ready-for-review" && !permissions.publish ? (
        <p className="ws-quiet">An owner of the club publishes it.</p>
      ) : null}
      {problem ? (
        <p className="ws-error" role="alert">
          <Icon name="alert" size="inline" />
          {problem}
        </p>
      ) : null}

      <div className="ws-studio">
        <section aria-label="Conversation" className="ws-pane">
          <ol className="ws-chat">
            {change.messages.map((message) => (
              <li
                className="ws-message"
                data-role={message.role}
                key={message.messageId}
              >
                {message.role === "system" ? null : (
                  <span className="ws-message__who">
                    {message.role === "duna"
                      ? "Duna"
                      : (message.author?.displayName ?? "Someone at the club")}
                    {" · "}
                    <time dateTime={message.createdAt}>
                      {when(message.createdAt, frame.timeZone)}
                    </time>
                  </span>
                )}
                <p>{message.body}</p>
              </li>
            ))}
            {change.messages.length ? null : (
              <li className="ws-message" data-role="person">
                <p>{change.requestText}</p>
              </li>
            )}
          </ol>
          {working ? (
            <div className="ws-working" role="status">
              <RallyLoader label="Duna is working on it" size="sm" />
              <p>
                Duna is working on it. This usually takes a few minutes; you can
                leave and come back.
              </p>
            </div>
          ) : takesMessages(change.status) && !goingLive ? (
            <PromptBox
              frame={frame}
              label={
                change.status === "asking"
                  ? "Answer Duna"
                  : "Ask for something more"
              }
              onSent={() => router.refresh()}
              placeholder={
                change.status === "asking"
                  ? "Write your answer"
                  : "Make the photo larger, and move the dates above it."
              }
              send={(input) =>
                replyAction({ changeId: change.changeId, ...input })
              }
              sendLabel="Send"
            />
          ) : null}
        </section>

        <div className="ws-side">
          {change.jobs.length ? (
            <PageSection id="ws-steps" title="Steps">
              <ol className="ws-steps">
                {change.jobs.map((job) => (
                  <li data-status={job.status} key={job.jobId}>
                    {job.status === "working" ? (
                      <Spinner />
                    ) : (
                      <Icon
                        name={
                          job.status === "done"
                            ? "check"
                            : job.status === "failed"
                              ? "alert"
                              : job.status === "needs-you"
                                ? "message"
                                : "clock"
                        }
                        size="inline"
                      />
                    )}
                    <span>
                      {job.title}
                      {job.question ? <em>{job.question}</em> : null}
                    </span>
                  </li>
                ))}
              </ol>
            </PageSection>
          ) : null}
          {change.pages.length ? (
            <PageSection id="ws-touched" title="Pages it changes">
              <ul className="ws-rows">
                {change.pages.map((page) => (
                  <li className="ws-row" key={page.pageId}>
                    <span className="ws-row__text">
                      <span className="ws-row__title">{page.title}</span>
                      <span className="ws-row__meta">
                        {pageAddress(page.path)}
                      </span>
                    </span>
                    <Chip kind="taxonomy">{PAGE_KIND[page.kind]}</Chip>
                  </li>
                ))}
              </ul>
            </PageSection>
          ) : null}
          {change.checks.length ? (
            <PageSection id="ws-checks" title="Checks">
              <ul className="ws-steps">
                {change.checks.map((check) => (
                  <li data-status={check.status} key={check.kind}>
                    <Icon
                      name={
                        check.status === "passed"
                          ? "check"
                          : check.status === "failed" ||
                              check.status === "warning"
                            ? "alert"
                            : "clock"
                      }
                      size="inline"
                    />
                    <span>
                      {CHECK_NAMES[check.kind]}
                      {check.summary ? <em>{check.summary}</em> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </PageSection>
          ) : null}
          {change.attachments.length ? (
            <PageSection id="ws-attached" title="Files you sent">
              <ul className="ws-files">
                {change.attachments.map((file) => (
                  <li className="ws-file" key={file.attachmentId}>
                    <span
                      aria-hidden="true"
                      className="ws-file__thumb"
                      style={
                        file.kind === "image"
                          ? { backgroundImage: `url("${file.url}")` }
                          : undefined
                      }
                    >
                      {file.kind === "image" ? null : (
                        <Icon
                          name={file.kind === "video" ? "film" : "record"}
                        />
                      )}
                    </span>
                    <span className="ws-file__text">
                      <span className="ws-file__name">{file.fileName}</span>
                      <span className="ws-file__meta">
                        {fileSize(file.bytes)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </PageSection>
          ) : null}
        </div>
      </div>
      {confirm.dialog}
    </div>
  );
}
