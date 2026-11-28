/**
 * Reports' capability switches (H-REPORTS): a feature is offered only when
 * EVERY procedure it needs exists in the API router, so nothing leads to a
 * dead end. Pure: the server passes the router's procedure paths in
 * (`reports-data.ts`). The guard test (`reports-capabilities.test.ts`) fails
 * if a switch is on while its action still answers "isn't switched on yet".
 *
 * The old Reports page had no "Needs API" lists and no exports; nothing is
 * held back here today.
 */
export const REPORTS_CAPABILITY_PROCEDURES = {
  /** The reports themselves and the rows behind each number. */
  overview: ["operator.reports.overview"],
  /** Download a report's rows as a spreadsheet (CSV). */
  export: ["operator.reports.overview"],
} as const satisfies Record<string, readonly string[]>;

export type ReportsCapability = keyof typeof REPORTS_CAPABILITY_PROCEDURES;
export type ReportsCapabilities = Readonly<Record<ReportsCapability, boolean>>;

export function capabilitiesFrom(
  procedurePaths: Iterable<string>,
): ReportsCapabilities {
  const paths = new Set(procedurePaths);
  return Object.fromEntries(
    Object.entries(REPORTS_CAPABILITY_PROCEDURES).map(([key, needed]) => [
      key,
      needed.every((path) => paths.has(path)),
    ]),
  ) as unknown as ReportsCapabilities;
}
