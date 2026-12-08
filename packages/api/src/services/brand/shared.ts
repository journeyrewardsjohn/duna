/**
 * Shared by the brand services: who may change a club's brand, the audit
 * row every change writes, and row → contract mapping.
 */
import { auditLog, organizationBrandAssets } from "@duna/db";
import type { PersonRole } from "@duna/core";
import { TRPCError } from "@trpc/server";
import { stableHash } from "../../canonical";
import type { BrandAsset } from "../../contracts/brand";

export interface BrandWriter {
  readonly personId: string;
  readonly roles: readonly PersonRole[];
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

/** Only a club's owner or an admin changes its brand. */
export function canEditBrand(roles: readonly PersonRole[]): boolean {
  return roles.some(
    (role) => role === "owner" || role === "admin" || role === "super-admin",
  );
}

export function assertBrandEditor(writer: Pick<BrandWriter, "roles">): void {
  if (!canEditBrand(writer.roles)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Only an owner or admin of the club can change its brand. Nothing was changed.",
    });
  }
}

export function bad(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}

type AuditInsert = typeof auditLog.$inferInsert;

/** One audit row. `after` holds ids, sizes and choices, never file bytes. */
export function brandAudit(
  writer: BrandWriter,
  action: string,
  entityType: string,
  entityId: string,
  reason: string,
  after: unknown,
  before: unknown = null,
): AuditInsert {
  return {
    organizationId: writer.organizationId,
    actorPersonId: writer.personId,
    actorType: "person",
    action: `brand.${action}`,
    entityType,
    entityId,
    beforeHash: before === null ? null : stableHash(before),
    afterHash: stableHash(after),
    reason,
    traceId: writer.requestId,
    ipAddress: writer.ipAddress,
    createdAt: writer.now,
  };
}

export function assetOf(
  row: Pick<
    typeof organizationBrandAssets.$inferSelect,
    | "id"
    | "kind"
    | "url"
    | "contentType"
    | "bytes"
    | "width"
    | "height"
    | "frameUrl"
    | "createdAt"
  >,
): BrandAsset {
  return {
    id: row.id,
    kind: row.kind as BrandAsset["kind"],
    url: row.url,
    contentType: row.contentType,
    bytes: row.bytes,
    width: row.width,
    height: row.height,
    frameUrl: row.frameUrl,
    createdAt: row.createdAt.toISOString(),
  };
}
