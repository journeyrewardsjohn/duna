"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  buttonClassName,
  Chip,
  Glass,
  HorizonSweep,
  MicroRally,
  PowderBurst,
  SectionHeadline,
  Skeleton,
  Surface,
  useReducedMotion,
} from "@duna/ui/tideline";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  BEATS,
  firstBeatOf,
  LAST_BEAT,
  reached,
  STEPS,
  stepMs,
  stillOf,
} from "./how-it-works-player";

const REQUEST =
  "Put this photo at the top, and add our beginner clinic under it.";
const WORK = [
  { beat: "reading", say: "Reading your page" },
  { beat: "photo", say: "Placing your photo" },
  { beat: "section", say: "Adding the clinic" },
  { beat: "checking", say: "Checking links and phones" },
] as const;

/**
 * How changing the site works, shown on a small copy of the club's own site:
 * the request, Duna working on the exact part, the new page, and an owner
 * publishing it. It plays once when it is on screen, can be paused, and a
 * step can be picked. The steps say everything in words; the picture is
 * decoration. Under reduced motion each step is a still.
 */
export function HowItWorks({
  club,
  address,
  children,
}: {
  readonly club: string;
  readonly address: string;
  /** What follows the film, such as the plan. */
  readonly children?: ReactNode;
}) {
  const title = useId();
  const still = useReducedMotion();
  const [film, setFilm] = useState({ beat: 0, run: 0 });
  const [wanted, setWanted] = useState(true);
  const [onScreen, setOnScreen] = useState(false);
  const show = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const hero = useRef<HTMLDivElement>(null);
  const flyer = useRef<HTMLSpanElement>(null);
  const left = useRef({ of: "", ms: 0 });
  const { run } = film;
  // A still opens on the finished page; it changes when a step is picked.
  const beat = still && !run ? stillOf(2) : film.beat;
  const at = BEATS[beat]!;
  const ended = beat === LAST_BEAT;
  const playing = wanted && onScreen && !still;

  useEffect(() => {
    if (!show.current) return;
    const watch = new IntersectionObserver(
      ([entry]) => setOnScreen(Boolean(entry?.isIntersecting)),
      { threshold: 0.4 },
    );
    watch.observe(show.current);
    return () => watch.disconnect();
  }, []);

  const go = (to: number) => {
    setFilm((now) => ({ beat: to, run: now.run + 1 }));
  };

  // One beat after another; a pause keeps what is left of this one.
  useEffect(() => {
    if (!playing || beat === LAST_BEAT) return;
    const of = `${run}:${beat}`;
    if (left.current.of !== of) left.current = { of, ms: BEATS[beat]!.ms };
    const mine = left.current;
    const begun = performance.now();
    const timer = setTimeout(
      () => setFilm((now) => ({ ...now, beat: beat + 1 })),
      mine.ms,
    );
    return () => {
      clearTimeout(timer);
      mine.ms = Math.max(200, mine.ms - (performance.now() - begun));
    };
  }, [beat, playing, run]);

  // The attached photo leaves the conversation and lands on the page.
  useEffect(() => {
    if (at.id !== "ready" || still) return;
    const [from, to, box] = [thumb, hero, stage].map((part) =>
      part.current?.getBoundingClientRect(),
    );
    const photo = flyer.current;
    if (!from?.width || !to?.width || !box || !photo) return;
    photo.style.left = `${to.left - box.left}px`;
    photo.style.top = `${to.top - box.top}px`;
    photo.style.width = `${to.width}px`;
    photo.style.height = `${to.height}px`;
    const flight = photo.animate(
      [
        {
          opacity: 1,
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
        },
        { opacity: 1, transform: "none" },
      ],
      { duration: 900, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
    return () => flight.cancel();
  }, [at.id, run, still]);

  const has = (id: Parameters<typeof reached>[1]) => reached(beat, id);
  const working = at.step === 1;
  const live = at.id === "live";
  return (
    <Surface
      aria-labelledby={title}
      as="section"
      className="wh"
      data-beat={at.id}
      data-paused={playing || ended || still ? undefined : ""}
      variant="tide"
    >
      <div className="wh-top">
        <div className="wh-say">
          <SectionHeadline className="wh-title" id={title}>
            Change your website by asking
          </SectionHeadline>
          <ol className="wh-steps">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <button
                  aria-current={at.step === index ? "step" : undefined}
                  className="wh-step"
                  onClick={() => {
                    setWanted(true);
                    go(still ? stillOf(index) : firstBeatOf(index));
                  }}
                  type="button"
                >
                  <span className="wh-step__title">{step.title}</span>
                  <span className="wh-step__text">{step.text}</span>
                  <span aria-hidden="true" className="wh-step__line">
                    {at.step === index ? (
                      <span
                        key={run}
                        style={
                          {
                            "--wh-ms": `${stepMs(index)}ms`,
                          } as CSSProperties
                        }
                      />
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>

        <div className="wh-show" ref={show}>
          <div aria-hidden="true" className="wh-stage" key={run} ref={stage}>
            <div className="wh-browser">
              <div className="wh-bar">
                <span className="wh-address">
                  <span>{address}</span>
                </span>
                <Chip tone={live ? "positive" : "neutral"}>
                  {live ? "Live" : beat < 2 ? "Your site" : "Preview"}
                </Chip>
              </div>
              <div className="wh-page">
                {working ? (
                  <HorizonSweep className="wh-sweep" label="" />
                ) : null}
                <div className="wh-nav">
                  <b>{club}</b>
                  <span>Events</span>
                  <span>Coaches</span>
                  <span>Book</span>
                </div>
                <div className="wh-hero" ref={hero}>
                  {has("ready") ? <span className="wh-photo" /> : null}
                  {has("photo") && !has("ready") ? (
                    <Skeleton
                      className="wh-skeleton"
                      height="100%"
                      kind="block"
                    />
                  ) : (
                    <span className="wh-hero__title">Come and play</span>
                  )}
                </div>
                <div className="wh-under">
                  {has("ready") ? (
                    <div className="wh-clinic">
                      <span>
                        <b>Beginner clinic</b>
                        <small>Learn to pass, set and serve</small>
                      </span>
                      <span className="wh-book">Book</span>
                    </div>
                  ) : has("section") ? (
                    <Skeleton height="100%" kind="block" />
                  ) : null}
                </div>
                <div className="wh-rows">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </div>

            <div className="wh-panel">
              <p className="wh-panel__name">Ask Duna</p>
              {has("sent") && !has("press") ? (
                <div className="wh-message">
                  <span className="wh-thumb" ref={thumb} />
                  {REQUEST}
                </div>
              ) : null}
              {working ? (
                <ul className="wh-work">
                  {WORK.map(({ beat: id, say }) =>
                    has(id) ? (
                      <li data-now={at.id === id ? "" : undefined} key={id}>
                        {at.id === id ? (
                          <MicroRally label="" />
                        ) : (
                          <Icon name="check" size="inline" />
                        )}
                        {say}
                      </li>
                    ) : null,
                  )}
                </ul>
              ) : null}
              {has("ready") && !live ? (
                <div className="wh-ready">
                  <p>Your photo is at the top and the clinic is under it.</p>
                  <span
                    className={buttonClassName(
                      { variant: "primary", size: "sm" },
                      "wh-publish",
                    )}
                  >
                    Publish
                    {at.id === "press" ? <i className="wh-touch" /> : null}
                  </span>
                </div>
              ) : null}
              {live ? (
                <div className="wh-live">
                  <Icon name="check" />
                  <b>It&apos;s live</b>
                </div>
              ) : null}
              {at.id === "asking" ? (
                <div className="wh-typing">
                  <span className="wh-thumb" />
                  <p>
                    {REQUEST.split(" ").map((word, index) => (
                      <span
                        key={index}
                        style={{ "--wh-i": index } as CSSProperties}
                      >
                        {word}{" "}
                      </span>
                    ))}
                  </p>
                </div>
              ) : null}
            </div>
            <span className="wh-flyer" ref={flyer} />
            {live ? <PowderBurst className="wh-powder" size={520} /> : null}
          </div>
          <div className="wh-under-stage">
            <p>An example change. The photo is a generated image.</p>
            {still ? null : (
              <Button
                className="wh-control"
                onClick={() => {
                  if (ended) {
                    setWanted(true);
                    go(0);
                  } else setWanted(!wanted);
                }}
                size="sm"
                variant="ghost"
              >
                {ended ? "Play again" : wanted ? "Pause" : "Play"}
              </Button>
            )}
          </div>
        </div>
      </div>
      {children ? <Glass className="wh-offer">{children}</Glass> : null}
    </Surface>
  );
}
