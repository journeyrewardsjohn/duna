"use client";

/**
 * The Player web app's moments (docs/product/moments.md): the newest outcome
 * the person has not seen yet, shown once as a small card that floats over
 * the page's corner. It never blocks: the page underneath stays usable, one
 * click or Escape puts it away, and it is recorded as seen the moment it
 * appears so it never plays again on another open. A win throws powder (a
 * puff, a burst or a full bloom); a loss or a finished season is quiet, with
 * the one useful next thing; a placing shows its medal or a clean place
 * chip. Sharing leads on a win, is a quiet button on a loss and is absent
 * where the server says a moment is not for sharing.
 */
import type { MomentsMoment, MomentsShareLinkOutput } from "@duna/api";
import {
  Button,
  buttonClassName,
  OutcomeMoment,
  PlaceMedal,
  PowderBurst,
  Sheet,
  SheetContent,
} from "@duna/ui/tideline";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import {
  markMomentsSeenAction,
  shareMomentAction,
  stopSharingMomentAction,
} from "./actions";
import { nextMoment, presentMoment } from "./moments-model";

const SHOWN_KEY = "duna.moments.shown";

function readShown(): Set<string> {
  try {
    return new Set(
      JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? "[]") as string[],
    );
  } catch {
    return new Set();
  }
}

function rememberShown(key: string) {
  try {
    const shown = [...readShown(), key].slice(-60);
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify(shown));
  } catch {
    // Private mode: the server's record is enough.
  }
}

