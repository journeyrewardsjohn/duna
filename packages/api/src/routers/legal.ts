/**
 * Router seam: legal (owner: L3, terms acceptance). Document versions and
 * acceptances of any document key and version. Shapes are frozen in
 * ../contracts/legal.ts (W3-0).
 *
 * Mounted once in ../router.ts:
 *   public.legal    publicProcedure: the document registry
 *   player.legal    protectedProcedure: my acceptances, requirements, accept
 *   operator.legal  organizationProcedure: the organisation's acceptances;
 *                   accepting HQ / Duna Pay terms needs "members:write"
 *
 * The service records IP address, user agent and request id as evidence
 * from the request context, never from input. Every procedure returns its
 * fixture from @duna/core/demo/legal in demo mode and, except for
 * `terms` and `acceptTerms` on both routers (../legal-acceptance.ts), throws
 * `notImplementedYet` otherwise until L3 lands ../services/legal/.
 */
import { legalDemo } from "@duna/core/demo/legal";
import { legalDocument } from "@duna/core/legal-documents";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import {
  legalAcceptInputSchema,
  legalAcceptOrganizationTermsInputSchema,
  legalAcceptTermsInputSchema,
  legalAcceptanceSchema,
  legalDocumentInputSchema,
  legalDocumentVersionSchema,
  legalDocumentsInputSchema,
  legalOrganizationAcceptInputSchema,
  legalRequirementSchema,
  legalRequirementsInputSchema,
  legalTermsStatusSchema,
} from "../contracts/legal";
import {
  organizationTermsStatus,
  saveOrganizationTermsAcceptance,
  saveTermsAcceptance,
  termsStatus,
} from "../legal-acceptance";
import { usesDemoData } from "../services/data-source";
import { notImplementedYet } from "./not-implemented";
import { domainSeamStatus, domainSeamStatusSchema } from "./seam-status";

const DOMAIN = "legal";
const DEMO_NOW = "2026-11-27T22:30:00.000Z";
const acceptWrites = rateLimitMiddleware({
  id: "legal-accept",
  capacity: 20,
  refillPerMinute: 10,
});

/** Current = the latest effective version per key (drafts win over published in demo). */
function demoCurrentDocuments() {
  const byKey = new Map<string, (typeof legalDemo.documents)[number]>();
  for (const document of legalDemo.documents) {
    if (!byKey.has(document.documentKey)) {
      byKey.set(document.documentKey, document);
    }
  }
  return [...byKey.values()];
}

function demoAccepted(
  documents: readonly {
    documentKey: string;
    version: string;
    documentHash: string;
  }[],
  extra: Record<string, unknown>,
) {
  const base = legalDemo.acceptances[0]!;
  return documents.map((document, index) => ({
    ...base,
    id: `${base.id.slice(0, -4)}${String(9000 + index)}`,
    documentKey: document.documentKey,
    documentVersion: document.version,
    documentHash: document.documentHash,
    acceptedAt: DEMO_NOW,
    ...extra,
  }));
}

export const legalPublicRouter = router({
  status: publicProcedure
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** Current version of every document (the Legal Center). */
  documents: publicProcedure
    .input(legalDocumentsInputSchema)
    .output(z.array(legalDocumentVersionSchema))
    .query(({ input }) => {
      if (usesDemoData()) {
        return demoCurrentDocuments().filter(
          (document) => !input.audience || document.audience === input.audience,
        );
      }
      return notImplementedYet(DOMAIN, "documents");
    }),

  /** One document version (the current one when version is omitted). */
  document: publicProcedure
    .input(legalDocumentInputSchema)
    .output(legalDocumentVersionSchema)
    .query(({ input }) => {
      if (usesDemoData()) {
        const document = legalDemo.documents.find(
          (candidate) =>
            candidate.documentKey === input.documentKey &&
            (!input.version || candidate.version === input.version),
        );
        if (!document) throw new TRPCError({ code: "NOT_FOUND" });
        return document;
      }
      return notImplementedYet(DOMAIN, "document");
    }),
});

