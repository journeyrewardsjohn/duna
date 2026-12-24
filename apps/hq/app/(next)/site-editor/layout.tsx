import type { ReactNode } from "react";
import "@/components/website/website.css";
import "@/components/site-editor/site-editor.css";

/** The editor a club's own site shows: Website's pieces, without the shell. */
export default function SiteEditorLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
