import "@/components/checkout/checkout.css";
import "@/components/club-entry/club-entry.css";

import { Button, EmptyState, Notice } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { load, value } from "@/components/club/load";
import { pageViewer } from "@/components/club/viewer";
import { EnterClub } from "@/components/club-entry/enter-club";
import { EntryHero } from "@/components/club-entry/entry-hero";
import { isEntered, teamCount } from "@/components/club-entry/entry-model";
import { closesWords } from "@/components/club-entry/event-words";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = {
  title: "Enter your club’s teams",
  robots: { index: false, follow: false },
};

const closedWords = {
  "not-open": {
    title: "Registration isn’t open yet",
    description: "Come back once the host opens it.",
  },
  "registration-closed": {
    title: "Registration has closed",
    description: "Ask the host if they still have room for a team.",
  },
  ended: {
    title: "This tournament is over",
    description: "Its results are on the event page.",
  },
  "no-payments": {
    title: "The host can’t take entries here yet",
    description: "They still have to set up payments. Ask them how to enter.",
  },
} as const;

export default async function EnterClubPage({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const caller = await getServerCaller();
  const [options, viewer] = await Promise.all([
    load(
      () => caller.public.clubEntries.options({ slug }),
      "web.club_entry.options",
      { slug },
    ).then(value),
    pageViewer(),
  ]);
  if (!options) notFound();
  const { clubEntries } = caller.player;
  const [{ clubs }, { entries }] = viewer.signedIn
    ? await Promise.all([clubEntries.myClubs(), clubEntries.mine()])
    : [{ clubs: [] }, { entries: [] }];
  // A director who comes back wants the entry they made, not a second one.
  const entered = entries.filter(
    (entry) =>
      entry.event.slug === slug &&
      (entry.payment === "waiting" || isEntered(entry)),
  );
  const closed = options.closed ? closedWords[options.closed] : undefined;

  return (
    <main className="ck-page ce-page" id="main" tabIndex={-1}>
      <EntryHero
        event={options.event}
        facts={
          options.event.registrationClosesAt && !closed
            ? [{ name: "Enter by", value: closesWords(options.event) }]
            : []
        }
        lead={`Hosted by ${options.event.hostName}`}
        title="Enter your teams"
      />
      {entered.map((entry) => (
        <Notice
          key={entry.id}
          title={`${entry.clubName} has ${teamCount(entry)} here`}
          tone="info"
        >
          <a href={`/club-entries/${entry.id}`}>
            {entry.payment === "waiting"
              ? "Finish the payment"
              : "Open your entry"}
          </a>
        </Notice>
      ))}
      {closed ? (
        <EmptyState
          actions={
            <Button href={`/events/${slug}`} variant="primary">
              Back to the event
            </Button>
          }
          icon="calendar"
          {...closed}
        />
      ) : (
        <EnterClub clubs={clubs} options={options} signedIn={viewer.signedIn} />
      )}
    </main>
  );
}
