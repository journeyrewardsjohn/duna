/**
 * Where a person goes back to after signing in: a path on THIS site only.
 * Refuses protocol-relative (`//evil.example`), backslash (`/\evil.example`,
 * which browsers treat as `//`), encoded or raw control characters and
 * anything that resolves to another origin.
 */
const BASE = "https://duna.invalid";

export function safeReturnTo(
  value: string | readonly string[] | null | undefined,
  fallback = "/app",
): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    return fallback;
  }
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f || character === "\\") return fallback;
  }
  if (/%(2f|5c|0[0-9a-f]|1[0-9a-f])/i.test(value.split("?")[0] ?? "")) {
    return fallback;
  }
  try {
    const resolved = new URL(value, BASE);
    if (resolved.origin !== BASE) return fallback;
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}
