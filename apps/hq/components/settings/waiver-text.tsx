import { type MarkdownInline, parseMarkdown } from "@duna/core";
import type { ReactNode } from "react";

function Inline({
  nodes,
  keyPrefix,
}: {
  readonly nodes: readonly MarkdownInline[];
  readonly keyPrefix: string;
}): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === "text") return node.value;
    if (node.type === "code") return <code key={key}>{node.value}</code>;
    if (node.type === "strong") {
      return (
        <strong key={key}>
          <Inline keyPrefix={key} nodes={node.children} />
        </strong>
      );
    }
    if (node.type === "emphasis") {
      return (
        <em key={key}>
          <Inline keyPrefix={key} nodes={node.children} />
        </em>
      );
    }
    return (
      <a href={node.href} key={key} rel="noreferrer" target="_blank">
        <Inline keyPrefix={key} nodes={node.children} />
      </a>
    );
  });
}

/** A waiver's text as the signer reads it (the club's Markdown, never raw HTML). */
export function WaiverText({ markdown }: { readonly markdown: string }) {
  return (
    <div className="st-prose">
      {parseMarkdown(markdown).map((block, index) => {
        const key = `block-${index}`;
        if (block.type === "heading") {
          const content = <Inline keyPrefix={key} nodes={block.children} />;
          return block.level === 1 ? (
            <h3 key={key}>{content}</h3>
          ) : (
            <h4 key={key}>{content}</h4>
          );
        }
        if (block.type === "list") {
          const items = block.items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>
              <Inline keyPrefix={`${key}-${itemIndex}`} nodes={item} />
            </li>
          ));
          return block.ordered ? (
            <ol key={key}>{items}</ol>
          ) : (
            <ul key={key}>{items}</ul>
          );
        }
        if (block.type === "quote") {
          return (
            <blockquote key={key}>
              <Inline keyPrefix={key} nodes={block.children} />
            </blockquote>
          );
        }
        if (block.type === "rule") return <hr key={key} />;
        return (
          <p key={key}>
            <Inline keyPrefix={key} nodes={block.children} />
          </p>
        );
      })}
    </div>
  );
}
