import "../pages.css";
import "../run-your-club/features/features.css";

import type { Metadata } from "next";
import { CreateStarter } from "@/components/site/features/create-starter";
import { DUNA_HQ_URL } from "@/lib/site-urls";

export const metadata: Metadata = {
  title: "Create an event",
  description:
    "Start a tournament or league on Duna, then finish it in one guided flow.",
  alternates: { canonical: "/create" },
};

/**
 * `/create`: an organiser starts a tournament or league without an account.
 * The form hands its first details to Duna HQ's guided setup, which asks
 * them to sign in or sign up there.
 */
export default function PublicCreatePage() {
  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <CreateStarter hqUrl={DUNA_HQ_URL} />
    </main>
  );
}
