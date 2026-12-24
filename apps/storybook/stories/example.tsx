import type { GalleryExample } from "../../hq/app/(next)/tideline/gallery";

/** One gallery example, inside whatever its group needs around it. */
export function Example({
  examples,
  index,
}: {
  readonly examples: ReadonlyArray<GalleryExample>;
  readonly index: number;
}) {
  const example = examples[index];
  if (!example) throw new Error(`No gallery example at ${index}`);
  const Wrap = example.group.wrap;
  const content = (
    <div style={{ maxWidth: example.wide ? 1200 : 520 }}>{example.content}</div>
  );
  return Wrap ? <Wrap>{content}</Wrap> : content;
}
