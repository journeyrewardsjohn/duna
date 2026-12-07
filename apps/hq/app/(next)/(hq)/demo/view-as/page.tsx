import { isDemoOrganization } from "@duna/api";
import { EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { PersonaList } from "@/components/demo/persona-list";
import { getHqSession } from "@/components/shell/hq-session";
import { PageHeader, PageSection } from "@/components/shell/page-header";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = { title: "Demo members" };

/**
 * A demo club's sample people (Demo club, view as a demo member): open
 * duna.coach as one of them in a new tab, or preview them on the phone
 * beside HQ. Only the club's owner sees anyone; the server checks again.
 */
export default async function DemoViewAsPage() {
  const session = await getHqSession();
  const demoClub = await isDemoOrganization(session.organization?.id);
  const personas = demoClub
    ? (await (await getServerCaller()).demoViewAs.personas()).personas
    : [];
  return (
    <>
      <PageHeader
        description="See your demo club as its members do. Everything they do here is sample data: nothing is sent or charged."
        title="Demo members"
      />
      <PageSection id="demo-members" title="Sample people">
        {personas.length > 0 ? (
          <PersonaList personas={personas} />
        ) : (
          <EmptyState
            description={
              demoClub
                ? "This demo club has no sample people yet."
                : "Demo members belong to your demo club. Switch to it to see them."
            }
            icon="users"
            title="No demo members here"
          />
        )}
      </PageSection>
    </>
  );
}
