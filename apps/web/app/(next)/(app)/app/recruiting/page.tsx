import "@/components/player/player.css";
import "@/components/player/recruiting/recruiting.css";

import type { Metadata } from "next";
import {
  loadRecruitingPage,
  loadRecruitingVideos,
} from "@/components/player/recruiting/recruiting-data";
import { RecruitingView } from "@/components/player/recruiting/recruiting-view";
import { ReadFailed } from "@/components/player/states";

export const metadata: Metadata = { title: "Recruiting" };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A player's recruiting page (`/app/recruiting`): `?for=` names the junior
 * when a guardian opens it (the API checks they may), and `?film=` a
 * recording to add, sent here from Film.
 */
export default async function RecruitingPage({
  searchParams,
}: {
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}) {
  const query = await searchParams;
  const id = (value: string | string[] | undefined) =>
    typeof value === "string" && UUID.test(value) ? value : undefined;
  const personId = id(query.for);
  const [loaded, videos] = await Promise.all([
    loadRecruitingPage(personId),
    loadRecruitingVideos(personId),
  ]);
  const now = new Date();
  // Classes turn over on August 1, as the associations count.
  const senior = now.getUTCFullYear() + (now.getUTCMonth() >= 7 ? 1 : 0);
  return (
    <div className="pp">
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">Recruiting</h1>
          <p className="td-meta">
            Your page for college coaches, the colleges you want, and who is
            interested.
          </p>
        </div>
      </header>
      {loaded.ok ? (
        <RecruitingView
          addVideo={id(query.film)}
          initial={loaded.value}
          key={loaded.value.person.personId}
          senior={senior}
          videos={videos}
        />
      ) : (
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Your recruiting page"
        />
      )}
    </div>
  );
}
