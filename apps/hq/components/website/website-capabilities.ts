/**
 * Website's capability switches (H-WEBSITE): a control is offered only when
 * EVERY procedure it needs is served. Website's procedures are the website
 * service's (`@duna/api/website-service`, `website-provisioning`,
 * `website-billing`), called from this section's server actions; the
 * Changes model's router seam (`operator.websiteWorkspace`, B8a) still
 * answers "not implemented" outside demo, so nothing here depends on it.
 * Pure: the server passes the served procedure names in
 * (`website-data.ts`). The guard test (`website-capabilities.test.ts`) fails
 * if a switch is on while its action answers "isn't switched on yet".
 *
 * A switch says the procedure exists. Whether its outside service is set up
 * (Duna's AI for asking, Duna Hosting for publishing, billing for the plan)
 * is a separate, honest "not set up" state on screen.
 */
export const WEBSITE_CAPABILITY_PROCEDURES = {
  /** The club's sites, a site's versions and its plan. */
  view: [
    "website-service.listClubWebsites",
    "website-service.getClubWebsite",
    "website-service.websitePublicContext",
  ],
  /** Start a site. */
  create: ["website-service.createClubWebsite"],
  /** Edit a section's words directly (saved unpublished). */
  edit: ["website-service.saveWebsiteEdit"],
  /** Ask Duna in words; it proposes an unpublished version. */
  ask: [
    "website-service.requestWebsiteRevision",
    "website-service.processWebsiteRevision",
  ],
  /** Throw unpublished changes away. */
  discard: ["website-service.discardWebsiteChanges"],
  /** A person publishes (or makes an earlier version live again). */
  publish: [
    "website-service.websitePublishPages",
    "website-provisioning.publishWebsiteRevision",
    "website-provisioning.readPublishStatus",
  ],
  /** Connect a domain the club owns. */
  domain: ["website-provisioning.connectWebsiteDomain"],
  /** Buy, manage or cancel the website plan. */
  plan: [
    "website-billing.startWebsiteCheckout",
    "website-billing.openWebsiteBillingPortal",
    "website-billing.cancelWebsiteSubscription",
  ],
  /** The site's direction and reference websites. */
  references: ["website-service.updateWebsiteBrief"],
} as const satisfies Record<string, readonly string[]>;

export type WebsiteCapability = keyof typeof WEBSITE_CAPABILITY_PROCEDURES;
export type WebsiteCapabilities = Readonly<Record<WebsiteCapability, boolean>>;

export function capabilitiesFrom(
  procedurePaths: Iterable<string>,
): WebsiteCapabilities {
  const paths = new Set(procedurePaths);
  return Object.fromEntries(
    Object.entries(WEBSITE_CAPABILITY_PROCEDURES).map(([key, needed]) => [
      key,
      needed.every((path) => paths.has(path)),
    ]),
  ) as unknown as WebsiteCapabilities;
}

/** The served procedure names of the website modules ("module.function"). */
export function procedureNames(
  modules: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): string[] {
  return Object.entries(modules).flatMap(([module, exports]) =>
    Object.entries(exports)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => `${module}.${name}`),
  );
}
