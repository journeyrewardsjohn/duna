import { HoldUnsavedInput } from "@duna/ui/tideline";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getAdminAccess } from "@/components/admin/admin-access";
import { AdminFrame } from "@/components/admin/admin-frame";
import "@/components/admin/admin.css";
import "@/components/admin/admin-tools.css";

export const metadata: Metadata = {
  title: { default: "Duna Admin", template: "%s · Duna Admin" },
};

/**
 * Duna Admin on the design system (H-LAST): Duna staff only. Each page
 * checks its own level on the server before it reads anything; the API
 * checks again on every call.
 */
export default async function AdminLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const access = await getAdminAccess();
  return (
    <HoldUnsavedInput>
      <AdminFrame access={access}>{children}</AdminFrame>
    </HoldUnsavedInput>
  );
}
