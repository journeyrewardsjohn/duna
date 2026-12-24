import { legalDocument } from "@duna/core/legal-documents";
import {
  auditLog,
  getDatabase,
  legalAcceptances,
  organizations,
} from "@duna/db";
import type { User } from "@workos-inc/node";
import { and, eq } from "drizzle-orm";
import { resolveWorkOSPerson } from "./context";
import { log } from "@duna/observability";

/** The start of a sign-up from a screen that shows the terms carries this. */
export const SIGN_UP_TERMS_SHOWN = "sign-up-terms-shown";

/**
 * How recently the account must have been created. The notice says "By
 * creating an account you agree", so a person who already had one and used
 * the sign-up button by mistake has agreed to nothing here.
 */
const NEW_ACCOUNT_WINDOW_MS = 30 * 60_000;

export interface SignUpAcceptanceInput {
  readonly user: User;
  readonly surface: "web-sign-up" | "player-app";
  /** The site the documents were linked on, such as https://duna.coach. */
  readonly siteUrl: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly now?: Date;
}

export function isNewAccount(
  user: Pick<User, "createdAt">,
  now: Date,
): boolean {
  const created = Date.parse(user.createdAt);
  return (
    Number.isFinite(created) && now.getTime() - created <= NEW_ACCOUNT_WINDOW_MS
  );
}

/** What the person had in front of them when they agreed. */
export interface TermsAcceptanceEvidence {
  readonly surface: "web-sign-up" | "web-settings" | "player-app";
  /** The site the documents were linked on; duna.coach when left out. */
  readonly siteUrl?: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
  readonly requestId?: string;
  readonly now: Date;
}

/** The current terms, and whether this person has agreed to them. */
export async function termsStatus(personId: string) {
  const terms = legalDocument("terms");
  const existing = await getDatabase().query.legalAcceptances.findFirst({
    columns: { id: true },
    where: and(
      eq(legalAcceptances.personId, personId),
      eq(legalAcceptances.documentKey, terms.key),
      eq(legalAcceptances.documentVersion, terms.version),
      eq(legalAcceptances.acceptedAs, "self"),
    ),
  });
  return {
    accepted: Boolean(existing),
    version: terms.version,
    effectiveDate: terms.effectiveDate,
  };
}

/** One row per person and version. Returns whether a row was written. */
export async function saveTermsAcceptance(
  personId: string,
  evidence: TermsAcceptanceEvidence,
): Promise<boolean> {
  if ((await termsStatus(personId)).accepted) return false;
  const terms = legalDocument("terms");
  const privacy = legalDocument("privacy");
  const siteUrl = evidence.siteUrl ?? "https://duna.coach";
  await getDatabase()
    .insert(legalAcceptances)
    .values({
      personId,
      documentKey: terms.key,
      documentVersion: terms.version,
      acceptanceMethod: "clickwrap",
      evidence: {
        termsUrl: new URL(terms.path, siteUrl).toString(),
        privacyUrl: new URL(privacy.path, siteUrl).toString(),
        privacyVersion: privacy.version,
      },
      ipAddress: evidence.ipAddress?.slice(0, 64),
      userAgent: evidence.userAgent,
      requestId: evidence.requestId?.slice(0, 64),
      surface: evidence.surface,
      acceptedAt: evidence.now,
    });
  return true;
}

/**
 * The current HQ Terms, and whether anyone has agreed to them for this
 * organization. They include the Duna Pay Terms (hq-terms section 1). A demo
 * club has no one to bind, so it always counts as agreed.
 */
export async function organizationTermsStatus(organizationId: string) {
  const terms = legalDocument("hq-terms");
  const database = getDatabase();
  const [existing, organization] = await Promise.all([
    database.query.legalAcceptances.findFirst({
      columns: { id: true },
      where: and(
        eq(legalAcceptances.organizationId, organizationId),
        eq(legalAcceptances.documentKey, terms.key),
        eq(legalAcceptances.documentVersion, terms.version),
      ),
    }),
    database.query.organizations.findFirst({
      columns: { demoKind: true },
      where: eq(organizations.id, organizationId),
    }),
  ]);
  return {
    accepted: Boolean(existing) || Boolean(organization?.demoKind),
    version: terms.version,
    effectiveDate: terms.effectiveDate,
  };
}

/** One owner agrees for the whole organization, once per version. */
export async function saveOrganizationTermsAcceptance(
  personId: string,
  organizationId: string,
  evidence: Omit<TermsAcceptanceEvidence, "surface">,
): Promise<boolean> {
  if ((await organizationTermsStatus(organizationId)).accepted) return false;
  const terms = legalDocument("hq-terms");
  const dunaPay = legalDocument("duna-pay");
  const privacy = legalDocument("privacy");
  const siteUrl = evidence.siteUrl ?? "https://duna.coach";
  const database = getDatabase();
  const [saved] = await database
    .insert(legalAcceptances)
    .values({
      personId,
      organizationId,
      documentKey: terms.key,
      documentVersion: terms.version,
      acceptanceMethod: "clickwrap",
      acceptedAs: "organization-authority",
      evidence: {
        termsUrl: new URL(terms.path, siteUrl).toString(),
        dunaPayUrl: new URL(dunaPay.path, siteUrl).toString(),
        dunaPayVersion: dunaPay.version,
        privacyUrl: new URL(privacy.path, siteUrl).toString(),
        privacyVersion: privacy.version,
      },
      ipAddress: evidence.ipAddress?.slice(0, 64),
      userAgent: evidence.userAgent,
      requestId: evidence.requestId?.slice(0, 64),
      surface: "hq-settings",
      acceptedAt: evidence.now,
    })
    .returning({ id: legalAcceptances.id });
  await database.insert(auditLog).values({
    organizationId,
    actorPersonId: personId,
    actorType: "person",
    action: "organization.terms_accepted",
    entityType: "legal_acceptance",
    entityId: saved!.id,
    reason: `Accepted HQ Terms ${terms.version} and Duna Pay Terms ${dunaPay.version} for the organization.`,
    ipAddress: evidence.ipAddress?.slice(0, 64),
    createdAt: evidence.now,
  });
  return true;
}

/**
 * Records that a new player agreed to the current Terms of Service by
 * creating an account under the sign-up notice. Returns whether a row was
 * written.
 */
export async function recordSignUpAcceptance(
  input: SignUpAcceptanceInput,
): Promise<boolean> {
  const now = input.now ?? new Date();
  if (!isNewAccount(input.user, now)) return false;
  const person = await resolveWorkOSPerson(input.user);
  return saveTermsAcceptance(person.id, { ...input, now });
}

/** The same, for a sign-in that must finish even if the record can't be saved. */
export async function recordSignUpAcceptanceSafely(
  input: SignUpAcceptanceInput,
): Promise<void> {
  try {
    await recordSignUpAcceptance(input);
  } catch (error) {
    log.error("legal.sign_up_acceptance_failed", {
      surface: input.surface,
      error,
    });
  }
}
