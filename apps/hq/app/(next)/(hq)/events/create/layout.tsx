import type { ReactNode } from "react";
import "@/components/events/studio.css";

/** The event setup's own sheet (design system only), on top of Events'. */
export default function EventSetupLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return children;
}
