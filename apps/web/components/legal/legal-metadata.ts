import type { Metadata } from "next";
import type { LegalPage } from "./legal-library";

/** Every document is indexable at its own address. */
export function legalMetadata(page: LegalPage): Metadata {
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: page.path },
    openGraph: {
      title: page.title,
      description: page.description,
      url: page.path,
      type: "article",
      publishedTime: page.effectiveDate,
      modifiedTime: page.lastUpdated,
    },
  };
}
