import { DEMO_SKIP_REASON, isSuppressedRecipient } from "./demo-workspaces";

const RESEND_API_BASE = "https://api.resend.com";

function apiKey(): string | undefined {
  return process.env.RESEND_API_KEY?.trim() || undefined;
}

function fromAddress(): string | undefined {
  return process.env.RESEND_FROM_EMAIL?.trim() || undefined;
}

/** Duna's sending address under another name: `"Club on Duna" <hello@…>`. */
export function fromAddressNamed(from: string, name?: string): string {
  // eslint-disable-next-line no-control-regex
  const safe = name?.replace(/[\u0000-\u001F\u007F"\\<>]+/g, " ").trim();
  if (!safe) return from;
  const address = /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from;
  return `"${safe.slice(0, 80)}" <${address.trim()}>`;
}

export function isResendConfigured(): boolean {
  return Boolean(apiKey() && fromAddress());
}

export interface TransactionalEmailResult {
  readonly configured: boolean;
  readonly sent: boolean;
  readonly messageId?: string;
  readonly reason?: string;
  /** Set when nothing was sent on purpose: a demo club or demo person. */
  readonly skipped?: typeof DEMO_SKIP_REASON;
}

export async function sendTransactionalEmail(input: {
  readonly to: string;
  /** Who it reads as from; the address stays Duna's. */
  readonly fromName?: string;
  readonly subject: string;
  readonly text: string;
  /** Shown instead of the text by mail apps that can. Says the same. */
  readonly html?: string;
  readonly idempotencyKey: string;
  readonly replyTo?: string;
  /** The club the email is sent for; a demo club never sends. */
  readonly organizationId?: string | null;
  /** The recipient, when known; a demo person is never emailed. */
  readonly personId?: string | null;
  readonly attachments?: readonly {
    readonly filename: string;
    /** Base64 content, as required by Resend's email attachment API. */
    readonly content: string;
  }[];
}): Promise<TransactionalEmailResult> {
  if (
    await isSuppressedRecipient({
      organizationId: input.organizationId,
      personId: input.personId,
      email: input.to,
    })
  ) {
    return {
      configured: isResendConfigured(),
      sent: false,
      skipped: DEMO_SKIP_REASON,
      reason: "Demo clubs never send email.",
    };
  }
  const key = apiKey();
  const from = fromAddress();
  if (!key || !from) {
    return {
      configured: false,
      sent: false,
      reason: "RESEND_API_KEY and RESEND_FROM_EMAIL must both be configured.",
    };
  }
  const response = await fetch(`${RESEND_API_BASE}/emails`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      "Idempotency-Key": input.idempotencyKey,
    },
    body: JSON.stringify({
      from: fromAddressNamed(from, input.fromName),
      to: [input.to],
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const payload = (await response.json().catch(() => undefined)) as
    { readonly id?: string; readonly message?: string } | undefined;
  if (!response.ok) {
    return {
      configured: true,
      sent: false,
      reason: payload?.message ?? `Resend returned HTTP ${response.status}.`,
    };
  }
  return {
    configured: true,
    sent: true,
    messageId: payload?.id,
  };
}
