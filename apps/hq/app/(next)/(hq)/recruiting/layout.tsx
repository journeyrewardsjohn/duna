import type { ReactNode } from "react";
import "@/components/people/people.css";
import "@/components/recruiting/recruiting.css";

/** Recruiting's screens share one token-based sheet (design system only). */
export default function RecruitingLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
