import { describe, expect, it } from "vitest";
import { isUploadRefusal } from "./video-upload-refusal";

describe("isUploadRefusal", () => {
  it("treats a server refusal as a refusal", () => {
    for (const code of ["NOT_FOUND", "BAD_REQUEST", "FORBIDDEN"]) {
      expect(isUploadRefusal({ message: "no", data: { code } })).toBe(true);
    }
  });

  it("keeps network drops and server hiccups on automatic retry", () => {
    expect(
      isUploadRefusal(
        new Error("fetch failed: The network connection was lost."),
      ),
    ).toBe(false);
    for (const code of [
      "INTERNAL_SERVER_ERROR",
      "TOO_MANY_REQUESTS",
      "CONFLICT",
      "UNAUTHORIZED",
    ]) {
      expect(isUploadRefusal({ data: { code } })).toBe(false);
    }
    expect(isUploadRefusal(undefined)).toBe(false);
  });
});
