/**
 * Apple's App Store Server API: what a subscription is worth right now, read
 * from Apple and never from the app. One call: "Get All Subscription
 * Statuses" for a transaction id. What comes back is signed by Apple and is
 * verified again here before anything is believed.
 */
import type { X509Certificate } from "node:crypto";
import { withProviderCall } from "@duna/observability";
import { importPKCS8, SignJWT } from "jose";
import type { AppleIapConfiguration } from "./config";
import { verifyAppleJws } from "./jws";
import {
  parseAppleRenewal,
  parseAppleTransaction,
  type AppleEnvironment,
  type AppleRenewal,
  type AppleTransaction,
} from "./state";

const HOSTS: Readonly<Record<AppleEnvironment, string>> = {
  production: "https://api.storekit.itunes.apple.com",
  sandbox: "https://api.storekit-sandbox.itunes.apple.com",
};

const TOKEN_LIFETIME_SECONDS = 5 * 60;
const REQUEST_TIMEOUT_MS = 8_000;

export class AppStoreApiError extends Error {
  constructor(readonly status: number) {
    super(`The App Store Server API answered ${status}.`);
    this.name = "AppStoreApiError";
  }
}

export interface AppStoreSubscriptionRead {
  readonly transaction: AppleTransaction;
  readonly renewal?: AppleRenewal;
  /** 1 active, 2 expired, 3 billing retry, 4 grace period, 5 revoked. */
  readonly appleStatus: number;
}

/** Reads one subscription from Apple; `undefined` when Apple has no such transaction. */
export type AppStoreReader = (input: {
  readonly transactionId: string;
  readonly originalTransactionId: string;
  readonly environment: AppleEnvironment;
  readonly now: Date;
}) => Promise<AppStoreSubscriptionRead | undefined>;

async function bearerToken(
  configuration: AppleIapConfiguration,
  now: Date,
): Promise<string> {
  const key = await importPKCS8(configuration.privateKey, "ES256");
  const issuedAt = Math.floor(now.getTime() / 1_000);
  return new SignJWT({ bid: configuration.bundleId })
    .setProtectedHeader({ alg: "ES256", kid: configuration.keyId, typ: "JWT" })
    .setIssuer(configuration.issuerId)
    .setAudience("appstoreconnect-v1")
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + TOKEN_LIFETIME_SECONDS)
    .sign(key);
}

export function appStoreReader(
  configuration: AppleIapConfiguration,
  options: {
    readonly fetch?: typeof fetch;
    readonly roots?: readonly X509Certificate[];
  } = {},
): AppStoreReader {
  const request = options.fetch ?? fetch;
  return async (input) => {
    const body = await withProviderCall(
      "appStore",
      "subscriptions.status",
      async () => {
        const response = await request(
          `${HOSTS[input.environment]}/inApps/v1/subscriptions/${encodeURIComponent(input.transactionId)}`,
          {
            headers: {
              authorization: `Bearer ${await bearerToken(configuration, input.now)}`,
              accept: "application/json",
            },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          },
        );
        if (response.status === 404) return undefined;
        if (!response.ok) throw new AppStoreApiError(response.status);
        return (await response.json()) as {
          readonly bundleId?: unknown;
          readonly data?: unknown;
        };
      },
    );
    if (!body) return undefined;
    if (body.bundleId !== configuration.bundleId || !Array.isArray(body.data)) {
      return undefined;
    }
    for (const group of body.data as readonly {
      readonly lastTransactions?: unknown;
    }[]) {
      if (!Array.isArray(group?.lastTransactions)) continue;
      for (const entry of group.lastTransactions as readonly {
        readonly originalTransactionId?: unknown;
        readonly status?: unknown;
        readonly signedTransactionInfo?: unknown;
        readonly signedRenewalInfo?: unknown;
      }[]) {
        if (entry?.originalTransactionId !== input.originalTransactionId) {
          continue;
        }
        if (
          typeof entry.status !== "number" ||
          typeof entry.signedTransactionInfo !== "string"
        ) {
          return undefined;
        }
        const verify = { now: input.now, roots: options.roots };
        const transaction = parseAppleTransaction(
          verifyAppleJws(entry.signedTransactionInfo, verify),
        );
        const renewal =
          typeof entry.signedRenewalInfo === "string"
            ? parseAppleRenewal(verifyAppleJws(entry.signedRenewalInfo, verify))
            : undefined;
        if (
          transaction.originalTransactionId !== input.originalTransactionId ||
          transaction.bundleId !== configuration.bundleId ||
          transaction.environment !== input.environment
        ) {
          return undefined;
        }
        return { transaction, renewal, appleStatus: entry.status };
      }
    }
    return undefined;
  };
}
