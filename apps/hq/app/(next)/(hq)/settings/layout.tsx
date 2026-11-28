import type { ReactNode } from "react";
import "@/components/settings/settings.css";

/** Settings' screens share one token-based sheet (design system only). */
export default function SettingsLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
