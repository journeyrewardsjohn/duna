import { DunaMark } from "@duna/ui";
import { Button, Chip, ErrorState, Toaster } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { AccessDeniedState } from "@/lib/access-state";
import { PageHeader } from "../shell/page-header";
import type { AdminAccess, AdminLevel, AdminLoaded } from "./admin-access";
import { hasAdminLevel } from "./admin-access";

import { AdminNav, AdminSearch } from "./admin-nav";

/**
 * Duna Admin's frame on the design system: Duna staff only. The brand row,
 * the areas (a row that scrolls on a phone), and the one `main` landmark.
 * People without the platform role never see the areas.
 */
export function AdminFrame({
  access,
  children,
}: {
  readonly access: AdminAccess;
  readonly children: ReactNode;
}) {
  return (
    <div className="adm">
      <a className="hqs-skip" href="#adm-main">
        Skip to content
      </a>
      <header className="adm-top">
        <a
          aria-label="Duna Admin home"
          className="adm-top__brand"
          href="/admin"
        >
          <DunaMark decorative size={20} />
          <span className="adm-top__name">Duna Admin</span>
        </a>
        <Chip kind="status" tone="attention">
          Staff only
        </Chip>
        {access.platform ? <AdminSearch /> : null}
        <Button href="/" size="sm" variant="ghost">
          Back to club HQ
        </Button>
      </header>
      <div className="adm-body" data-nav={access.platform || undefined}>
        {access.platform ? <AdminNav /> : null}
        <main className="adm-main" id="adm-main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <Toaster />
    </div>
  );
}

/** "You need access" for Duna Admin: what it is and who grants it. */
export function AdminDenied({
  level = "platform",
}: {
  readonly level?: AdminLevel;
}) {
  return (
    <div className="adm-state">
      <PageHeader title="Platform administration access required." />
      <AccessDeniedState
        action={
          <Button href="/" variant="secondary">
            Return to club HQ
          </Button>
        }
        area={level === "super" ? "This Duna Admin area" : "Duna Admin"}
        grantedBy={
          level === "super"
            ? "a Duna super administrator"
            : "a Duna administrator"
        }
      />
    </div>
  );
}

/**
 * The common start of an admin page: refuses (on the server) anyone below
 * the page's level before any data is read.
 */
export function adminGate(
  access: AdminAccess,
  level: AdminLevel,
): ReactNode | null {
  return hasAdminLevel(access, level) ? null : <AdminDenied level={level} />;
}

/** A failed or refused admin read, said plainly with its reference. */
export function AdminReadState({
  loaded,
  what,
  retryHref,
  level = "platform",
}: {
  readonly loaded: Exclude<AdminLoaded<unknown>, { state: "ok" }>;
  readonly what: string;
  readonly retryHref: string;
  readonly level?: AdminLevel;
}) {
  if (loaded.state === "denied") return <AdminDenied level={level} />;
  return (
    <ErrorState
      action={
        <Button href={retryHref} size="sm" variant="secondary">
          Reload
        </Button>
      }
      message={`${what} didn't load. Nothing was changed; reload to try again.`}
      reference={loaded.reference}
      title={`${what} didn't load`}
    />
  );
}
