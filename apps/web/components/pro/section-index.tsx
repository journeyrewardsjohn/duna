"use client";

import { useEffect, useState } from "react";

/**
 * The event's sticky section index: one link per section that is actually
 * on the page, each a plain fragment link (it works without script). With
 * script it marks the section in view, so the index says where you are.
 */
export function SectionIndex({
  items,
  label = "Event sections",
}: {
  readonly items: readonly { readonly id: string; readonly label: string }[];
  readonly label?: string;
}) {
  const [active, setActive] = useState<string>();
  useEffect(() => {
    const targets = items
      .map((item) => document.getElementById(item.id))
      .filter((element): element is HTMLElement => Boolean(element));
    if (targets.length === 0 || !("IntersectionObserver" in window)) return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visible.set(entry.target.id, entry.boundingClientRect.top);
          } else {
            visible.delete(entry.target.id);
          }
        }
        const first = items.find((item) => visible.has(item.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-120px 0px -55% 0px" },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [items]);
  if (items.length < 2) return null;
  return (
    <nav aria-label={label} className="live-index pro-index">
      <ul className="live-index__list site-wrap">
        {items.map((item) => (
          <li key={item.id}>
            <a
              aria-current={active === item.id ? "true" : undefined}
              className="live-index__link"
              href={`#${item.id}`}
            >
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
