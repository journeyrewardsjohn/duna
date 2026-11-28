/**
 * Settings' capability switches (H-SETTINGS): a control is offered only when
 * EVERY procedure it needs exists in the API router, so nothing leads to a
 * dead end. Pure: the server passes the router's procedure paths in
 * (`settings-data.ts`). The guard test (`settings-capabilities.test.ts`)
 * fails when a switch is on while its action still answers "needs API".
 *
 * Whether the club's payment provider has keys in this environment is a
 * separate, honest "not set up" state (`billingSetup`), never a switch.
 */
export const SETTINGS_CAPABILITY_PROCEDURES = {
  /** Choose a paid plan and pay for it on the provider's own page. */
  planCheckout: ["operator.startPlanCheckout"],
  /** Open the provider's billing page to change or cancel the plan. */
  billingPortal: ["operator.openPlanBillingPortal"],
  /** Change the club's time zone. */
  timeZone: ["operator.workspace", "operator.updateOrganizationProfile"],
  /** Change the legal name and address used on receipts and for tax. */
  legalAddress: ["operator.workspace", "operator.updateCommerceSettings"],
  /** Read the waiver library and add waivers or new versions. */
  waivers: ["operator.waiverWorkspace", "operator.createWaiver"],
  /** Ask for the personal account to be deleted, and take the request back. */
  accountDeletion: [
    "player.accountDeletionReadiness",
    "player.requestAccountDeletion",
    "player.cancelAccountDeletion",
  ],
  /** Download a copy of the person's own data. */
  dataExport: ["player.dataExport"],
} as const satisfies Record<string, readonly string[]>;

export type SettingsCapability = keyof typeof SETTINGS_CAPABILITY_PROCEDURES;
export type SettingsCapabilities = Readonly<
  Record<SettingsCapability, boolean>
>;

export function capabilitiesFrom(
  procedurePaths: Iterable<string>,
): SettingsCapabilities {
  const paths = new Set(procedurePaths);
  return Object.fromEntries(
    Object.entries(SETTINGS_CAPABILITY_PROCEDURES).map(([key, needed]) => [
      key,
      needed.every((path) => paths.has(path)),
    ]),
  ) as unknown as SettingsCapabilities;
}
