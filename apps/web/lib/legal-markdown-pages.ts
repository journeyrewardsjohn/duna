import { LEGAL_CENTER_PATH } from "@duna/core/legal-documents";
import {
  legalHub,
  legalMarkdownBody,
  legalPage,
} from "@/components/legal/legal-library";
import { absolutePublicUrl } from "@/lib/pro-seo";
import { documentHeader } from "@/lib/public-markdown";

/** `[label](/path)` as an absolute link; everything else is left alone. */
function absoluteLinks(markdown: string): string {
  return markdown.replace(
    /\]\((\/[^)\s]*)\)/g,
    (_, path: string) => `](${absolutePublicUrl(path)})`,
  );
}

/** `/legal.md`: every document, grouped as the page groups them. */
export function renderLegalCenterMarkdown(): string {
  return `${documentHeader({
    title: "Duna Legal Center",
    description: "Every Duna agreement and policy in one place.",
    canonicalPath: LEGAL_CENTER_PATH,
    entityType: "web_page",
  })}
${legalHub()
  .map(
    (group) =>
      `## ${group.title}\n\n${group.rows
        .map(
          (row) =>
            `- [${row.title}](${absolutePublicUrl(row.href)}): ${row.description}`,
        )
        .join("\n")}`,
  )
  .join("\n\n")}
`;
}

/** `/<slug>.md`: the whole document, word for word. */
export function renderLegalDocumentMarkdown(slug: string): string {
  const page = legalPage(slug)!;
  const body = legalMarkdownBody(slug)!.replace(/^# .*\n+/, "");
  return `${documentHeader({
    title: page.title,
    description: page.description,
    canonicalPath: page.path,
    entityType: "legal_document",
    identifier: page.version,
    lastModified: page.lastUpdated,
  })}
Effective: ${page.effectiveDate}

${absoluteLinks(body)}`;
}
