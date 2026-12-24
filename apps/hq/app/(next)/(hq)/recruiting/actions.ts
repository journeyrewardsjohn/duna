"use server";

import type {
  RecruitingCollege,
  RecruitingContact,
  RecruitingFilmPlayback,
  RecruitingRulesView,
} from "@duna/api";
import type {
  CollegeInterest,
  GoverningBody,
  NcaaDivision,
  RecruitingProgram,
} from "@duna/core/recruiting";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { notSetUpMessage } from "@/lib/setup-message";
import { isNotConfigured } from "@/components/people/people-data";
import type { PeopleActionResult } from "@/components/people/people-result";

/**
 * Recruiting's changes. Each is one person's action on a recruiting screen;
 * the API checks the role, the college's standing and the family's choices
 * on every call. Logs carry the action and its outcome only.
 */
type Caller = Awaited<ReturnType<typeof getServerCaller>>;
const plain = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);
const uuid = (value: string) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : crypto.randomUUID();

async function run<T>(
  action: string,
  perform: (caller: Caller) => Promise<T>,
  { reads = false }: { readonly reads?: boolean } = {},
): Promise<PeopleActionResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform(await getServerCaller());
    if (!reads) revalidatePath("/recruiting", "layout");
    log.info("hq.recruiting.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const reference = requestId;
    if (isPermissionDenied(error)) {
      log.info("hq.recruiting.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          "Your role can't do this. An owner or manager can. Nothing was changed.",
        reference,
      };
    }
    if (isNotConfigured(error)) {
      return {
        ok: false,
        code: "not-configured",
        message: await notSetUpMessage({ needs: "Duna Database" }),
        reference,
      };
    }
    const code = String((error as { code?: unknown })?.code ?? "unknown");
    log.warn("hq.recruiting.action_failed", { action, code });
    return {
      ok: false,
      code: plain.has(code) ? "invalid" : "failed",
      message:
        plain.has(code) && error instanceof Error && error.message
          ? error.message
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference,
    };
  }
}

/* Marks and lists ---------------------------------------------------------- */

export async function markPlayerAction(input: {
  readonly personId: string;
  readonly interest: CollegeInterest | null;
  readonly shared: boolean;
  readonly note?: string;
  readonly idempotencyKey: string;
}) {
  return run("favorite", (caller) =>
    caller.operator.recruiting.favorite({
      ...input,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

export async function saveListAction(input: {
  readonly id?: string;
  readonly name: string;
  readonly idempotencyKey: string;
}) {
  return run("saveList", (caller) =>
    caller.operator.recruiting.saveList({
      ...input,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

export async function deleteListAction(input: {
  readonly id: string;
  readonly idempotencyKey: string;
}) {
  return run("deleteList", (caller) =>
    caller.operator.recruiting.deleteList({
      id: input.id,
      confirmed: true,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

export async function setListPlayerAction(input: {
  readonly listId: string;
  readonly personId: string;
  readonly on: boolean;
  readonly idempotencyKey: string;
}) {
  return run("setListPlayer", (caller) =>
    caller.operator.recruiting.setListPlayer({
      ...input,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

/** Written down each time: who looked up whom, and when. */
export async function playerContactAction(input: {
  readonly personId: string;
  readonly idempotencyKey: string;
}): Promise<PeopleActionResult<RecruitingContact>> {
  return run(
    "contact",
    (caller) =>
      caller.operator.recruiting.contact({
        personId: input.personId,
        idempotencyKey: uuid(input.idempotencyKey),
      }),
    { reads: true },
  );
}

/** A way to play one film, checked again and good for a short while. */
export async function playFilmAction(input: {
  readonly personId: string;
  readonly videoId: string;
}): Promise<PeopleActionResult<RecruitingFilmPlayback>> {
  return run(
    "play-film",
    (caller) =>
      caller.operator.recruiting.playFilm({
        personId: input.personId,
        videoId: input.videoId,
      }),
    { reads: true },
  );
}

/* A club ------------------------------------------------------------------- */

export async function saveRecruitingContactAction(input: {
  readonly name: string;
  readonly title: string;
  readonly email: string;
  readonly phone: string;
  readonly idempotencyKey: string;
}) {
  return run("saveContact", (caller) =>
    caller.operator.recruiting.saveContact({
      ...input,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

/* A college's account ------------------------------------------------------ */

export async function saveCollegeAccountAction(input: {
  readonly programs: readonly RecruitingProgram[];
  readonly sharesInterest: boolean;
  readonly idempotencyKey: string;
}) {
  return run("saveAccount", (caller) =>
    caller.operator.recruiting.saveAccount({
      programs: [...input.programs],
      sharesInterest: input.sharesInterest,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

export async function checkCollegeAction(input: {
  readonly idempotencyKey: string;
}) {
  return run("checkCollege", (caller) =>
    caller.operator.recruiting.checkCollege({
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

export async function answerJoinAction(input: {
  readonly id: string;
  readonly accept: boolean;
  readonly role: "manager" | "coach";
  readonly idempotencyKey: string;
}) {
  return run("answerJoin", (caller) =>
    caller.operator.recruiting.answerJoin({
      ...input,
      confirmed: true,
      idempotencyKey: uuid(input.idempotencyKey),
    }),
  );
}

/* Reading ------------------------------------------------------------------ */

export async function searchCollegesAction(
  q: string,
): Promise<PeopleActionResult<readonly RecruitingCollege[]>> {
  return run(
    "colleges",
    async (caller) =>
      (await caller.public.recruiting.colleges({ q, limit: 8 })).colleges,
    { reads: true },
  );
}

export async function readRulesAction(input: {
  readonly program: RecruitingProgram;
  readonly body: GoverningBody;
  readonly division?: NcaaDivision;
  readonly gradYear?: number;
}): Promise<PeopleActionResult<RecruitingRulesView>> {
  return run(
    "rules",
    (caller) => caller.public.recruiting.rules({ ...input }),
    { reads: true },
  );
}
