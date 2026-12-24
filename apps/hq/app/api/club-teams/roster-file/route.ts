import { CLUB_ROSTER_FILE_MAX_BYTES } from "@duna/api";
import { NextResponse } from "next/server";
import { runClubTeams } from "@/components/club-teams/run";
import { getServerCaller } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A photo of a roster can take the reader a minute or two. */
export const maxDuration = 300;

/** Only this site's own pages send files here, with the person's session. */
function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * One roster file for a review under way. A route rather than a server
 * action because a file is larger than an action may carry. The file is read
 * and dropped: nothing here stores it (docs/product/club-teams.md).
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const form = await request.formData().catch(() => undefined);
  const file = form?.get("file");
  const importId = form?.get("importId");
  if (!(file instanceof File) || typeof importId !== "string") {
    return NextResponse.json({
      ok: false,
      code: "failed",
      message: "Choose a roster file to send.",
    });
  }
  if (file.size === 0 || file.size > CLUB_ROSTER_FILE_MAX_BYTES) {
    return NextResponse.json({
      ok: false,
      code: "failed",
      message:
        file.size === 0
          ? "This file is empty."
          : "This file is over 3 MB. Send a smaller one, or paste the names.",
    });
  }
  const content = Buffer.from(await file.arrayBuffer()).toString("base64");
  return NextResponse.json(
    await runClubTeams("roster_file", async () =>
      (await getServerCaller()).operator.clubTeams.rosters.addSource({
        importId,
        source: {
          kind: "file",
          name: file.name.slice(0, 200) || "Roster",
          content,
        },
      }),
    ),
  );
}