export function MomentsLayer({
  moments,
}: {
  readonly moments: readonly MomentsMoment[];
}) {
  const [moment, setMoment] = useState<MomentsMoment>();
  const [sharing, setSharing] = useState(false);
  const marked = useRef(false);
  const card = useRef<HTMLElement>(null);
  // Home is where a moment lands; a page in the middle of a task is left alone.
  const home = usePathname() === "/app";

  useEffect(() => {
    if (marked.current || !home) return;
    const next = nextMoment(moments, readShown());
    if (!next) return;
    marked.current = true;
    setMoment(next);
    rememberShown(next.key);
    void markMomentsSeenAction([next.key]);
  }, [moments, home]);

  useEffect(() => {
    if (!moment || sharing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoment(undefined);
    };
    // A press anywhere else on the page puts it away: skippable with a tap.
    const onPress = (event: PointerEvent) => {
      if (!card.current?.contains(event.target as Node)) setMoment(undefined);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, [moment, sharing]);

  if (!moment || !home) return null;
  const look = presentMoment(moment);
  const dismiss = () => setMoment(undefined);
  return (
    <>
      <section
        aria-label={moment.accessibilityLabel}
        className="td-moment"
        data-moment-kind={moment.kind}
        data-moment-size={moment.size}
        ref={card}
        role="status"
      >
        <div aria-hidden className="td-moment__art">
          {look.medal && moment.medal ? (
            <>
              {look.powderPx ? (
                <PowderBurst size={look.powderPx} tone="golden" />
              ) : null}
              <PlaceMedal
                final
                place={moment.medal.place}
                size="lg"
                tied={moment.medal.shared}
              />
            </>
          ) : look.colours ? (
            <>
              <PowderBurst colours={look.colours} size={look.powderPx} />
              <OutcomeMoment kind="rally" sand={false} size="sm" />
            </>
          ) : (
            <>
              {look.powderPx ? (
                <PowderBurst size={look.powderPx} tone="golden" />
              ) : null}
              <OutcomeMoment kind={look.mark} sand={false} size="sm" />
            </>
          )}
        </div>
        <div className="td-moment__words">
          {moment.organization ? (
            <p className="td-moment__club">{moment.organization.name}</p>
          ) : null}
          <h2 className="td-moment__title">{moment.title}</h2>
          <p className="td-moment__detail">{moment.detail}</p>
          {moment.medal ? (
            <p className="td-moment__detail" data-moment-place>
              {[moment.medal.label, ...moment.medal.marks, moment.prize?.label]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
        </div>
        <div className="td-moment__actions">
          {look.share === "lead" ? (
            <Button onClick={() => setSharing(true)} variant="primary">
              Share
            </Button>
          ) : null}
          {moment.next?.href ? (
            <AppLink
              className={buttonClassName({
                variant: look.share === "lead" ? "secondary" : "primary",
              })}
              href={moment.next.href}
              onClick={dismiss}
            >
              {moment.next.label}
            </AppLink>
          ) : null}
          {look.share === "quiet" ? (
            <Button onClick={() => setSharing(true)} variant="ghost">
              Share
            </Button>
          ) : null}
          <Button onClick={dismiss} variant="ghost">
            Done
          </Button>
        </div>
      </section>
      {look.share === "none" ? null : (
        <MomentShare moment={moment} onOpenChange={setSharing} open={sharing} />
      )}
    </>
  );
}

type ShareStatus = "idle" | "working" | "copied" | "stopped" | "failed";

function MomentShare({
  moment,
  open,
  onOpenChange,
}: {
  readonly moment: MomentsMoment;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const [showRating, setShowRating] = useState(false);
  const [hideOpponents, setHideOpponents] = useState(false);
  const [link, setLink] = useState<MomentsShareLinkOutput>();
  const [status, setStatus] = useState<ShareStatus>("idle");
  const [message, setMessage] = useState("");
  const [animated, setAnimated] = useState(false);

  // The link is made when the sheet opens and remade when a switch changes:
  // the card people receive always matches the preview.
  useEffect(() => {
    if (!open) return;
    let current = true;
    setStatus("working");
    void shareMomentAction({ key: moment.key, showRating, hideOpponents }).then(
      (result) => {
        if (!current) return;
        if (result.ok) {
          setLink(result.value);
          setStatus("idle");
          setMessage("");
        } else {
          setLink(undefined);
          setStatus("failed");
          setMessage(result.message);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [open, moment.key, showRating, hideOpponents]);

  const url = useMemo(
    () => (link ? new URL(link.path, window.location.origin).href : ""),
    [link],
  );

  // A quiet moment has no cloud and so no animation to send.
  useEffect(() => {
    setAnimated(false);
    if (!link) return;
    let current = true;
    void fetch(`${link.path}/card.gif`, { method: "HEAD" })
      .then((response) => current && setAnimated(response.ok))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [link]);

  const file = async (path: string, name: string, type: string) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error("card");
    return new File([await response.blob()], name, { type });
  };
  const send = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      if ((error as Error)?.name === "AbortError") return;
      setStatus("failed");
      setMessage("That didn’t work. Copy the link instead.");
    }
  };
  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  const shareFile = async (path: string, name: string, type: string) => {
    const attachment = await file(path, name, type);
    if (canShare && navigator.canShare?.({ files: [attachment] })) {
      await navigator.share({ files: [attachment], title: moment.title });
      return;
    }
    // No file sharing here (most desktop browsers): save it instead.
    const href = URL.createObjectURL(attachment);
    const anchor = Object.assign(document.createElement("a"), {
      href,
      download: name,
    });
    anchor.click();
    URL.revokeObjectURL(href);
  };

  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetContent
        className="td-share"
        closeLabel="Close sharing"
        title="Share"
      >
        {link ? (
          <img
            alt={link.card.accessibilityLabel}
            className="td-moment-share__card"
            height={1080}
            src={`${link.path}/card?f=square&v=${showRating ? 1 : 0}${hideOpponents ? 1 : 0}`}
            width={1080}
          />
        ) : (
          <div aria-hidden className="td-moment-share__card" />
        )}
        <label className="td-moment-share__switch">
          <input
            checked={showRating}
            onChange={(event) => setShowRating(event.target.checked)}
            type="checkbox"
          />
          Show my rating
        </label>
        <label className="td-moment-share__switch">
          <input
            checked={hideOpponents}
            onChange={(event) => setHideOpponents(event.target.checked)}
            type="checkbox"
          />
          Hide opponents’ names
        </label>
        <div className="td-share__actions">
          {canShare ? (
            <Button
              disabled={!link}
              onClick={() =>
                send(() => navigator.share({ title: moment.title, url }))
              }
              variant="primary"
            >
              Share link
            </Button>
          ) : null}
          <Button
            disabled={!link}
            onClick={() =>
              send(async () => {
                await navigator.clipboard.writeText(url);
                setStatus("copied");
                setMessage("Link copied.");
              })
            }
            variant={canShare ? "secondary" : "primary"}
          >
            Copy link
          </Button>
          {animated && link ? (
            <Button
              onClick={() =>
                send(() =>
                  shareFile(
                    `${link.path}/card.gif`,
                    "duna-moment.gif",
                    "image/gif",
                  ),
                )
              }
              variant="secondary"
            >
              Send the animation
            </Button>
          ) : null}
          {link ? (
            <a
              className={buttonClassName({ variant: "ghost" })}
              download="duna-moment.png"
              href={`${link.path}/card?f=story`}
            >
              Save image
            </a>
          ) : null}
          {link ? (
            <Button
              onClick={() =>
                send(async () => {
                  const result = await stopSharingMomentAction(link.token);
                  if (!result.ok) throw new Error(result.message);
                  setLink(undefined);
                  setStatus("stopped");
                  setMessage("Sharing stopped. The link no longer works.");
                })
              }
              variant="ghost"
            >
              Stop sharing
            </Button>
          ) : null}
        </div>
        <p aria-live="polite" className="td-share__status">
          {status === "working" ? "Getting your link ready…" : message}
        </p>
      </SheetContent>
    </Sheet>
  );
}
