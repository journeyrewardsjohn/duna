"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Button } from "../button";
import { buttonClassName } from "../button/button-style";
import { Sheet, SheetContent } from "../dialog";
import {
  type ShareCard,
  type ShareCardInput,
  shareCardQuery,
  toShareCard,
} from "./celebration-core";
import { SHARE_CARD_SIZE, ShareCardArt } from "./share-card-art";

/** Where the web app draws the card image. */
export const SHARE_CARD_ROUTE = "/api/og/share";

/** The image URL for a card (already through the card rules). */
export function shareCardImageUrl(
  card: ShareCard,
  {
    base = SHARE_CARD_ROUTE,
    format = "story",
  }: { base?: string; format?: "story" | "link" } = {},
): string {
  return `${base}?${shareCardQuery(card, format)}`;
}

export interface ShareSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The moment as the screen knows it: the card rules are applied here. */
  input: ShareCardInput;
  /** The page the share links to (the match, the event, the club). */
  url: string;
  /** The words that go with the link. Default: the card's title. */
  text?: string;
  /** Where the image route lives (an absolute origin off the web app). */
  imageBase?: string;
  /** The sheet's title. Default "Share". */
  title?: ReactNode;
}

type Status = "idle" | "copied" | "shared" | "failed";

/**
 * One way to share every outcome: the card, as it will look, then Share
 * (the system share sheet, with the image where the browser can attach
 * one), Copy link and Save image. The card is drawn from `input` after the
 * card rules (`toShareCard`): no money, no health data, juniors as first
 * name and initial with no rating, and no photo. Confirmed results only:
 * the screen opens this after the result is final.
 */
export function ShareSheet({
  open,
  onOpenChange,
  input,
  url,
  text,
  imageBase,
  title = "Share",
}: ShareSheetProps) {
  const card = useMemo(() => toShareCard(input), [input]);
  const image = shareCardImageUrl(card, { base: imageBase });
  const [status, setStatus] = useState<Status>("idle");
  const words = text ?? card.title;

  const share = async () => {
    try {
      const file = await imageFile(image, card.moment);
      const data: ShareData = { title: card.title, text: words, url };
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ ...data, files: [file] });
      } else {
        await navigator.share(data);
      }
      setStatus("shared");
    } catch (error) {
      // Closing the system sheet is not a failure.
      if ((error as Error)?.name !== "AbortError") setStatus("failed");
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };

  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";
  const preview = 0.2;
  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetContent
        className="td-share"
        closeLabel="Close sharing"
        title={title}
      >
        <div
          aria-label={`Share card: ${card.title}`}
          className="td-share__preview"
          role="img"
          style={{
            width: SHARE_CARD_SIZE.story.width * preview,
            height: SHARE_CARD_SIZE.story.height * preview,
          }}
        >
          <ShareCardArt card={card} scale={preview} />
        </div>
        <div className="td-share__actions">
          {canShare ? (
            <Button onClick={share} variant="primary">
              Share
            </Button>
          ) : null}
          <Button onClick={copy} variant="secondary">
            Copy link
          </Button>
          <a
            className={buttonClassName({ variant: "ghost" })}
            download={`duna-${card.moment}.png`}
            href={image}
          >
            Save image
          </a>
        </div>
        <p aria-live="polite" className="td-share__status">
          {status === "copied"
            ? "Link copied."
            : status === "failed"
              ? "That didn't work. Copy the link instead."
              : ""}
        </p>
      </SheetContent>
    </Sheet>
  );
}

async function imageFile(src: string, moment: string): Promise<File | null> {
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const blob = await response.blob();
    return new File([blob], `duna-${moment}.png`, {
      type: blob.type || "image/png",
    });
  } catch {
    return null;
  }
}
