"use client";

/**
 * "Updates": the server's notices about the person's shared bookings, join
 * requests and matches (`player.sharedBookings.notices`), newest first. Once
 * the list has been on screen its unread notices are marked read.
 */
import { useEffect, useRef, useState } from "react";
import { markNoticesReadAction } from "./actions";
import { agoWords, noticeHref, type SharedNotice } from "./shared-model";
import "./shared.css";

export function UpdatesList({
  notices,
}: {
  readonly notices: readonly SharedNotice[];
}) {
  const list = useRef<HTMLUListElement>(null);
  const sent = useRef(false);
  const [now, setNow] = useState<number>();
  const unread = notices.filter((notice) => !notice.read);
  const unreadIds = unread.map((notice) => notice.id).join(",");

  useEffect(() => setNow(Date.now()), []);

  useEffect(() => {
    const element = list.current;
    if (!element || !unreadIds || sent.current) return;
    const mark = () => {
      if (sent.current) return;
      sent.current = true;
      void markNoticesReadAction({ noticeIds: unreadIds.split(",") });
    };
    if (typeof IntersectionObserver !== "function") {
      mark();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        mark();
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [unreadIds]);

  if (notices.length === 0) return null;
  return (
    <section aria-labelledby="sb-updates" className="sb-stack">
      <h2 className="sb-h2" id="sb-updates">
        Updates
        {unread.length > 0 ? (
          <span className="td-sr">, {unread.length} new</span>
        ) : null}
      </h2>
      <ul className="sb-updates" ref={list}>
        {notices.map((notice) => (
          <li key={notice.id}>
            <a
              className="sb-update"
              data-read={notice.read ? "" : undefined}
              href={noticeHref(notice)}
            >
              <span className="sb-update__text">
                <span className="sb-update__title">
                  {notice.read ? null : <span className="td-sr">New: </span>}
                  {notice.title}
                </span>
                <span className="sb-update__body">{notice.body}</span>
              </span>
              <time className="sb-update__when" dateTime={notice.at}>
                {now === undefined ? "" : agoWords(notice.at, now)}
              </time>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
