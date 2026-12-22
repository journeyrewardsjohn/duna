"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { cx } from "../base/cx";
import {
  clockLabel,
  hourMarks,
  type Minutes,
  nowOffset,
  placeBlocks,
} from "./data-core";

/**
 * The kinds a block can be. Each sits on a Tideline surface so the schedule
 * reads by colour and by its legend word: open play on Night court, league
 * on Tide, lessons and clinics on Golden hour, rentals and holds on the
 * neutral wash. Solar is never a kind.
 */
export type TimelineKind = "open" | "league" | "lesson" | "rental";

export const timelineKindLabels: Record<TimelineKind, string> = {
  open: "Open play",
  league: "League",
  lesson: "Lesson or clinic",
  rental: "Court rental",
};

export interface TimelineResource {
  id: string;
  label: string;
  /** "Sand · lights". */
  detail?: string;
}

export interface TimelineBlock {
  id: string;
  resourceId: string;
  start: Minutes;
  end: Minutes;
  title: string;
  /** "4v4", "Coach Mara". Hidden when the block is narrow. */
  meta?: string;
  kind: TimelineKind;
  /** Faces, shown when the block is wide enough. */
  people?: ReactNode;
}

export interface ResourceTimelineProps {
  label: string;
  resources: readonly TimelineResource[];
  blocks: readonly TimelineBlock[];
  /** Minutes after midnight. */
  start: Minutes;
  end: Minutes;
  /** Draws the now line and dims what is over. */
  now?: Minutes | null;
  onOpen?: (block: TimelineBlock) => void;
  /** Shows the colour legend under the lanes. */
  legend?: boolean;
  className?: string;
}

/**
 * A day by resource (courts, coaches): one lane each, blocks placed by
 * time, a now line, and what is over dimmed. Every block is a button that
 * says its whole time and place ("Spike Social, Court 2, 8 PM to 10:30 PM").
 * On narrow screens the lanes scroll sideways with the labels pinned, and
 * the view starts at now.
 */
export function ResourceTimeline({
  label,
  resources,
  blocks,
  start,
  end,
  now = null,
  onOpen,
  legend = true,
  className,
}: ResourceTimelineProps) {
  const range = { start, end };
  const placements = new Map(
    placeBlocks(blocks, range, now).map((place) => [place.id, place]),
  );
  const nowAt = nowOffset(now, range);
  const scroller = useRef<HTMLDivElement>(null);
  const kinds = [...new Set(blocks.map((block) => block.kind))];

  useEffect(() => {
    const node = scroller.current;
    if (!node || nowAt === null || node.scrollWidth <= node.clientWidth) return;
    node.scrollLeft = Math.max(
      0,
      (node.scrollWidth * nowAt) / 100 - node.clientWidth * 0.4,
    );
    // Once, when the timeline first lays out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={cx("td-timeline", className)}>
      <div className="td-timeline__scroll" ref={scroller}>
        <div aria-label={label} className="td-timeline__grid" role="group">
          <div aria-hidden="true" className="td-timeline__ruler">
            <span className="td-timeline__corner" />
            <span className="td-timeline__hours">
              {hourMarks(range).map((minute) => (
                <span
                  key={minute}
                  style={{
                    left: `${((minute - start) / (end - start)) * 100}%`,
                  }}
                >
                  {clockLabel(minute)}
                </span>
              ))}
            </span>
          </div>
          {resources.map((resource) => (
            <div className="td-timeline__lane" key={resource.id}>
              <span className="td-timeline__label">
                <span>{resource.label}</span>
                {resource.detail ? <small>{resource.detail}</small> : null}
              </span>
              <span className="td-timeline__track">
                {blocks
                  .filter((block) => block.resourceId === resource.id)
                  .map((block) => {
                    const place = placements.get(block.id);
                    if (!place) return null;
                    const spoken = `${block.title}, ${resource.label}, ${clockLabel(block.start)} to ${clockLabel(block.end)}${place.current ? ", happening now" : ""}`;
                    const content = (
                      <>
                        {!place.compact && block.people ? (
                          <span className="td-timeline__people">
                            {block.people}
                          </span>
                        ) : null}
                        <span className="td-timeline__title">
                          {block.title}
                        </span>
                        {!place.compact && block.meta ? (
                          <small>{block.meta}</small>
                        ) : null}
                      </>
                    );
                    const props = {
                      className: cx(
                        "td-timeline__block",
                        `td-timeline__block--${block.kind}`,
                        block.kind === "open" && "td-sf--night-court",
                        block.kind === "league" && "td-sf--tide",
                        block.kind === "lesson" && "td-sf--golden-hour",
                        place.past && "td-timeline__block--past",
                        place.current && "td-timeline__block--now",
                        place.clippedStart && "td-timeline__block--clip-start",
                        place.clippedEnd && "td-timeline__block--clip-end",
                      ),
                      style: {
                        left: `${place.left}%`,
                        width: `${place.width}%`,
                      },
                      title: spoken,
                    };
                    return onOpen ? (
                      <button
                        {...props}
                        aria-label={spoken}
                        key={block.id}
                        onClick={() => onOpen(block)}
                        type="button"
                      >
                        {content}
                      </button>
                    ) : (
                      <span
                        {...props}
                        aria-label={spoken}
                        key={block.id}
                        role="img"
                      >
                        {content}
                      </span>
                    );
                  })}
              </span>
            </div>
          ))}
          {nowAt !== null ? (
            <span
              aria-hidden="true"
              className="td-timeline__live-now"
              style={{ "--td-now": nowAt } as CSSProperties}
            >
              <span>Now</span>
            </span>
          ) : null}
        </div>
      </div>
      {legend ? (
        <ul aria-label="Legend" className="td-timeline__legend">
          {kinds.map((kind) => (
            <li key={kind}>
              <i
                aria-hidden="true"
                className={cx(
                  `td-timeline__swatch td-timeline__swatch--${kind}`,
                  kind === "open" && "td-sf--night-court",
                  kind === "league" && "td-sf--tide",
                  kind === "lesson" && "td-sf--golden-hour",
                )}
              />
              {timelineKindLabels[kind]}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
