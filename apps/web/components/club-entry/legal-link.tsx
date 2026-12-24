import {
  legalDocument,
  type LegalDocumentSlug,
} from "@duna/core/legal-documents";

/** Opens beside the form, so nothing typed is lost. */
export function legalLink(slug: LegalDocumentSlug) {
  const { path, title } = legalDocument(slug);
  return (
    <a href={path} rel="noreferrer" target="_blank">
      {title}
    </a>
  );
}
