"use client";

import { clubMarkLogo } from "@duna/tideline-core";
import {
  Button,
  ClubMark,
  Dialog,
  DialogContent,
  riseClassName,
} from "@duna/ui/tideline";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { finishTourAction } from "@/app/tour-actions";
import type { ShellSession } from "../shell/session-types";
import { type Box, placeCard, type Tour } from "./tour-model";

/** The shell's item for a stop, where the person can see it now. */
function visibleTarget(target: string): HTMLElement | undefined {
  const seen = (selector: string) =>
    [...document.querySelectorAll<HTMLElement>(selector)].find(
      (element) => element.getClientRects().length > 0,
    );
  // On a phone, an area that isn't in the bar is behind More.
  return seen(`[data-tour="${target}"]`) ?? seen('[data-tour="more"]');
}

/**
 * The short tour of Duna HQ (docs/product/team.md, "Joining by invitation"):
 * a welcome that says who they are at the club, then one card per stop beside
 * the item it is about. The page behind keeps working. Escape or Skip ends
 * it; either way it does not come back by itself.
 */
export function HqTour({
  session,
  tour,
  onEnd,
}: {
  readonly session: ShellSession;
  readonly tour: Tour;
  readonly onEnd: () => void;
}) {
  const [at, setAt] = useState(-1);
  const club = session.organization?.name ?? "your club";
  const end = useCallback(() => {
    onEnd();
    void finishTourAction();
  }, [onEnd]);
  const stop = tour.stops[at];

  if (!stop) {
    return (
      <Dialog
        onOpenChange={(open) => {
          if (!open) end();
        }}
        open
      >
        <DialogContent
          className="hqt-welcome"
          // On to the first stop, not back to what opened the tour.
          finalFocus=".hqt-card__title"
          description={`You're ${tour.as}. ${tour.summary}`}
          title={`Welcome to ${club}`}
        >
          <ClubMark
            decorative
            name={club}
            size="xl"
            {...(session.brand
              ? {
                  color: session.brand.color,
                  ...clubMarkLogo(session.brand.logos, session.brand.color),
                }
              : {})}
          />
          <div className="hqt-actions">
            <Button onClick={() => setAt(0)} size="lg" variant="primary">
              Show me around
            </Button>
            <Button onClick={end} size="lg" variant="ghost">
              Skip
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <TourCard
      at={at}
      count={tour.stops.length}
      key={at}
      onBack={at > 0 ? () => setAt(at - 1) : undefined}
      onEnd={end}
      onNext={() => (at + 1 < tour.stops.length ? setAt(at + 1) : end())}
      stop={stop}
    />
  );
}

function TourCard({
  stop,
  at,
  count,
  onBack,
  onNext,
  onEnd,
}: {
  readonly stop: Tour["stops"][number];
  readonly at: number;
  readonly count: number;
  readonly onBack?: () => void;
  readonly onNext: () => void;
  readonly onEnd: () => void;
}) {
  const id = useId();
  const card = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [spot, setSpot] = useState<Box>();
  const [place, setPlace] = useState<{ top: number; left: number }>();
  const [behindMore, setBehindMore] = useState(false);
  const last = at + 1 === count;

  useLayoutEffect(() => {
    visibleTarget(stop.target)?.scrollIntoView({ block: "nearest" });
    const measure = () => {
      const target = visibleTarget(stop.target);
      const box = card.current;
      setBehindMore(target?.dataset.tour === "more");
      if (!box) return;
      const size = { width: box.offsetWidth, height: box.offsetHeight };
      const view = { width: window.innerWidth, height: window.innerHeight };
      const rect = target?.getBoundingClientRect();
      setSpot(rect);
      setPlace(
        rect
          ? placeCard(rect, size, view)
          : {
              top: (view.height - size.height) / 2,
              left: (view.width - size.width) / 2,
            },
      );
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [stop.target]);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onEnd();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onEnd]);

  return (
    <>
      {spot ? (
        <div
          aria-hidden="true"
          className="hqt-spot"
          style={{
            top: spot.top,
            left: spot.left,
            width: spot.width,
            height: spot.height,
          }}
        />
      ) : null}
      <div
        aria-describedby={`${id}-text`}
        aria-labelledby={`${id}-title`}
        className="hqt-card"
        data-placed={place ? "" : undefined}
        ref={card}
        role="dialog"
        style={place}
      >
        <div className={riseClassName({ short: true })}>
          <h2
            className="hqt-card__title"
            id={`${id}-title`}
            ref={heading}
            tabIndex={-1}
          >
            {stop.title}
          </h2>
          <p className="hqt-card__text" id={`${id}-text`}>
            {behindMore ? "Under More. " : null}
            {stop.text}
          </p>
        </div>
        <div className="hqt-card__foot">
          <span className="td-meta td-num">
            {at + 1} of {count}
          </span>
          <span className="hqt-card__buttons">
            {last ? null : (
              <Button onClick={onEnd} size="sm" variant="ghost">
                Skip
              </Button>
            )}
            {onBack ? (
              <Button onClick={onBack} size="sm" variant="secondary">
                Back
              </Button>
            ) : null}
            <Button onClick={onNext} size="sm" variant="primary">
              {last ? "Done" : "Next"}
            </Button>
          </span>
        </div>
      </div>
    </>
  );
}
