import { redirect } from "next/navigation";

/** The old "new message" address (other screens link here with a recipient). */
export default async function CreateMessagePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    recipient?: string;
    recipients?: string;
    subject?: string;
  }>;
}) {
  const { recipient, recipients, subject } = await searchParams;
  const query = new URLSearchParams({ compose: "new" });
  if (recipient) query.set("recipient", recipient);
  if (recipients) query.set("recipients", recipients);
  if (subject) query.set("subject", subject);
  redirect(`/inbox?${query.toString()}`);
}
