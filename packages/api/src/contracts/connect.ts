/**
 * Contract: Duna Connect (owner: CONNECT). "Sign in with Duna" for a club's
 * own website (docs/product/connect.md). Procedures:
 *   operator.connect.origins / addOrigin / removeOrigin  (members:write)
 *   player.connect.sites / signOutSite                   (the member's own)
 *   player.siteProfile                                    (what a club site may read)
 */
import { z } from "zod";

export const connectSiteOriginSchema = z.object({
  id: z.string().uuid(),
  origin: z.string(),
  host: z.string(),
  addedAt: z.iso.datetime(),
  addedBy: z.string().optional(),
  signedInMembers: z.number().int().nonnegative(),
});

export const connectSiteOriginsSchema = z.object({
  origins: z.array(connectSiteOriginSchema).readonly(),
  limit: z.number().int().positive(),
});

export const connectAddOriginInputSchema = z.object({
  origin: z.string().trim().min(8).max(300),
  idempotencyKey: z.string().uuid(),
});

export const connectRemoveOriginInputSchema = z.object({
  originId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
});

export const connectOriginChangeSchema = z.object({
  id: z.string().uuid(),
  origin: z.string(),
});

export const memberSiteConnectionSchema = z.object({
  grantId: z.string().uuid(),
  organizationName: z.string(),
  origin: z.string(),
  host: z.string(),
  approvedAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().optional(),
});

export const memberSiteConnectionsSchema = z
  .array(memberSiteConnectionSchema)
  .readonly();

export const signOutSiteInputSchema = z.object({
  grantId: z.string().uuid(),
});

/**
 * What a club website may know about the signed-in member: their own name
 * and email, and their household's display names. Nothing about other
 * clubs, health, payment methods or devices.
 */
export const siteProfileSchema = z.object({
  user: z.object({
    id: z.string().uuid(),
    displayName: z.string(),
    email: z.string().nullable(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
  }),
  household: z
    .array(
      z.object({
        personId: z.string(),
        displayName: z.string(),
        initials: z.string(),
        relationship: z.string(),
        role: z.enum(["guardian", "dependent"]),
        verified: z.boolean(),
        ageBand: z.enum(["unknown", "under-13", "teen", "adult"]).optional(),
      }),
    )
    .readonly(),
});

export type ConnectSiteOrigins = z.infer<typeof connectSiteOriginsSchema>;
export type MemberSiteConnections = z.infer<typeof memberSiteConnectionsSchema>;
export type SiteProfile = z.infer<typeof siteProfileSchema>;
