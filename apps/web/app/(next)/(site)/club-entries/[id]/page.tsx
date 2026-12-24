import "@/components/checkout/checkout.css";
import "@/components/club-entry/club-entry.css";

import { Toaster } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { load, value } from "@/components/club/load";
import { pageViewer } from "@/components/club/viewer";
import { EntryPage } from "@/components/club-entry/entry-page";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = {
  title: "Your club’s entry",
  robots: { index: false, follow: false },
};

const ENTRY_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function ClubEntryPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<{ paid?: string }>;
}) {
  const [{ id }, { paid }, viewer] = await Promise.all([
    params,
    searchParams,
    pageViewer(),
  ]);
  if (!ENTRY_ID.test(id)) notFound();
  if (!viewer.signedIn) {
    redirect(`/sign-in?returnTo=${encodeURIComponent(`/club-entries/${id}`)}`);
  }
  const { clubEntries } = (await getServerCaller()).player;
  const loaded = await load(
    () => clubEntries.get({ entryId: id }),
    "web.club_entry.load",
  );
  if (loaded.status === "error") {
    throw new Error(`Club entry unavailable. Reference: ${loaded.reference}`);
  }
  const entry = value(loaded);
  if (!entry) notFound();
  const [{ clubs }, look] = await Promise.all([
    clubEntries.myClubs(),
    entry.club
      ? load(
          () => clubEntries.look.get({ entryId: id }),
          "web.club_entry.load_look",
        ).then(value)
      : undefined,
  ]);
  return (
    <main className="ck-page ce-page" id="main" tabIndex={-1}>
      <EntryPage
        clubs={clubs}
        initial={entry}
        initialLook={look}
        justPaid={paid === "1"}
        now={new Date().toISOString()}
      />
      <Toaster />
    </main>
  );
}
