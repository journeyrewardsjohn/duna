import "server-only";

import type { ApiContext } from "@duna/api";
import type { BrandWriter } from "@duna/api/brand";
import { TRPCError } from "@trpc/server";

/**
 * Who is making a brand change, from the signed-in request. The club is the
 * one the session is working in, never one named by the browser. Whether
 * they may (owner or admin) is checked by each service.
 */
export function brandWriterFromContext(context: ApiContext): BrandWriter {
  const actor = context.actor;
  if (!actor) throw new TRPCError({ code: "UNAUTHORIZED" });
  if (!actor.organizationId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "An organization context is required",
    });
  }
  return {
    personId: actor.personId,
    roles: actor.roles,
    organizationId: actor.organizationId,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    now: new Date(),
  };
}
