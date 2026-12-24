/**
 * Duna's legal documents a person agrees to while signing up: the key an
 * acceptance is recorded under, the public address and the version in effect
 * today. The texts are in `apps/web/lib/legal-documents.ts`; a new version
 * changes both, so what is recorded is always what was shown.
 */
const legalDocuments = {
  terms: {
    key: "consumer-terms",
    title: "Duna Terms of Service",
    path: "/legal/terms",
    version: "2026-08-04",
  },
  "hq-terms": {
    key: "hq-terms",
    title: "Duna HQ Terms",
    path: "/legal/hq-terms",
    version: "2026-08-04",
  },
  privacy: {
    key: "privacy-policy",
    title: "Duna Privacy Policy",
    path: "/legal/privacy",
    version: "2026-08-04",
  },
} as const;

export type LegalDocumentSlug = keyof typeof legalDocuments;

export function legalDocument(slug: LegalDocumentSlug) {
  return legalDocuments[slug];
}
