import type { WebsiteCapabilities } from "./website-capabilities";
import type { WebsiteDocument, WebsitePublicContext } from "./website-model";

/**
 * What the Website screen is handed (serialisable): the site, its live and
 * working versions, its changes, its address and plan, what the viewer may
 * do and what is set up. Built by `website-data.ts` from the website
 * service, or by `website-demo.ts` on demo data.
 */

export type ChangeStatus =
  /** Saved, waiting for a person to publish. */
  | "unpublished"
  /** What visitors see now. */
  | "live"
  /** Being published right now. */
  | "publishing"
  /** An earlier version that can be previewed or made live again. */
  | "earlier"
  /** Duna is still making it. */
  | "working"
  /** Duna could not make it; nothing changed. */
  | "failed"
  /** Thrown away before it was published. */
  | "discarded";

export interface WebsiteChange {
  readonly id: string;
  /** What was asked, or the hand edit's summary. */
  readonly request: string;
  /** What changed, in Duna's or the editor's words. */
  readonly summary?: string;
  /** Asked of Duna, edited by hand, or the page the site started from. */
  readonly origin: "duna" | "hand" | "start";
  readonly status: ChangeStatus;
  readonly createdAt: string;
  /** Duna's message when it could not finish. */
  readonly error?: string;
  /** The version's document, when it was built. */
  readonly document?: WebsiteDocument;
}

export interface WebsitePlan {
  readonly active: boolean;
  /** Ends at the end of the paid period and will not renew. */
  readonly ending: boolean;
  readonly status: string;
  readonly priceMinor: number;
  readonly currency: string;
  readonly monthlyCredits: number;
  readonly creditsAvailable: number;
  /** Credits one change Duna makes uses (the first preview is free). */
  readonly editCredits: number;
  readonly periodEndsAt?: string;
  /** Billing can take a payment here. */
  readonly checkoutConfigured: boolean;
}

export interface WebsiteSiteSummary {
  readonly id: string;
  readonly name: string;
}

export interface WebsiteView {
  readonly demo: boolean;
  readonly organization: string;
  readonly sites: readonly WebsiteSiteSummary[];
  readonly site: {
    readonly id: string;
    readonly name: string;
    readonly brief: string;
    readonly sourceUrl?: string;
    readonly inspirationUrls: readonly string[];
    /** The domain the club connected, once it works. */
    readonly domain?: string;
    /** The live address (the domain, or the address on Duna Hosting). */
    readonly liveUrl?: string;
    readonly publishing: boolean;
    readonly needsAttention: boolean;
    /** Hosting has been set up for this site (after the first publish). */
    readonly hosted: boolean;
  };
  readonly context: WebsitePublicContext;
  /** What visitors see now. */
  readonly live?: { readonly id: string; readonly document: WebsiteDocument };
  /** The newest built version (the working draft); the live one when nothing is waiting. */
  readonly draft?: { readonly id: string; readonly document: WebsiteDocument };
  /** Newest first. */
  readonly changes: readonly WebsiteChange[];
  readonly working?: { readonly id: string; readonly request: string };
  readonly plan: WebsitePlan;
  /** Outside services: Duna's AI (asking) and Duna Hosting (publishing). */
  readonly setup: { readonly generation: boolean; readonly hosting: boolean };
  readonly permissions: { readonly edit: boolean; readonly publish: boolean };
  readonly capabilities: WebsiteCapabilities;
  /** At most three websites per club. */
  readonly canCreateAnother: boolean;
}

/** The unpublished changes, newest first. */
export function unpublishedChanges(view: Pick<WebsiteView, "changes">) {
  return view.changes.filter((change) => change.status === "unpublished");
}
