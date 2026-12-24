import { collegeLogoResponse } from "@duna/api/college-logo";

export const runtime = "nodejs";
export const maxDuration = 20;

/** A school's own mark; empty (204) where it has none and the monogram stays. */
export async function GET(
  request: Request,
  { params }: { readonly params: Promise<{ readonly id: string }> },
): Promise<Response> {
  return collegeLogoResponse(request, (await params).id);
}
