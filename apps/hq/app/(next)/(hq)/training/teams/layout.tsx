import type { ReactNode } from "react";
import "@/components/club-teams/club-teams.css";

export default function ClubTeamsLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
