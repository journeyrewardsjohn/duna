import type { ReactNode } from "react";
import "@/components/settings/settings.css";

/** Your account shares Settings' token-based sheet (design system only). */
export default function AccountLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
