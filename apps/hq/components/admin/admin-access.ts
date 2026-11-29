import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { log } from "@duna/observability";
import { cache } from "react";

/**
 * Duna Admin's access (H-LAST). The API decides: every admin procedure
 * refuses anyone without the platform role. The pages ask first, from the
 * same roles, so a person without access sees "You need access" instead of
 * a failed page, and never a figure the API would have refused.
 *
 * - `platform`: the `admin` or `super-admin` role (adminProcedure).
 * - `super`: the `super-admin` role (superAdminProcedure, Ask Duna
 *   operations, message safety, Duna Support).
 */
export type AdminLevel = "platform" | "super";

export interface AdminAccess {
  readonly signedIn: boolean;
  readonly platform: boolean;
  readonly super: boolean;
  readonly displayName?: string;
}

export const getAdminAccess = cache(async (): Promise<AdminAccess> => {
  const { actor } = await getServerContext();
  const roles = actor?.roles ?? [];
  return {
    signedIn: Boolean(actor),
    platform: roles.includes("admin") || roles.includes("super-admin"),
    super: roles.includes("super-admin"),
    displayName: actor?.displayName,
  };
});

export function hasAdminLevel(access: AdminAccess, level: AdminLevel) {
  return level === "super" ? access.super : access.platform;
}

/** A read an admin page shows: the data, refused, or failed with its reference. */
export type AdminLoaded<T> =
  | { readonly state: "ok"; readonly data: T }
  | { readonly state: "denied" }
  | { readonly state: "error"; readonly reference?: string };

/** Runs an admin read; a refusal is "denied", anything else a failure with its reference. */
export async function adminRead<T>(
  block: string,
  read: (caller: Awaited<ReturnType<typeof getServerCaller>>) => Promise<T>,
): Promise<AdminLoaded<T>> {
  try {
    return { state: "ok", data: await read(await getServerCaller()) };
  } catch (error) {
    if (isPermissionDenied(error)) return { state: "denied" };
    const { requestId } = await getServerContext();
    log.warn("hq.admin.read_failed", {
      block,
      code:
        typeof (error as { code?: unknown })?.code === "string"
          ? (error as { code: string }).code
          : "unknown",
    });
    return { state: "error", reference: requestId };
  }
}
