/**
 * Configuration for Duna Premium as an Apple in-app purchase, read from the
 * environment the same way the other Apple services are (`APNS_*`,
 * `APPLE_WALLET_*`). The owner sets the values; nothing here prints, logs or
 * returns a key.
 *
 *   APPLE_IAP_ISSUER_ID     App Store Connect › Users and Access ›
 *                           Integrations › In-App Purchase: the issuer id.
 *   APPLE_IAP_KEY_ID        The id of the In-App Purchase key made there.
 *   APPLE_IAP_PRIVATE_KEY   That key's .p8 file, as text.
 *   APPLE_IAP_BUNDLE_ID     Optional; the Player app's bundle id.
 *   APPLE_IAP_APP_APPLE_ID  Optional; the app's numeric Apple ID. When set,
 *                           production notifications must carry it.
 *
 * Until the first three are set, in-app purchase is "not available": the
 * server says so and the app hides the purchase.
 */
import { PREMIUM_IAP_BUNDLE_ID } from "@duna/core";
import type { AppleEnvironment } from "./state";

export interface AppleIapConfiguration {
  readonly issuerId: string;
  readonly keyId: string;
  readonly privateKey: string;
  readonly bundleId: string;
  readonly appAppleId?: number;
}

export function appleIapConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
): AppleIapConfiguration | undefined {
  const issuerId = environment.APPLE_IAP_ISSUER_ID?.trim();
  const keyId = environment.APPLE_IAP_KEY_ID?.trim();
  const privateKey = environment.APPLE_IAP_PRIVATE_KEY?.trim().replaceAll(
    String.raw`\n`,
    "\n",
  );
  if (!issuerId || !keyId || !privateKey) return undefined;
  const appAppleId = Number(environment.APPLE_IAP_APP_APPLE_ID?.trim());
  return {
    issuerId,
    keyId,
    privateKey,
    bundleId: environment.APPLE_IAP_BUNDLE_ID?.trim() || PREMIUM_IAP_BUNDLE_ID,
    ...(Number.isSafeInteger(appAppleId) && appAppleId > 0
      ? { appAppleId }
      : {}),
  };
}

export function appleIapConfigured(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(appleIapConfiguration(environment));
}

/**
 * The Apple environment whose subscriptions give Premium on this server.
 *
 * Production unless the deployment is positively known not to be: a Vercel
 * preview or development deployment, or a process not running in production
 * mode (a developer's machine, a test). There is no setting that makes a
 * production server accept Apple's test environment.
 */
export function appleGrantingEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): AppleEnvironment {
  const deployment = environment.VERCEL_ENV?.trim();
  if (deployment === "production") return "production";
  if (deployment === "preview" || deployment === "development") {
    return "sandbox";
  }
  return environment.NODE_ENV === "production" ? "production" : "sandbox";
}
