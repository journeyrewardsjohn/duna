/**
 * HQ Marketing's capability switches (H-MARKETING): a control is offered only
 * when EVERY procedure it needs exists in the API router, so nothing leads to
 * a dead end, and each turns on by itself when the backend adds what is
 * missing. Pure: the server passes the router's procedure paths in
 * (`marketing-data.ts`). The guard test (`marketing-capabilities.test.ts`)
 * fails when a switch is on while its action still answers "needs API".
 */
export const MARKETING_CAPABILITY_PROCEDURES = {
  /** Compose, review and confirm a campaign; each person's delivery after. */
  campaigns: [
    "operator.marketing.campaigns",
    "operator.marketing.campaign",
    "operator.marketing.reviewCampaign",
    "operator.marketing.confirmCampaign",
    "operator.marketing.cancelCampaign",
  ],
  /** Which channels can carry a message (the rest show "not set up"). */
  channels: ["operator.marketing.channels"],
  /** Named audiences with a rule in words, the count and who is in them. */
  audiences: [
    "operator.marketing.audiences",
    "operator.marketing.audience",
    "operator.marketing.audiencePeople",
    "operator.marketing.previewAudience",
    "operator.marketing.saveAudience",
    "operator.marketing.archiveAudience",
  ],
  /** Promo codes: list, create, a new version, turn off, duplicate. */
  promoCodes: [
    "operator.promoCodeWorkspace",
    "operator.createPromoCode",
    "operator.revisePromoCode",
    "operator.deactivatePromoCode",
    "operator.duplicatePromoCode",
  ],
  /**
   * Automatic journeys (a trigger sends without a person confirming each
   * send): not built, and every club message is confirmed by a person, so
   * saved journey drafts are listed read-only until it lands.
   */
  automations: ["operator.marketing.activateAutomation"],
} as const satisfies Record<string, readonly string[]>;

export type MarketingCapability = keyof typeof MARKETING_CAPABILITY_PROCEDURES;
export type MarketingCapabilities = Readonly<
  Record<MarketingCapability, boolean>
>;

/** Which capabilities are on, given every procedure path the API serves. */
export function capabilitiesFrom(
  procedurePaths: Iterable<string>,
): MarketingCapabilities {
  const paths = new Set(procedurePaths);
  return Object.fromEntries(
    Object.entries(MARKETING_CAPABILITY_PROCEDURES).map(([key, needed]) => [
      key,
      needed.every((path) => paths.has(path)),
    ]),
  ) as unknown as MarketingCapabilities;
}
