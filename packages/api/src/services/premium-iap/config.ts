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
 *   APPLE_IAP_ALLOW_SANDBOX Optional, default on. Off: a production server
 *                           refuses purchases from Apple's test environment.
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
 * Whether a production server accepts purchases made in Apple's test
 * environment. `APPLE_IAP_ALLOW_SANDBOX`, ON unless set to false / 0 / off /
 * no. App Review and every TestFlight tester buy in the sandbox against the
 * production server, so it must be on for review and for TestFlight; the
 * owner may turn it off afterwards.
 */
export function appleSandboxAllowed(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  const value = environment.APPLE_IAP_ALLOW_SANDBOX?.trim().toLowerCase();
  return !(value && ["false", "0", "off", "no"].includes(value));
}

function productionDeployment(environment: NodeJS.ProcessEnv): boolean {
  const deployment = environment.VERCEL_ENV?.trim();
  if (deployment === "production") return true;
  if (deployment === "preview" || deployment === "development") return false;
  return environment.NODE_ENV === "production";
}

/**
 * The Apple environments whose subscriptions give Premium on this server.
 *
 * - A production deployment: production always, and the sandbox while
 *   `APPLE_IAP_ALLOW_SANDBOX` is on. A sandbox subscription gives Premium
 *   only while Apple says it is active (it renews on Apple's fast clock and
 *   ends by itself within about an hour), is stored as `sandbox`, is shown
 *   as a "Test purchase" and is never revenue.
 * - Anything else (a Preview deployment, a developer's machine, a test):
 *   the sandbox only. A real purchase gives nothing on a test server.
 */
export function appleGrantingEnvironments(
  environment: NodeJS.ProcessEnv = process.env,
): readonly AppleEnvironment[] {
  if (!productionDeployment(environment)) return ["sandbox"];
  return appleSandboxAllowed(environment)
    ? ["production", "sandbox"]
    : ["production"];
}
