"use client";

/**
 * The Player web app's moments (docs/product/moments.md): the newest outcome
 * the person has not seen yet, shown once and recorded as seen the moment it
 * appears, so it never plays again on another open.
 *
 * A big moment (a burst or a bloom) takes the screen: the ground crosses from
 * Night court to Golden hour for a win, to silver or bronze for those medals,
 * to the club's colour for a membership; the powder blooms across the whole
 * viewport and the medal or the mark, the headline and the actions sit in
 * the middle of it. A loss, a finished season and a place without a medal
 * are full screen too, and quiet: the ground cools to Tide and nothing is
 * thrown. Either way it is a dialog while it is open (focus stays inside and
 * goes back where it was), and a press anywhere outside the actions, or
 * Escape, puts it away. Only a puff stays small: a note in the corner that
 * never blocks the page.
 *
 * Sharing leads on a win, is a quiet button on a loss and is absent where
 * the server says a moment is not for sharing.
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
  Switch,
} from "@duna/ui/tideline";
import { usePathname } from "next/navigation";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppLink } from "@/components/app-shell/navigation";
import {
  markMomentsSeenAction,
  shareMomentAction,
  stopSharingMomentAction,
} from "./actions";
import {
  type MomentPresentation,
  nextMoment,
  presentMoment,
} from "./moments-model";
import { readShown, rememberShown } from "./shown";
import { setMomentOpen } from "./stage";

export function MomentsLayer({
  moments,
  here = false,
}: {
  readonly moments: readonly MomentsMoment[];
  /**
   * The page that triggered the moment asks for it itself (a match result,
   * an event match). Without it the layer shows on Home only: a page in the
   * middle of a task is left alone.
   */
  readonly here?: boolean;
}) {
  const [moment, setMoment] = useState<MomentsMoment>();
  const [sharing, setSharing] = useState(false);
  const marked = useRef(false);
  const home = usePathname() === "/app";
  const showing = here || home;

  useEffect(() => {
    if (marked.current || !showing) return;
    const next = nextMoment(moments, readShown());
    if (!next) return;
    marked.current = true;
    setMoment(next);
    rememberShown(next.key);
    void markMomentsSeenAction([next.key]);
  }, [moments, showing]);

  // While this layer has the screen a ring's level-up waits; put away (or
  // gone with the page), it may play. Only the layer that claimed it frees it.
  const claimed = useRef(false);
  useEffect(() => {
    const open = Boolean(
      moment && showing && presentMoment(moment).layer === "screen",
    );
    if (open) {
      claimed.current = true;
      setMomentOpen(true);
    } else if (claimed.current) {
      claimed.current = false;
      setMomentOpen(false);
    }
  }, [moment, showing]);
  useEffect(
    () => () => {
      if (claimed.current) setMomentOpen(false);
    },
    [],
  );

  if (!moment || !showing) return null;
  const look = presentMoment(moment);
  const dismiss = () => setMoment(undefined);
  const Shown = look.layer === "screen" ? MomentScreen : MomentNote;
  return (
    <>
      <Shown
        look={look}
        moment={moment}
        onDismiss={dismiss}
        onShare={() => setSharing(true)}
        sharing={sharing}
      />
      {look.share === "none" ? null : (
        <MomentShare moment={moment} onOpenChange={setSharing} open={sharing} />
      )}
    </>
  );
}

type ShownProps = {
  readonly moment: MomentsMoment;
  readonly look: MomentPresentation;
  readonly sharing: boolean;
  readonly onDismiss: () => void;
  readonly onShare: () => void;
};

/** The medal or the place chip, or the mark telling how it ended. */
function MomentArt({
  moment,
  look,
  size,
}: Pick<ShownProps, "moment" | "look"> & { readonly size: "note" | "screen" }) {
  if (moment.medal && !moment.medal.metal) {
    // From 4th down: a clean place chip, in the server's words.
    return (
      <span className={`td-place td-place--${size === "screen" ? "xl" : "lg"}`}>
        {moment.medal.label}
      </span>
    );
  }
  if (moment.medal) {
    return (
      <PlaceMedal
        arrive
        final
        place={moment.medal.place}
        ribbon={moment.organization?.colour}
        size={size === "screen" ? "xl" : "lg"}
        tied={moment.medal.shared}
      />
    );
  }
  return (
    <OutcomeMoment
      kind={look.colours ? "rally" : look.mark}
      sand={false}
      size={size === "screen" ? "lg" : "sm"}
    />
  );
}

