import { describe, expect, it } from "vitest";
import { z } from "zod";
import { offeringValidationMessage } from "./save-problem";

// The `media` and `options` rules of operator.replaceCatalogItem
// (packages/api/src/router.ts). The API answers a failure with the issue
// list as JSON in the error's message.
const saveInput = z.object({
  options: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(48),
        values: z.array(z.string().trim().min(1).max(96)).min(1).max(100),
      }),
    )
    .max(12),
  media: z
    .array(
      z.object({
        kind: z.enum(["image", "video"]),
        url: z.url().max(2_000),
        alt: z.string().trim().max(240).optional(),
        variantIndex: z.number().int().min(0).max(499).optional(),
      }),
    )
    .max(24),
});

function apiAnswer(input: unknown): string {
  const parsed = saveInput.safeParse(input);
  if (parsed.success) throw new Error("Expected the input to be refused.");
  return parsed.error.message;
}

const photo = { kind: "image", url: "https://media.example.com/cover.webp" };

describe("an offering save the API refuses", () => {
  it("names the photo whose variant index is not valid (the old -1 bug)", () => {
    const message = offeringValidationMessage(
      apiAnswer({
        options: [],
        media: [photo, { ...photo, variantIndex: -1 }],
      }),
    );
    expect(message).toBe(
      'Photo 2 is set to show for an option this offering doesn\'t have. Choose "Every option" or another option.',
    );
  });

  it("names the photo whose link is not a web address", () => {
    expect(
      offeringValidationMessage(
        apiAnswer({ options: [], media: [{ kind: "image", url: "https://" }] }),
      ),
    ).toBe("Photo 1 needs a full web address that starts with https://.");
  });

  it("says the limit when there are too many photos", () => {
    expect(
      offeringValidationMessage(
        apiAnswer({
          options: [],
          media: Array.from({ length: 25 }, () => photo),
        }),
      ),
    ).toBe("An offering can have up to 24 photos and videos.");
  });

  it("names the option that needs attention", () => {
    expect(
      offeringValidationMessage(
        apiAnswer({
          options: [
            { name: "Size", values: ["S"] },
            { name: "x".repeat(49), values: ["A"] },
          ],
          media: [],
        }),
      ),
    ).toBe("Option 2 needs a name of up to 48 characters.");
  });

  it("never shows the raw issue list for any other field", () => {
    expect(
      offeringValidationMessage(
        JSON.stringify([{ path: ["title"], message: "Too small" }]),
      ),
    ).toBe(
      "Some details are missing or not valid. Check the form and try again.",
    );
  });

  it("leaves the catalog's own plain sentences alone", () => {
    expect(
      offeringValidationMessage("Add at least one image before publishing."),
    ).toBeUndefined();
    expect(offeringValidationMessage("[]")).toBeUndefined();
    expect(offeringValidationMessage('["not an issue"]')).toBeUndefined();
  });
});
