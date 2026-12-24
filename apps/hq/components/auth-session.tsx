"use client";

import { AuthKitProvider } from "@workos-inc/authkit-nextjs/components";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * HQ's sign-in for the screens that use it. The editor a club's site shows
 * has its own (see lib/public-routes.ts), so asking for HQ's there only fails.
 */
export function AuthSession({ children }: { readonly children: ReactNode }) {
  return usePathname().startsWith("/site-editor/") ? (
    children
  ) : (
    <AuthKitProvider>{children}</AuthKitProvider>
  );
}
