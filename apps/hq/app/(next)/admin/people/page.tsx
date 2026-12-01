import { adminRead, getAdminAccess } from "@/components/admin/admin-access";
import { AdminReadState, adminGate } from "@/components/admin/admin-frame";
import { PeopleAdmin } from "@/components/admin/people-admin";
import { PageHeader } from "@/components/shell/page-header";

export const metadata = { title: "People" };

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Every Duna account, for a Super Admin: roles, event assignments, purchases
 * and platform authority. The role is decided on the server before anything
 * is read; the API checks it again on every call.
 */
export default async function PeoplePage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    q?: string;
    page?: string;
    person?: string;
  }>;
}) {
  const access = await getAdminAccess();
  const gate = adminGate(access, "super");
  if (gate) return gate;
  const { q, page: rawPage, person: rawPerson } = await searchParams;
  const page = Math.max(1, Number.parseInt(rawPage ?? "1", 10) || 1);
  const person = uuid.test(rawPerson ?? "") ? rawPerson : undefined;
  const loaded = await adminRead("people", async (caller) => {
    const [overview, personProfile] = await Promise.all([
      caller.admin.people({ query: q, page }),
      person
        ? caller.admin.person({ personId: person })
        : Promise.resolve(undefined),
    ]);
    return { overview, personProfile };
  });
  const header = (
    <PageHeader
      description="Every Duna account, their organization access, events, purchases, and governed platform authority."
      title="People"
    />
  );
  if (loaded.state !== "ok") {
    return (
      <>
        {header}
        <AdminReadState
          level="super"
          loaded={loaded}
          retryHref="/admin/people"
          what="People"
        />
      </>
    );
  }
  return (
    <>
      {header}
      <PeopleAdmin
        overview={loaded.data.overview}
        personProfile={loaded.data.personProfile}
        query={q}
      />
    </>
  );
}
