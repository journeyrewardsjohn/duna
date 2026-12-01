import { redirect } from "next/navigation";

/**
 * "My day" is in the signed-in app (`/app/events/[slug]`), where the court
 * notices link. This address is the one printed on the event page.
 */
export default async function EventMyDayRedirect({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  redirect(`/app/events/${encodeURIComponent(slug)}`);
}
