import { originHost } from "@duna/api/connect";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { evaluateAuthorize } from "@/components/connect/authorize-server";
import {
  AuthorizeConfirm,
  AuthorizeError,
} from "@/components/connect/authorize-view";
import { cancelToSiteAction, continueToSiteAction } from "./actions";

export const metadata: Metadata = {
  title: "Continue with Duna",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * `GET /connect/authorize` (CONNECT, docs/product/connect.md): "Sign in with
 * Duna" for a club's own website. Every parameter, the organization and the
 * exact `redirect_uri` are checked before anything leaves duna.coach;
 * signed out goes through Duna sign-in and comes back here; a remembered
 * approval continues without asking; otherwise one question.
 */
export default async function ConnectAuthorizePage({
  searchParams,
}: {
  readonly searchParams: Promise<
    Readonly<Record<string, string | readonly string[] | undefined>>
  >;
}) {
  const outcome = await evaluateAuthorize(await searchParams, {
    useRememberedApproval: true,
  });
  if (outcome.kind === "sign-in" || outcome.kind === "redirect") {
    redirect(outcome.href);
  }
  if (outcome.kind === "error") {
    return <AuthorizeError club={outcome.club} problem={outcome.problem} />;
  }
  return (
    <AuthorizeConfirm
      cancelAction={cancelToSiteAction}
      club={outcome.club}
      continueAction={continueToSiteAction}
      host={originHost(outcome.client.origin.origin)}
      params={outcome.params}
      personName={outcome.personName}
    />
  );
}
