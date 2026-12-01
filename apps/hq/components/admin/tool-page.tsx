import type { ReactNode } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { adminRead, getAdminAccess, type AdminLevel } from "./admin-access";
import { AdminReadState, adminGate } from "./admin-frame";
import { getServerCaller } from "@/lib/api";

type Caller = Awaited<ReturnType<typeof getServerCaller>>;

/**
 * The shape of every Duna Admin tool console page: the role is decided on
 * the server first (nobody below the level reads anything), then the read
 * runs; a refusal says "You need access" and a failure says so with its
 * reference id. The API checks the role again on every call.
 */
export async function ToolPage<T>({
  title,
  description,
  level = "platform",
  path,
  what,
  load,
  actions,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly level?: AdminLevel;
  /** The page's address, for Reload. */
  readonly path: string;
  /** Names the thing that did not load. */
  readonly what: string;
  readonly load: (caller: Caller) => Promise<T>;
  readonly actions?: ReactNode;
  readonly children: (data: T) => ReactNode;
}) {
  const access = await getAdminAccess();
  const gate = adminGate(access, level);
  if (gate) return gate;
  const loaded = await adminRead(what, load);
  const header = (
    <PageHeader actions={actions} description={description} title={title} />
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          level={level}
          loaded={loaded}
          retryHref={path}
          what={what}
        />
      </>
    );
  }
  return (
    <>
      {header}
      <div className="adm-tool">{children(loaded.data)}</div>
    </>
  );
}
