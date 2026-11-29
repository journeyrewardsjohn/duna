import type { ReactNode } from "react";
import "@/components/website/website.css";

/** Website's screen has one token-based sheet (design system only). */
export default function WebsiteLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
