import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/components/leagues/leagues.css";

export const metadata: Metadata = { title: "Leagues" };

/** League seasons share one token-based sheet beside Events' own. */
export default function LeaguesLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
