import type { ReactNode } from "react";
import "@/components/reports/reports.css";

/** Reports' screens share one token-based sheet (design system only). */
export default function ReportsLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
