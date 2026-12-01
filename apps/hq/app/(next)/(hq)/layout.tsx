import { HoldUnsavedInput } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { HqShell } from "@/components/shell/hq-shell";

// The shell reads the session and the person's sidebar choice per request.
export const dynamic = "force-dynamic";

/** Every rebuilt operator screen renders inside the HQ shell. */
export default function HqShellLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  // No sheet or dialog that holds unsaved input closes by swipe, outside
  // press or Escape: the shared rule, on for all of HQ.
  return (
    <HoldUnsavedInput>
      <HqShell>{children}</HqShell>
    </HoldUnsavedInput>
  );
}
