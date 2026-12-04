"use client";

import type { MessageWidget } from "@duna/messaging-client";
import { Icon } from "@duna/ui/icons";
import { Avatar } from "@duna/ui/tideline";
import { MessageCard } from "./conversation";

/**
 * The new message as the people it goes to will see it, updated as it is
 * written: the conversation, who it is from, the text, and every card and
 * poll drawn the way the thread draws them. Unfinished cards show as a
 * placeholder so nothing silently goes missing on Send.
 */
export function MessagePreview({
  from,
  conversation,
  to,
  body,
  widgets,
  unfinished,
  updatesOnly,
  perChannel,
}: {
  /** The club the message comes from. */
  readonly from: string;
  /** The conversation's name (a group) or what it is about. */
  readonly conversation: string;
  /** Who gets it, in words. */
  readonly to: string;
  readonly body: string;
  readonly widgets: readonly MessageWidget[];
  /** Cards still being filled in, left out of what would be sent. */
  readonly unfinished: number;
  readonly updatesOnly: boolean;
  /** Goes out on each person's own channel (reviewed next), not only in the app. */
  readonly perChannel: boolean;
}) {
  const text = body.trim();
  const empty = !text && widgets.length === 0;
  return (
    <aside aria-label="Preview" className="inbox-preview">
      <p className="inbox-preview__label">
        <Icon name="eye" size="chip" /> Preview
        <span className="inbox-quiet">
          {perChannel ? " · each person's channel" : " · Duna app"}
        </span>
      </p>
      <div className="inbox-preview__device">
        <header className="inbox-preview__head">
          <Avatar decorative name={from} size="sm" />
          <span className="inbox-preview__title">
            <span className="inbox-preview__name">
              {conversation || "Untitled conversation"}
            </span>
            <span className="inbox-quiet">{to}</span>
          </span>
        </header>
        <div className="inbox-preview__body">
          {empty ? (
            <p className="inbox-preview__empty">
              Your message and any cards appear here as you write.
            </p>
          ) : (
            <article className="inbox-msg" data-side="club">
              <div className="inbox-msg__body">
                <p className="inbox-msg__who">
                  {from}
                  <time>now</time>
                </p>
                {text ? <p className="inbox-msg__bubble">{text}</p> : null}
                {widgets.map((widget, index) => (
                  <MessageCard
                    inert
                    key={`${widget.kind}-${index}`}
                    widget={widget}
                  />
                ))}
              </div>
            </article>
          )}
          {unfinished > 0 ? (
            <p className="inbox-preview__pending">
              <Icon name="info" size="chip" />
              {unfinished === 1
                ? "1 card isn't finished and won't be included yet."
                : `${unfinished} cards aren't finished and won't be included yet.`}
            </p>
          ) : null}
        </div>
        <footer className="inbox-preview__foot">
          {updatesOnly ? (
            <>
              <Icon name="key" size="chip" /> Only your club's staff can post
              here.
            </>
          ) : (
            <>
              <Icon name="message" size="chip" /> People can reply here.
            </>
          )}
        </footer>
      </div>
      {perChannel ? (
        <p className="inbox-quiet">
          Cards and polls stay in the Duna app. Next you'll see each person and
          the channel it reaches them on.
        </p>
      ) : null}
    </aside>
  );
}