export const legalPlayerRouter = router({
  status: protectedProcedure
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** My acceptances, and those I made for minors I manage. */
  myAcceptances: protectedProcedure
    .output(z.array(legalAcceptanceSchema))
    .query(() => {
      if (usesDemoData()) {
        return legalDemo.acceptances.filter(
          (acceptance) => acceptance.acceptedAs !== "organization-authority",
        );
      }
      return notImplementedYet(DOMAIN, "myAcceptances");
    }),

  /**
   * Whether I have agreed to the current Terms of Service. The Player app
   * and website ask once per version when I haven't. Demo people, and a
   * manager viewing as a demo member, are never asked.
   */
  terms: protectedProcedure.output(legalTermsStatusSchema).query(({ ctx }) => {
    if (usesDemoData() || ctx.actor.isDemo || ctx.actor.viewAs) {
      const { version, effectiveDate } = legalDocument("terms");
      return { accepted: true, version, effectiveDate };
    }
    return termsStatus(ctx.actor.personId);
  }),

  /** I agree to the current Terms of Service, for myself only. */
  acceptTerms: protectedProcedure
    .use(acceptWrites)
    .input(legalAcceptTermsInputSchema)
    .output(legalTermsStatusSchema)
    .mutation(async ({ ctx, input }) => {
      const { version, effectiveDate } = legalDocument("terms");
      if (input.version !== version) {
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "The terms changed while this was open. Reload to read the new version.",
        });
      }
      if (ctx.actor.viewAs) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the player can agree to the terms.",
        });
      }
      if (!usesDemoData() && !ctx.actor.isDemo) {
        await saveTermsAcceptance(ctx.actor.personId, {
          surface: input.surface,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          requestId: ctx.requestId,
          now: ctx.now,
        });
      }
      return { accepted: true, version, effectiveDate };
    }),

  /** What still needs (re)acceptance before continuing on a surface. */
  requirements: protectedProcedure
    .input(legalRequirementsInputSchema)
    .output(z.array(legalRequirementSchema))
    .query(({ input }) => {
      if (usesDemoData()) {
        return legalDemo.requirements.filter(
          (requirement) =>
            !input.forPersonId ||
            ("forPerson" in requirement &&
              requirement.forPerson?.personId === input.forPersonId),
        );
      }
      return notImplementedYet(DOMAIN, "requirements");
    }),

  /** Accept one or more documents, for myself or a managed minor. */
  accept: protectedProcedure
    .use(acceptWrites)
    .input(legalAcceptInputSchema)
    .output(z.array(legalAcceptanceSchema))
    .mutation(({ input }) => {
      if (usesDemoData()) {
        const minor = input.onBehalfOfPersonId
          ? {
              acceptedAs: "guardian" as const,
              onBehalfOf: {
                personId: input.onBehalfOfPersonId,
                displayName: "Managed player",
              },
            }
          : {};
        return demoAccepted(input.documents, {
          surface: input.surface,
          ...(input.locale ? { locale: input.locale } : {}),
          ...minor,
        });
      }
      return notImplementedYet(DOMAIN, "accept");
    }),
});

export const legalOperatorRouter = router({
  status: organizationProcedure("members:read")
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** The organisation's accepted terms (HQ terms, Duna Pay terms). */
  acceptances: organizationProcedure("members:read")
    .output(z.array(legalAcceptanceSchema))
    .query(() => {
      if (usesDemoData()) {
        return legalDemo.acceptances.filter(
          (acceptance) => acceptance.acceptedAs === "organization-authority",
        );
      }
      return notImplementedYet(DOMAIN, "acceptances");
    }),

  /**
   * Whether the organisation still has to agree to the current HQ Terms. Only
   * its owner is ever asked: staff can't sign for it, so they see "accepted".
   */
  terms: organizationProcedure("members:read")
    .output(legalTermsStatusSchema)
    .query(({ ctx }) => {
      if (
        usesDemoData() ||
        ctx.actor.isDemo ||
        ctx.actor.viewAs ||
        !ctx.actor.roles.includes("owner")
      ) {
        const { version, effectiveDate } = legalDocument("hq-terms");
        return { accepted: true, version, effectiveDate };
      }
      return organizationTermsStatus(ctx.organizationId);
    }),

  /** The owner agrees to the HQ and Duna Pay Terms for the organisation. */
  acceptTerms: organizationProcedure("members:write")
    .use(acceptWrites)
    .input(legalAcceptOrganizationTermsInputSchema)
    .output(legalTermsStatusSchema)
    .mutation(async ({ ctx, input }) => {
      const { version, effectiveDate } = legalDocument("hq-terms");
      if (!ctx.actor.roles.includes("owner") || ctx.actor.viewAs) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the club’s owner can agree to these terms.",
        });
      }
      if (input.version !== version) {
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "The terms changed while this was open. Reload to read the new version.",
        });
      }
      if (!usesDemoData() && !ctx.actor.isDemo) {
        await saveOrganizationTermsAcceptance(
          ctx.actor.personId,
          ctx.organizationId,
          {
            ipAddress: ctx.ipAddress,
            userAgent: ctx.userAgent,
            requestId: ctx.requestId,
            now: ctx.now,
          },
        );
      }
      return { accepted: true, version, effectiveDate };
    }),

  /** Accept for the organisation; the person confirms authority to bind it. */
  accept: organizationProcedure("members:write")
    .use(acceptWrites)
    .input(legalOrganizationAcceptInputSchema)
    .output(z.array(legalAcceptanceSchema))
    .mutation(({ input, ctx }) => {
      if (usesDemoData()) {
        return demoAccepted(input.documents, {
          acceptedAs: "organization-authority" as const,
          organizationId: ctx.organizationId,
          surface: input.surface,
        });
      }
      return notImplementedYet(DOMAIN, "accept");
    }),
});
