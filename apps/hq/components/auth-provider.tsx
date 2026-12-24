import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import type { ReactNode } from "react";
import { AuthSession } from "./auth-session";

export function DunaAuthProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  return isWorkOSAuthKitConfigured() ? (
    <AuthSession>{children}</AuthSession>
  ) : (
    children
  );
}
