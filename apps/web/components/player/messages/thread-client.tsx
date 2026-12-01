"use client";

/**
 * Two small client parts of a conversation: a time shown on the reader's own
 * clock (the server does not know it), and keeping the newest message in
 * view when the conversation opens or a message arrives.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";

const clock = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
});
const day = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function LocalTime({
  value,
  serverLabel,
}: {
  readonly value: string;
  /** What the server rendered, shown until the reader's clock is known. */
  readonly serverLabel: string;
}) {
  const [label, setLabel] = useState(serverLabel);
  useEffect(() => {
    const date = new Date(value);
    const today = new Date().toDateString() === date.toDateString();
    setLabel((today ? clock : day).format(date));
  }, [value]);
  return <time dateTime={value}>{label}</time>;
}

/** Scrolls its list to the newest message when `newest` changes. */
export function NewestInView({
  newest,
  label,
  children,
}: {
  readonly newest: string | undefined;
  readonly label: string;
  readonly children: ReactNode;
}) {
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const element = list.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [newest]);
  return (
    <div
      aria-label={label}
      aria-live="polite"
      className="ms-messages"
      ref={list}
      role="log"
      tabIndex={0}
    >
      {children}
    </div>
  );
}
