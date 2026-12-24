/**
 * Demo fixtures: legal (owner: L3). The document registry (the shared list
 * in ../legal-documents), acceptances in every surface, accepted-as and
 * method, and requirements in every state. Content hashes are placeholders;
 * L3 computes the real SHA-256 of each published text.
 */
import { demoOrganization, demoPlayer } from "../demo";
import {
  legalDocument,
  legalDocuments,
  type LegalDocumentSlug,
} from "../legal-documents";
import { healthDemoIds } from "./health";
import { demoId } from "./ids";

const hash = (n: number) => n.toString(16).padStart(2, "0").repeat(32);
/** Terms a person has to agree to again when the text changes. */
const agreements = new Set<string>([
  "terms",
  "guardians-and-youth",
  "hq-terms",
  "duna-pay",
]);

const position = (slug: LegalDocumentSlug) =>
  legalDocuments.findIndex((entry) => entry.slug === slug) + 1;

export const legalDemoDocuments = legalDocuments.map((entry, index) => ({
  id: demoId("legal", index + 1),
  documentKey: entry.key as string,
  version: entry.version as string,
  title: entry.title as string,
  audience: entry.audience,
  contentHash: hash(index + 1),
  url: entry.path as string,
  publishedAt: "2026-12-24T00:00:00.000Z",
  effectiveAt: `${entry.effectiveDate}T00:00:00.000Z`,
  requiresReacceptance: agreements.has(entry.slug),
}));

const CURRENT = legalDocument("terms").version;
const mara = { personId: demoPlayer.id, displayName: demoPlayer.displayName };
const remy = { personId: healthDemoIds.child, displayName: "Remy Lewis" };
const sky = { personId: healthDemoIds.teen, displayName: "Sky Lewis" };

type Surface =
  | "web-sign-up"
  | "web-checkout"
  | "web-settings"
  | "player-app"
  | "pro-app"
  | "hq-onboarding"
  | "hq-settings"
  | "guardian-flow"
  | "admin-import";
const acceptance = (
  n: number,
  documentKey: string,
  documentVersion: string,
  surface: Surface,
  extra: Record<string, unknown> = {},
) => ({
  id: demoId("legal", 100 + n),
  documentKey,
  documentVersion,
  documentHash: hash(n),
  acceptedAs: "self" as "self" | "guardian" | "organization-authority",
  person: mara,
  surface,
  locale: "en-US",
  acceptanceMethod: "clickwrap" as
    "clickwrap" | "signed-order-form" | "admin-import",
  acceptedAt: `2026-11-${String(10 + n).padStart(2, "0")}T17:00:00.000Z`,
  ...extra,
});

export const legalDemoAcceptances = [
  acceptance(1, "consumer-terms", "2026-08-04", "web-sign-up"),
  acceptance(2, "privacy-policy", "2026-08-04", "player-app"),
  acceptance(3, "booking-and-refunds", CURRENT, "web-checkout"),
  acceptance(4, "messaging", CURRENT, "web-settings"),
  acceptance(5, "mobile-eula", "2026-08-04", "pro-app"),
  acceptance(6, "hq-terms", "2026-08-20", "hq-onboarding", {
    acceptedAs: "organization-authority",
    organizationId: demoOrganization.id,
  }),
  acceptance(7, "duna-pay", CURRENT, "hq-settings", {
    acceptedAs: "organization-authority",
    organizationId: demoOrganization.id,
    acceptanceMethod: "signed-order-form",
  }),
  acceptance(8, "guardians-and-youth", CURRENT, "guardian-flow", {
    acceptedAs: "guardian",
    onBehalfOf: remy,
  }),
  acceptance(9, "consumer-terms", "2026-08-04", "admin-import", {
    acceptanceMethod: "admin-import",
    person: sky,
  }),
];

const requirement = (slug: LegalDocumentSlug) => {
  const { key, path, title, version } = legalDocument(slug);
  return {
    documentKey: key,
    title,
    currentVersion: version,
    url: path as string,
    contentHash: hash(position(slug)),
  };
};

interface LegalDemoRequirement extends ReturnType<typeof requirement> {
  readonly state: "needs-reacceptance" | "accepted" | "needs-acceptance";
  readonly acceptedVersion?: string;
  readonly forPerson?: typeof sky;
}

export const legalDemoRequirements: readonly LegalDemoRequirement[] = [
  {
    ...requirement("terms"),
    state: "needs-reacceptance",
    acceptedVersion: "2026-08-04",
  },
  {
    ...requirement("booking-and-refunds"),
    state: "accepted",
    acceptedVersion: CURRENT,
  },
  {
    ...requirement("guardians-and-youth"),
    state: "needs-acceptance",
    forPerson: sky,
  },
];

export const legalDemo = {
  domain: "legal",
  documents: legalDemoDocuments,
  acceptances: legalDemoAcceptances,
  requirements: legalDemoRequirements,
} as const;
