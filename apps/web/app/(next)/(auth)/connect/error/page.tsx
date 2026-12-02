import type { Metadata } from "next";
import {
  AUTHORIZE_PROBLEMS,
  AuthorizeError,
} from "@/components/connect/authorize-view";

export const metadata: Metadata = {
  title: "Continue with Duna",
  robots: { index: false, follow: false },
};

/** Where Continue / Cancel land when the request no longer checks out. */
export default async function ConnectErrorPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly problem?: string | string[] }>;
}) {
  const { problem } = await searchParams;
  const known =
    AUTHORIZE_PROBLEMS.find((candidate) => candidate === problem) ??
    "not-available";
  return <AuthorizeError problem={known} />;
}
