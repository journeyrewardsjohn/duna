import { describe, expect, it } from "vitest";
import { safeReturnTo } from "./safe-return-to";

describe("safeReturnTo", () => {
  it("keeps a path on this site, with its query", () => {
    expect(safeReturnTo("/clubs/beach-test/member?to=plans")).toBe(
      "/clubs/beach-test/member?to=plans",
    );
    expect(
      safeReturnTo(
        "/connect/authorize?organization=beach-test&redirect_uri=https%3A%2F%2Fbeachelite.org%2Fcb",
      ),
    ).toBe(
      "/connect/authorize?organization=beach-test&redirect_uri=https%3A%2F%2Fbeachelite.org%2Fcb",
    );
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "/\\/evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "/%2F%2Fevil.example",
    "/%5Cevil.example",
    "/\tevil",
    " /app",
    "",
  ])("refuses %j", (value) => {
    expect(safeReturnTo(value)).toBe("/app");
  });

  it("refuses repeated values", () => {
    expect(safeReturnTo(["/a", "/b"])).toBe("/app");
  });
});
