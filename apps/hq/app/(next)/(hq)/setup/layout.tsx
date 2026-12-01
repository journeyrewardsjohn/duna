import type { ReactNode } from "react";
import "@/components/setup/setup.css";
import "@/components/setup/places.css";
import "@/components/setup/layout/layout.css";
import "@/components/brand/brand.css";

/** Club setup's screens share one token-based sheet (design system only). */
export default function SetupLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
