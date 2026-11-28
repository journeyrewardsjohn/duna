"use client";

import { renderWebsitePage } from "@duna/api/website-document";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  framedPreview,
  type WebsiteDocument,
  type WebsitePublicContext,
} from "./website-model";

/** The widths the preview shows: a phone, and a laptop scaled to fit. */
export const PREVIEW_WIDTHS = { phone: 390, desktop: 1280 } as const;
export type PreviewWidth = keyof typeof PREVIEW_WIDTHS;

/**
 * The club's page exactly as the publisher renders it (the same renderer,
 * `renderWebsitePage`), in a frame that runs no script and cannot navigate.
 * A desktop width is drawn at 1280 and scaled down to the pane; a phone at
 * 390, centred. Re-renders as the person types.
 */
export function SitePreview({
  document,
  context,
  page,
  width,
  label,
}: {
  readonly document: WebsiteDocument;
  readonly context: WebsitePublicContext;
  readonly page: string;
  readonly width: PreviewWidth;
  /** Names the frame: "Preview of the home page, with your changes". */
  readonly label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState<number>(PREVIEW_WIDTHS.desktop);
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setAvailable(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const html = useMemo(() => {
    try {
      return framedPreview(
        renderWebsitePage({ document, context, slug: page, preview: true }),
      );
    } catch {
      return undefined;
    }
  }, [document, context, page]);
  const frameWidth = PREVIEW_WIDTHS[width];
  const scale = Math.min(1, available / frameWidth);
  const frameHeight = width === "phone" ? 760 : 900;
  return (
    <div className="ws-preview__stage" data-width={width} ref={host}>
      {html ? (
        <div
          className="ws-preview__device"
          style={{
            width: frameWidth * scale,
            height: frameHeight * scale,
          }}
        >
          <iframe
            className="ws-preview__frame"
            sandbox=""
            srcDoc={html}
            style={{
              width: frameWidth,
              height: frameHeight,
              transform: `scale(${scale})`,
            }}
            title={label}
          />
        </div>
      ) : (
        <p className="ws-quiet" role="status">
          This version can&apos;t be shown. Its words don&apos;t fit the page
          yet.
        </p>
      )}
    </div>
  );
}
