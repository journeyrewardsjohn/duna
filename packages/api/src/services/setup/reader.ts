/**
 * The website reader seam for AI setup. Production uses the hosted reader
 * the repo already uses for site onboarding (`siteReader` in the provider
 * registry), which also runs a page's scripts. Without it, or when it does
 * not answer, Duna reads the page itself (./own-reader.ts). A site that
 * refuses the hosted reader has refused Duna: its answer is final. Tests
 * inject a recorded reader. Every call is wrapped in
 * `withProviderCall` (ids and timings only; page text never reaches a log).
 */
import Firecrawl from "@mendable/firecrawl-js";
import { log } from "@duna/observability";
import { withProviderCall } from "../../observability";
import { providerStatus } from "../../provider-readiness";
import { SetupReadError } from "./failure-reasons";
import { fullPicture, readHtml, type SiteLink, type SiteMedia } from "./html";
import { setupLimits } from "./limits";
import { createOwnSetupReader } from "./own-reader";

export interface SetupReaderBranding {
  readonly logo?: string | null;
  /** The site's icon, for a site whose logo could not be found. */
  readonly icon?: string | null;
  /** The picture the site gives link previews, usually its best photo. */
  readonly photo?: string | null;
  /** A short film file the home page plays. */
  readonly video?: string | null;
  readonly colors?: Readonly<Record<string, string | undefined>>;
  /** The logo, photo and colours were chosen by looking (./look.ts). */
  readonly lookedAt?: boolean;
}

export interface SetupReaderPage {
  /** Where the reader ended up after redirects. */
  readonly finalUrl: string;
  readonly statusCode?: number;
  readonly title?: string;
  readonly markdown: string;
  readonly links: readonly string[];
  readonly branding?: SetupReaderBranding;
  /** With `discover`: the page's links with the words on them. */
  readonly labelledLinks?: readonly SiteLink[];
  /** With `discover`: every picture, video and colour that may be theirs. */
  readonly media?: SiteMedia;
}

export interface SetupSiteReader {
  /** Reads one page; `discover` also asks for links and site branding. */
  read(
    url: string,
    options: { readonly discover: boolean },
  ): Promise<SetupReaderPage>;
  /** robots.txt text, or undefined when there is none or it cannot be read. */
  readRobots(origin: string): Promise<string | undefined>;
  /** Addresses the site lists in its sitemap; none when it has none. */
  readSitemap?(origin: string): Promise<readonly string[]>;
}

/** The hosted reader's look at a site, with whole pictures, not thumbnails. */
export function hostedBranding(found: {
  readonly logo?: string | null;
  readonly images?: {
    readonly logo?: string | null;
    readonly favicon?: string | null;
    readonly ogImage?: string | null;
  };
  readonly colors?: SetupReaderBranding["colors"];
}): SetupReaderBranding {
  const whole = (url: string | null | undefined) => url && fullPicture(url);
  return {
    logo: whole(found.logo ?? found.images?.logo),
    icon: found.images?.favicon,
    photo: whole(found.images?.ogImage),
    colors: found.colors,
  };
}

function readerKey(): string | undefined {
  return (
    process.env.FIRECRAWL_API_KEY?.trim() ||
    process.env.FIRECRAWL_API?.trim() ||
    undefined
  );
}

/** The hosted reader. Without it Duna still reads pages itself. */
function isHostedReaderConfigured(): boolean {
  return (
    providerStatus("siteReader") !== "not-configured" && Boolean(readerKey())
  );
}

/** The reader production uses: the hosted one, with Duna's own behind it. */
export function createSetupSiteReader(): SetupSiteReader {
  const own = createOwnSetupReader();
  if (!isHostedReaderConfigured()) return own;
  const hosted = createFirecrawlSetupReader();
  return {
    ...own,
    async read(url, options) {
      try {
        return await hosted.read(url, options);
      } catch (error) {
        log.warn("setup.reader.fell-back", {
          reason: error instanceof SetupReadError ? error.reason : "error",
        });
        return own.read(url, options);
      }
    },
  };
}

/** Maps a reader failure to a reason a person can act on. */
export function readerFailureReason(error: unknown): SetupReadError {
  if (error instanceof SetupReadError) return error;
  const status = (error as { status?: number }).status;
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (status === 401 || status === 403 || status === 429) {
    // 401/403 from the reader's own API mean Duna's key; from the site they
    // mean the site refused. The reader reports the site's code in the
    // page metadata instead, so an API-level refusal is "no response".
    return new SetupReadError(status === 429 ? "timed-out" : "no-response");
  }
  if (status === 408 || /timed? ?out|timeout/.test(message)) {
    return new SetupReadError("timed-out");
  }
  return new SetupReadError("no-response");
}

/** Classifies the site's own HTTP status as reported by the reader. */
export function siteStatusFailure(
  statusCode: number | undefined,
): SetupReadError | undefined {
  if (!statusCode || statusCode < 400) return undefined;
  if (
    statusCode === 401 ||
    statusCode === 403 ||
    statusCode === 429 ||
    statusCode === 451
  ) {
    return new SetupReadError("blocked-by-site");
  }
  if (statusCode === 408 || statusCode === 504)
    return new SetupReadError("timed-out");
  if (statusCode === 413) return new SetupReadError("too-large");
  return new SetupReadError("no-response");
}

function createFirecrawlSetupReader(): Pick<SetupSiteReader, "read"> {
  const apiKey = readerKey();
  if (!apiKey) throw new SetupReadError("no-response");
  const client = new Firecrawl({
    apiKey,
    timeoutMs: setupLimits.readerTimeoutMs + 10_000,
    maxRetries: 1,
  });
  return {
    async read(url, { discover }) {
      try {
        const document = await withProviderCall(
          "siteReader",
          "setup.scrape",
          () =>
            client.scrape(url, {
              formats: discover
                ? ["markdown", "links", "branding", "rawHtml"]
                : ["markdown"],
              // Footers carry phone numbers and addresses: read the whole page.
              onlyMainContent: false,
              blockAds: true,
              removeBase64Images: true,
              timeout: setupLimits.readerTimeoutMs,
              storeInCache: false,
            }),
        );
        const metadata = document.metadata ?? {};
        const finalUrl =
          (typeof metadata.url === "string" && metadata.url) ||
          (typeof metadata.sourceURL === "string" && metadata.sourceURL) ||
          url;
        const html =
          discover && document.rawHtml
            ? readHtml(document.rawHtml, finalUrl)
            : undefined;
        return {
          finalUrl,
          statusCode:
            typeof metadata.statusCode === "number"
              ? metadata.statusCode
              : undefined,
          title:
            typeof metadata.title === "string" ? metadata.title : undefined,
          markdown: document.markdown ?? "",
          links: document.links ?? [],
          ...(html ? { labelledLinks: html.links, media: html.media } : {}),
          branding: document.branding
            ? hostedBranding(document.branding)
            : undefined,
        };
      } catch (error) {
        throw readerFailureReason(error);
      }
    },
  };
}
