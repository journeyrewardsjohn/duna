import type { ReactNode } from "react";
import "@/components/marketing/marketing.css";

/** Marketing's screens share one token-based sheet (design system only). */
export default function MarketingLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
