import type { WebsiteJobDoing } from "@duna/db";
import { describe, expect, it } from "vitest";
import type { SiteManifest } from "./harness/manifest";
import { watchProgress, wordsIn } from "./progress";

const manifest = {
  pages: [{ path: "/clinic", title: "Clinic", file: "app/clinic/page.tsx" }],
} as unknown as SiteManifest;

describe("what Duna shows while it works", () => {
  it("finds the words a visitor reads, not the code", () => {
    expect(
      wordsIn(
        '<h2 className="big title">Learn from the\n  pros</h2><p>{price}</p>',
      ),
    ).toEqual(["Learn from the pros", "big title"]);
    expect(wordsIn("const x = 1;")).toEqual([]);
    expect(wordsIn("Doors open at nine")).toEqual(["Doors open at nine"]);
  });

  it("names the page, and keeps every place it changed", async () => {
    const told: WebsiteJobDoing[] = [];
    const progress = watchProgress(manifest, async (doing) => {
      told.push(doing);
    });
    await progress.reading("app/clinic/page.tsx");
    await progress.reading("app/clinic/page.tsx");
    await progress.changing(
      "app/clinic/page.tsx",
      "<h2>Learn from the pros</h2>",
      "<h2>Train with the pros</h2>",
    );
    await progress.changing("components/Foot.tsx", "<p>See you there</p>", "");
    expect(told.map((doing) => doing.say)).toEqual([
      "Reading the Clinic page",
      "Changing the Clinic page",
      "Changing your site",
    ]);
    expect(told.at(-1)).toEqual({
      say: "Changing your site",
      was: ["See you there", "Learn from the pros"],
      now: ["Train with the pros"],
    });
  });
});
