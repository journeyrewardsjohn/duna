import {
  activeOrganizationIdFromCookie,
  createApiContextFromRequest,
  createApiContextFromWorkOSSession,
  createCaller,
  isWorkOSAuthKitConfigured,
} from "@duna/api";
import { createApiContextFromViewAsCookie } from "@duna/api/demo-view-as";
import { requestIdFromHeaders } from "@duna/observability";
import { withAuth } from "@workos-inc/authkit-nextjs";
import { headers } from "next/headers";
import { cache } from "react";

function requestUrl(headersValue: Headers): string {
  const protocol = headersValue.get("x-forwarded-proto") ?? "https";
  const host =
    headersValue.get("x-forwarded-host") ??
    headersValue.get("host") ??
    "duna.local";
  return `${protocol}://${host}/`;
}

export const getServerContext = cache(async () => {
  const incoming = await headers();
  const requestHeaders = new Headers();
  incoming.forEach((value, key) => requestHeaders.set(key, value));
  const forwardedFor = requestHeaders.get("x-forwarded-for");
  const request = new Request(requestUrl(requestHeaders), {
    headers: requestHeaders,
  });
  const contextInput = {
    requestId: requestIdFromHeaders(requestHeaders),
    ipAddress: forwardedFor?.split(",")[0]?.trim(),
    userAgent: requestHeaders.get("user-agent") ?? undefined,
  };
  // View as a demo member: a valid view-as cookie is the person on every
  // page and server action, ahead of the WorkOS session (HQ starts it; see
  // app/api/demo/view-as). A cookie that no longer holds is ignored.
  const viewAs = await createApiContextFromViewAsCookie(
    requestHeaders.get("cookie"),
    contextInput,
  );
  if (viewAs) return viewAs;
  const configured = isWorkOSAuthKitConfigured();
  const workosSession = configured ? await withAuth() : undefined;
  const context = configured
    ? await createApiContextFromWorkOSSession(
        {
          user: workosSession?.user,
          organizationId: workosSession?.organizationId,
          role: workosSession?.role,
          roles: workosSession?.roles,
          dunaOrganizationId: activeOrganizationIdFromCookie(
            requestHeaders.get("cookie"),
          ),
        },
        contextInput,
      )
    : await createApiContextFromRequest(request, contextInput);
  return context;
});

export const getServerCaller = cache(async () =>
  createCaller(await getServerContext()),
);
