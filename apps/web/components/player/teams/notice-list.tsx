"use client";

/**
 * The in-app notices of Tryouts and teams: "Tryout results are in" (the same
 * neutral words for everyone; it opens the result) and the quiet ones (a
 * move, a coach change; they open the team). Following a notice marks it
 * read; the link works without script and the mark is best effort.
 */
import { report } from "@duna/observability";
import { Chip, Icon } from "@duna/ui/tideline";
import { useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { readNoticeAction } from "./actions";
import { dayLabel, type Notice, noticeHref } from "./teams-model";

export function NoticeList({
  notices,
  viewerTimeZone,
}: {
  readonly notices: readonly Notice[];
  readonly viewerTimeZone: string;
}) {
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const markRead = (notice: Notice) => {
    if (notice.readAt || read.has(notice.id)) return;
    setRead((current) => new Set(current).add(notice.id));
    void readNoticeAction({ noticeId: notice.id }).then(
      (answer) => {
        if (!answer.ok && answer.reference)
          report(new Error(answer.message), {
            event: "web.teams.read_notice_failed",
            reference: answer.reference,
          });
      },
      (error: unknown) =>
        report(error, { event: "web.teams.read_notice_failed" }),
    );
  };
  return (
    <ul className="tm-notices" aria-label="Notices">
      {notices.map((notice) => {
        const unread = !notice.readAt && !read.has(notice.id);
        return (
          <li key={notice.id}>
            <AppLink
              className="tm-notice"
              data-unread={unread ? "" : undefined}
              href={noticeHref(notice)}
              onClick={() => markRead(notice)}
            >
              <span aria-hidden="true" className="tm-notice__icon">
                <Icon
                  name={notice.kind === "results" ? "league" : "users"}
                  size="control"
                />
              </span>
              <span className="tm-notice__text">
                <span className="tm-notice__title">{notice.title}</span>
                <span className="td-meta">
                  {notice.body} ·{" "}
                  <span className="td-num">
                    {dayLabel(notice.createdAt, viewerTimeZone)}
                  </span>
                </span>
              </span>
              {unread ? (
                <Chip kind="status" tone="info">
                  New
                </Chip>
              ) : null}
              <Icon name="chevron-right" size="inline" />
            </AppLink>
          </li>
        );
      })}
    </ul>
  );
}
