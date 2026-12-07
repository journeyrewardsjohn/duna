"use server";

import { report } from "@duna/observability";
import { getServerCaller } from "@/lib/api";

export interface DemoPersonaRow {
  readonly key: string;
  /** The persona ("Parent of two juniors"). */
  readonly label: string;
  /** The sample person's name. */
  readonly name: string;
  readonly personId: string;
}

export type ViewAsStart =
  | {
      readonly ok: true;
      readonly url: string;
      readonly webOrigin: string;
      readonly displayName: string;
    }
  | {
      readonly ok: false;
      readonly message: string;
      readonly reference?: string;
    };

/** The current demo club's sample people (empty outside a demo club). */
export async function demoPersonasAction(): Promise<readonly DemoPersonaRow[]> {
  const caller = await getServerCaller();
  const { personas } = await caller.demoViewAs.personas();
  return personas;
}

/**
 * Starts viewing duna.coach as one sample person: the address the new tab or
 * the phone preview opens. The server checks the club is the person's own
 * demo club and writes the audit row.
 */
export async function startViewAsAction(
  personId: string,
): Promise<ViewAsStart> {
  try {
    const caller = await getServerCaller();
    const started = await caller.demoViewAs.start({ personId });
    return {
      ok: true,
      url: started.url,
      webOrigin: started.webOrigin,
      displayName: started.displayName,
    };
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (code === "FORBIDDEN") {
      return {
        ok: false,
        message: "Only the sample people of your own demo club can be opened.",
      };
    }
    return {
      ok: false,
      message: "Duna couldn't open the demo member. Try again.",
      reference: report(error, { event: "hq.demo.view_as_start_failed" }),
    };
  }
}
