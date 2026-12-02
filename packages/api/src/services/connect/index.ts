/**
 * Duna Connect, server side (`@duna/api/connect`): what apps/web's authorize
 * page and token / revoke endpoints call. Never import this from a client
 * component.
 */
import { isDatabaseConfigured } from "@duna/db";
import { isConnectConfigured } from "./tokens";

export * from "./origins";
export * from "./service";
export {
  AUTHORIZATION_CODE_SECONDS,
  isConnectConfigured,
  PKCE_CHALLENGE_PATTERN,
  SITE_ACCESS_TOKEN_SECONDS,
  SITE_SESSION_IDLE_DAYS,
  SITE_TOKEN_AUDIENCE,
  SITE_TOKEN_ISSUER,
  SITE_TOKEN_TYPE,
} from "./tokens";
export { SITE_PROCEDURE_POLICIES } from "./site-gate";

/** Connect works here: a database and a signing key (dedicated or derived). */
export function isConnectAvailable(): boolean {
  return isDatabaseConfigured() && isConnectConfigured();
}
