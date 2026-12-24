import { legalDocument } from "@duna/core/legal-documents";
import { expect, it } from "vitest";
import { LEGAL_VERSION } from "./legal-documents";

it("records the version of the documents Duna publishes", () => {
  for (const slug of ["terms", "hq-terms", "privacy"] as const)
    expect(legalDocument(slug).version).toBe(LEGAL_VERSION);
});
