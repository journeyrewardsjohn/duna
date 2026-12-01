/**
 * Events' capability switches: one per feature that is offered only when
 * its procedure exists in the API router, so nothing in production leads to
 * a dead end. All three are Duna Live procedures (`operator.live.*`,
 * docs/product/duna-live.md) and are served today; a switch goes off by
 * itself if a deployment's router does not have the procedure. Demo mode
 * keeps them on: its changes live in the person's own browser. Pure: the
 * server reads the router's procedure paths and passes them in
 * (`events-data.ts`).
 *
 * The guard test (`events-capabilities.test.ts`) fails if a switch names a
 * procedure the router does not serve.
 */
export const EVENT_CAPABILITY_PROCEDURES = {
  /**
   * Duna drafts one message to every entrant as a Concierge Send review; a
   * person sends it there (consent, quiet hours and the guardian rule
   * apply). The person's own Messages or email app stays as another way.
   */
  messageEntrants: "operator.live.messageEntrants",
  /** Enter or correct a match result from HQ, after a preview of what advances. */
  recordResult: "operator.live.recordMatchResult",
  /**
   * Change a division's entry fee after people entered. No money moves:
   * the answer lists who paid more or less than the new fee.
   */
  changeFee: "operator.live.changeDivisionFee",
} as const;

export type EventCapability = keyof typeof EVENT_CAPABILITY_PROCEDURES;
export type EventCapabilities = Readonly<Record<EventCapability, boolean>>;

/** Which capabilities are on, given every procedure path the API serves. */
export function capabilitiesFrom(
  procedurePaths: Iterable<string>,
): EventCapabilities {
  const paths = [...procedurePaths];
  const has = (path: string) =>
    paths.some((entry) => entry === path || entry.startsWith(`${path}.`));
  return Object.fromEntries(
    Object.entries(EVENT_CAPABILITY_PROCEDURES).map(([key, path]) => [
      key,
      has(path),
    ]),
  ) as unknown as EventCapabilities;
}

/**
 * Demo mode: every feature works against the person's own browser, except
 * sending, which the demo club never does.
 */
export const demoCapabilities: EventCapabilities = {
  ...(Object.fromEntries(
    Object.keys(EVENT_CAPABILITY_PROCEDURES).map((key) => [key, true]),
  ) as unknown as EventCapabilities),
  messageEntrants: false,
};
