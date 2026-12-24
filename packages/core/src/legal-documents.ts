/**
 * The one list of Duna's legal documents: the key an acceptance is recorded
 * under, the public address, the version and the date it takes effect. Safe
 * on the client. The text itself is Markdown in `apps/web/content/legal`;
 * `legal-library.test.ts` there refuses a document whose front matter does
 * not agree with this list.
 *
 * A new version of a document changes its text, its front matter and its
 * entry here in one pull request.
 */

/** Who the documents are with, and where legal mail goes. No phone number is published. */
export const DUNA_LEGAL_ENTITY = {
  name: "Duna, LLC",
  description: "a North Carolina limited liability company",
  street: "9830 Windygap Rd",
  city: "Charlotte",
  region: "NC",
  postalCode: "28278",
  country: "US",
  /** One line, as the documents print it. */
  address: "9830 Windygap Rd, Charlotte, NC 28278",
  email: "legal@duna.coach",
} as const;

export const LEGAL_CENTER_PATH = "/legal";

export type LegalDocumentAudience =
  "players" | "guardians" | "organizations" | "everyone";

export interface LegalDocumentRecord {
  /** `legal_acceptances.document_key`. Never changes once recorded. */
  readonly key: string;
  /** The file and page slug. */
  readonly slug: string;
  readonly title: string;
  /** The public address on duna.coach. */
  readonly path: `/${string}`;
  readonly version: string;
  /** ISO date. */
  readonly effectiveDate: string;
  readonly audience: LegalDocumentAudience;
}

const VERSION = "2027-01-01";

const document = <const Slug extends string>(
  slug: Slug,
  title: string,
  audience: LegalDocumentAudience,
  key: string = slug,
) => ({
  key,
  slug,
  title,
  path: `/${slug}` as const,
  version: VERSION,
  effectiveDate: VERSION,
  audience,
});

export const legalDocuments = [
  document("terms", "Duna Terms of Service", "everyone", "consumer-terms"),
  document("guardians-and-youth", "Guardian and Youth Terms", "guardians"),
  document("fees-and-premium", "Player Fees and Duna Premium", "players"),
  document("booking-and-refunds", "Booking and Refund Policy", "players"),
  document(
    "eula",
    "Mobile App End User License Agreement",
    "everyone",
    "mobile-eula",
  ),
  document("hq-terms", "Duna HQ Terms", "organizations"),
  document("duna-pay", "Duna Pay Terms", "organizations"),
  document("privacy", "Duna Privacy Policy", "everyone", "privacy-policy"),
  document("ccpa", "California Privacy Notice", "everyone"),
  document("cookies", "Cookie Policy", "everyone"),
  document("childrens-privacy", "Children's Privacy Notice", "guardians"),
  document(
    "consumer-health-privacy",
    "Consumer Health Data Privacy Policy",
    "everyone",
  ),
  document("subprocessors", "Service Providers", "everyone"),
  document("marketing", "Marketing Consent Terms", "everyone"),
  document("messaging", "Messaging and Notifications Terms", "everyone"),
  document("acceptable-use", "Acceptable Use and Community Rules", "everyone"),
  document(
    "content-and-video",
    "Content, Video and Likeness Policy",
    "everyone",
  ),
  document("copyright", "Copyright and Takedown Policy", "everyone"),
] as const satisfies readonly LegalDocumentRecord[];

export type LegalDocumentSlug = (typeof legalDocuments)[number]["slug"];

export function legalDocument(slug: LegalDocumentSlug): LegalDocumentRecord {
  return legalDocuments.find((entry) => entry.slug === slug)!;
}
