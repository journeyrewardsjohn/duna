"use server";

import { redirect } from "next/navigation";
import { queryFromForm } from "@/components/connect/authorize-request";
import {
  cancelAuthorize,
  continueAuthorize,
} from "@/components/connect/authorize-server";
import { AUTHORIZE_ERROR_PATH } from "@/components/connect/authorize-view";

/**
 * Continue and Cancel on the Connect confirmation page. Server actions
 * (Next checks the request's origin, so another site cannot post them);
 * each re-validates the whole request before sending the browser anywhere.
 * A server action's redirect answers 303.
 */
export async function continueToSiteAction(form: FormData): Promise<void> {
  const outcome = await continueAuthorize(queryFromForm(form));
  if (outcome.kind === "redirect" || outcome.kind === "sign-in") {
    redirect(outcome.href);
  }
  redirect(
    `${AUTHORIZE_ERROR_PATH}?problem=${outcome.kind === "error" ? outcome.problem : "not-available"}`,
  );
}

export async function cancelToSiteAction(form: FormData): Promise<void> {
  const outcome = await cancelAuthorize(queryFromForm(form));
  if (outcome.kind === "redirect") redirect(outcome.href);
  redirect(
    `${AUTHORIZE_ERROR_PATH}?problem=${outcome.kind === "error" ? outcome.problem : "not-available"}`,
  );
}
