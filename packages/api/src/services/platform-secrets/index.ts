/**
 * Platform secrets (VAULT): credentials of platform-wide integrations,
 * pasted by a Super Admin in Duna Admin and sealed at rest. Server only.
 *
 *   const settings = await resolveVideoServiceSettings(); // saved, then server settings
 *
 * See ./store.ts for the rules (primary database, 30-second memory cache,
 * fails closed, audited) and ./crypto.ts for the key settings and rotation.
 */
export * from "./crypto";
export * from "./registry";
export * from "./store";
export * from "./video-service";
