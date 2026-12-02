import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Fails when the app router's emitted declaration grows past its budget, so
 * growth is noticed long before the compiler's own limit (TS7056, "The
 * inferred type of this node exceeds the maximum length the compiler will
 * serialize") breaks a feature's build.
 *
 * Runs after `tsc -p tsconfig.build.json` (the api `build` script), which is
 * also the build every app's build waits for.
 *
 * Reference sizes (2 December 2026): 4.05 MB before the declaration was
 * restructured, about 0.96 MB after. The budget is about 30% above that.
 */
const BUDGET_BYTES = 1_250_000;

const declaration = join(process.cwd(), "dist", "router.d.ts");
if (!existsSync(declaration)) {
  console.error(
    "dist/router.d.ts is missing: run `pnpm --filter @duna/api build` first.",
  );
  process.exit(1);
}

const bytes = statSync(declaration).size;
const megabytes = (value: number) => (value / 1_000_000).toFixed(2);
if (bytes > BUDGET_BYTES) {
  console.error(
    [
      `The app router declaration is ${megabytes(bytes)} MB; the budget is ${megabytes(BUDGET_BYTES)} MB (packages/api/dist/router.d.ts).`,
      "The compiler stops at a fixed size per declaration (TS7056), so this is the warning before it.",
      "How to fix:",
      "  1. Give each large procedure output a name, the way src/router-outputs.ts does:",
      "     `export interface FooOutput extends z.infer<typeof fooSchema> {}` and",
      "     `export const fooOutput: z.ZodType<FooOutput, z.input<typeof fooSchema>> = fooSchema;`,",
      "     then `.output(fooOutput)`. For a procedure with no `.output()`, name the resolver's return the same way.",
      "  2. To find the large ones, list each procedure's share of dist/router.d.ts.",
      "  3. Raise the budget only with a reason: the budget exists so growth is a decision.",
    ].join("\n"),
  );
  process.exit(1);
}
console.log(
  `App router declaration: ${megabytes(bytes)} MB of a ${megabytes(BUDGET_BYTES)} MB budget.`,
);
