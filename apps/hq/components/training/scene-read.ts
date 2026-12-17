/**
 * Small reads of a stored `duna.drill/2` document for HQ pages. The document
 * is data: it is validated by `@duna/core/training-scene`, never executed.
 */

export type SceneDoc = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** How many steps one rep has. */
export function stepCountOf(doc: SceneDoc): number {
  return isRecord(doc.rep) && Array.isArray(doc.rep.steps)
    ? doc.rep.steps.filter(isRecord).length
    : 0;
}

export function tagsOf(doc: SceneDoc): string[] {
  const meta = isRecord(doc.meta) ? doc.meta : {};
  return Array.isArray(meta.tags)
    ? meta.tags.filter((tag): tag is string => typeof tag === "string")
    : [];
}