function MomentActions({
  moment,
  look,
  onDismiss,
  onShare,
  dark,
}: Omit<ShownProps, "sharing"> & { readonly dark?: boolean }) {
  // One filled button: Share on a win, otherwise the next thing, otherwise
  // Done.
  const main = dark ? "light" : "primary";
  const leadsWithShare = look.share === "lead";
  const doneLeads = !leadsWithShare && !moment.next?.href;
  return (
    <>
      {leadsWithShare ? (
        <Button onClick={onShare} variant={main}>
          Share
        </Button>
      ) : null}
      {moment.next?.href ? (
        <AppLink
          className={buttonClassName({
            variant: leadsWithShare ? "secondary" : main,
          })}
          href={moment.next.href}
          onClick={onDismiss}
        >
          {moment.next.label}
        </AppLink>
      ) : null}
      {doneLeads ? (
        <Button onClick={onDismiss} variant={main}>
          Done
        </Button>
      ) : null}
      {look.share === "quiet" ? (
        <Button onClick={onShare} variant="ghost">
          Share
        </Button>
      ) : null}
      {doneLeads ? null : (
        <Button onClick={onDismiss} variant="ghost">
          Done
        </Button>
      )}
    </>
  );
}

/** Jost never sets a numeral: such a headline is set in Geist (CSS). */
const hasNumeral = (text: string) => (/\d/.test(text) ? "" : undefined);

const FOCUSABLE =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A big moment, over the whole viewport. A dialog while it is open; a press
 * anywhere outside the actions, or Escape, skips it.
 */
