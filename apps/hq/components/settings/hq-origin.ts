import { headers } from "next/headers";

/**
 * The HQ address a hosted billing page returns to. It must be the same
 * trusted HQ domain that opened it: a deployment URL would lose the person's
 * active organisation cookie on hq.duna.coach. Server only.
 */
export async function hqOrigin(): Promise<string> {
  const incoming = await headers();
  const protocol = incoming.get("x-forwarded-proto") ?? "https";
  const host =
    incoming.get("x-forwarded-host") ??
    incoming.get("host") ??
    "localhost:3001";
  const normalized = (host.split(",")[0]?.trim().toLowerCase() ?? host)
    .replace(/:443$/, "")
    .replace(/:80$/, "");
  if (
    normalized === "hq.duna.coach" ||
    normalized === "localhost:3001" ||
    normalized === "127.0.0.1:3001"
  ) {
    return `${protocol}://${normalized}`;
  }
  const configured = process.env.NEXT_PUBLIC_HQ_URL?.trim();
  if (configured) return new URL(configured).origin;
  return `${protocol}://${normalized}`;
}
