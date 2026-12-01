/**
 * App Store Server Notifications (version 2), as an HTTP answer. The route
 * in apps/web only hands the request body over.
 *
 * There is no shared secret: the notification is trusted because Apple
 * signed it and the certificate chain ends at Apple's root (./jws.ts).
 *
 * - 200: handled, or already handled before, or nothing to do.
 * - 400: not a notification, or not for this app. Apple does not need to
 *   retry.
 * - 401: the signature or the certificate chain did not hold.
 * - 503: in-app purchase is not configured here yet, or the database could
 *   not be reached. Apple retries for up to three days.
 */
import { report } from "@duna/observability";
import {
  AppleNotificationError,
  handleAppleNotification,
  type AppleIapSeams,
} from "./index";

/** Apple's notifications are a few kilobytes; nothing near this is real. */
const MAXIMUM_BODY_BYTES = 256_000;

export async function appStoreNotificationResponse(
  body: string,
  now = new Date(),
  /** Tests only. */
  seams?: AppleIapSeams,
): Promise<{ readonly status: number; readonly body: Record<string, string> }> {
  if (body.length > MAXIMUM_BODY_BYTES) {
    return { status: 400, body: { error: "Not a notification." } };
  }
  let signedPayload: unknown;
  try {
    signedPayload = (JSON.parse(body) as { signedPayload?: unknown })
      ?.signedPayload;
  } catch {
    return { status: 400, body: { error: "Not a notification." } };
  }
  try {
    const result = await handleAppleNotification({
      signedPayload,
      now,
      seams,
    });
    return { status: 200, body: { received: result } };
  } catch (error) {
    if (error instanceof AppleNotificationError) {
      if (error.reason === "signature") {
        return { status: 401, body: { error: "Signature not accepted." } };
      }
      if (error.reason === "not_configured") {
        return {
          status: 503,
          body: { error: "In-app purchase is not configured." },
        };
      }
      return {
        status: 400,
        body: { error: "Not a notification for this app." },
      };
    }
    const reference = report(error, {
      event: "premium.iap.notification_failed",
    });
    return { status: 503, body: { error: "Try again.", reference } };
  }
}
