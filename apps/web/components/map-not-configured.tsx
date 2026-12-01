/** True when a token response says the map provider is not set up. */
export function isMapNotConfigured(payload: unknown): boolean {
  return (
    typeof payload === "object" &&
    payload !== null &&
    (payload as { state?: unknown }).state === "provider-not-configured"
  );
}