function MomentScreen({
  moment,
  look,
  sharing,
  onDismiss,
  onShare,
}: ShownProps) {
  const layer = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  // The cloud covers the viewport corner to corner.
  const [reach, setReach] = useState(0);

  useEffect(() => {
    setReach(Math.ceil(Math.hypot(window.innerWidth, window.innerHeight)));
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    actions.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => {
      document.body.style.overflow = overflow;
      // Back where the person was, when that is still on the page.
      if (before?.isConnected) before.focus();
    };
  }, []);

  useEffect(() => {
    if (sharing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    // From the next turn: the Escape that closed the share sheet is still
    // on its way up, and it must not close the moment too.
    const listen = setTimeout(
      () => window.addEventListener("keydown", onKey),
      0,
    );
    return () => {
      clearTimeout(listen);
      window.removeEventListener("keydown", onKey);
    };
  }, [sharing, onDismiss]);

  const keepFocus = (event: ReactKeyboardEvent) => {
    if (event.key !== "Tab") return;
    const stops = [
      ...(layer.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
    ];
    const first = stops[0];
    const last = stops.at(-1);
    if (!first || !last) return;
    const at = document.activeElement;
    if (event.shiftKey && (at === first || !layer.current?.contains(at))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && at === last) {
      event.preventDefault();
      first.focus();
    }
  };
  const skip = (event: ReactMouseEvent) => {
    if (!actions.current?.contains(event.target as Node)) onDismiss();
  };

  const medal = moment.medal;
  const marks = medal
    ? [...medal.marks, moment.prize?.label].filter(Boolean)
    : [];
  const club = look.colours?.[0];
  return (
    <div
      aria-label={moment.accessibilityLabel}
      aria-modal="true"
      className="td-moment-screen"
      data-ground={look.ground}
      data-moment-kind={moment.kind}
      data-moment-size={moment.size}
      onClick={skip}
      onKeyDown={keepFocus}
      ref={layer}
      role="dialog"
      style={club ? ({ "--td-moment-club": club } as CSSProperties) : undefined}
    >
      <div aria-hidden className="td-moment-screen__back">
        <div className="td-moment-screen__ground" />
        {look.powderPx && reach ? (
          <PowderBurst
            colours={look.colours}
            delayMs={240}
            size={reach}
            tone={look.powderTone}
          />
        ) : null}
      </div>
      <div className="td-moment-screen__scroll">
        <div className="td-moment-screen__body">
          {moment.organization ? (
            <p className="td-moment-screen__club">{moment.organization.name}</p>
          ) : null}
          <div aria-hidden className="td-moment-screen__art">
            <MomentArt look={look} moment={moment} size="screen" />
          </div>
          <h2
            className="td-moment-screen__title"
            data-numeral={hasNumeral(moment.title)}
          >
            {moment.title}
          </h2>
          <p className="td-moment-screen__detail">{moment.detail}</p>
          {marks.length ? (
            <ul className="td-moment-screen__marks" data-moment-place>
              {marks.map((mark) => (
                <li key={mark}>{mark}</li>
              ))}
            </ul>
          ) : null}
          <div className="td-moment-screen__actions" ref={actions}>
            <MomentActions
              dark
              look={look}
              moment={moment}
              onDismiss={onDismiss}
              onShare={onShare}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** A puff: a small note over the page's corner. It never blocks. */
function MomentNote({ moment, look, sharing, onDismiss, onShare }: ShownProps) {
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    if (sharing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    // A press anywhere else on the page puts it away: skippable with a tap.
    const onPress = (event: PointerEvent) => {
      if (!card.current?.contains(event.target as Node)) onDismiss();
    };
    // From the next turn, so the key or press that closed the share sheet
    // does not put the note away too.
    const listen = setTimeout(() => {
      window.addEventListener("keydown", onKey);
      window.addEventListener("pointerdown", onPress, true);
    }, 0);
    return () => {
      clearTimeout(listen);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, [sharing, onDismiss]);

  return (
    <section
      aria-label={moment.accessibilityLabel}
      className="td-moment"
      data-moment-kind={moment.kind}
      data-moment-size={moment.size}
      ref={card}
      role="status"
    >
      <div aria-hidden className="td-moment__art">
        {look.powderPx ? (
          <PowderBurst
            colours={look.colours}
            size={look.powderPx}
            tone={look.powderTone}
          />
        ) : null}
        <MomentArt look={look} moment={moment} size="note" />
      </div>
      <div className="td-moment__words">
        {moment.organization ? (
          <p className="td-moment__club">{moment.organization.name}</p>
        ) : null}
        <h2
          className="td-moment__title"
          data-numeral={hasNumeral(moment.title)}
        >
          {moment.title}
        </h2>
        <p className="td-moment__detail">{moment.detail}</p>
      </div>
      <div className="td-moment__actions">
        <MomentActions
          look={look}
          moment={moment}
          onDismiss={onDismiss}
          onShare={onShare}
        />
      </div>
    </section>
  );
}

type ShareStatus = "idle" | "working" | "copied" | "stopped" | "failed";

export function MomentShare({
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
      .then((response) => {
        if (current) setAnimated(response.ok);
        // Have the link preview's video made before the link is pasted
        // anywhere: a preview does not wait long for it.
        if (response.ok) {
          void fetch(`${link.path}/video.mp4`, { method: "HEAD" }).catch(
            () => undefined,
          );
        }
      })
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
        {/* The card as a message shows it: the picture, then the headline
            and where the link goes. */}
        <figure className="td-moment-share__preview">
          {link ? (
            <img
              alt={link.card.accessibilityLabel}
              className="td-moment-share__card"
              height={630}
              src={`${link.path}/card?f=link&v=${showRating ? 1 : 0}${hideOpponents ? 1 : 0}`}
              width={1200}
            />
          ) : (
            <div aria-hidden className="td-moment-share__card" />
          )}
          <figcaption className="td-moment-share__caption">
            <strong>{link?.card.headline ?? moment.title}</strong>
            <span>{url ? new URL(url).host : "Duna"}</span>
          </figcaption>
        </figure>
        <div className="td-moment-share__switches">
          <Switch
            checked={showRating}
            label="Show my rating"
            onCheckedChange={setShowRating}
          />
          <Switch
            checked={hideOpponents}
            label="Hide opponents’ names"
            onCheckedChange={setHideOpponents}
          />
        </div>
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
