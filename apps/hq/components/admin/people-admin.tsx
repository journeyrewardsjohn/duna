"use client";

import type {
  SuperAdminPeopleOverview,
  SuperAdminPersonProfile,
} from "@duna/api";
import {
  Avatar,
  Button,
  Checkbox,
  Chip,
  EmptyState,
  Field,
  Input,
  Select,
  Textarea,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useActionState } from "react";
import { MetricRow } from "./admin-tables";
import {
  assignPersonToEventAction,
  confirmSuperAdminRefundAction,
  grantPersonOrganizationRoleAction,
  prepareSuperAdminRefundAction,
  setPersonSuperAdminAction,
  type PeopleAdminActionState,
} from "./tool-actions";
import { FormNotice, ToolSection, money, when } from "./tool-parts";

const initialState: PeopleAdminActionState = { status: "idle", message: "" };

const roleLabel = (role: string) =>
  role === "owner" ? "Director" : role.replaceAll("-", " ");

function OrganizationRoleForm({
  personId,
  organizations,
}: {
  readonly personId: string;
  readonly organizations: SuperAdminPeopleOverview["organizations"];
}) {
  const [state, action, pending] = useActionState(
    grantPersonOrganizationRoleAction,
    initialState,
  );
  return (
    <ToolSection
      description="Assign a scoped staff role. The hidden Duna platform workspace is never listed here."
      id="people-org-role"
      title="Organization access"
    >
      <form action={action} className="adm-form">
        <input name="personId" type="hidden" value={personId} />
        <div className="adm-fields">
          <Field label="Organization">
            <Select
              name="organizationId"
              options={[
                { value: "", label: "Choose an organization" },
                ...organizations.map((organization) => ({
                  value: organization.id,
                  label: `${organization.name} · ${organization.plan}`,
                })),
              ]}
              required
              defaultValue=""
            />
          </Field>
          <Field label="Role">
            <Select
              defaultValue="coach"
              name="role"
              options={[
                { value: "director", label: "Director" },
                { value: "manager", label: "Manager" },
                { value: "coach", label: "Coach" },
                { value: "front-desk", label: "Front desk" },
                { value: "accountant", label: "Accountant" },
              ]}
            />
          </Field>
          <Field className="adm-wide" label="Worker classification">
            <Select
              defaultValue="1099-contractor"
              name="workerClassification"
              options={[
                { value: "1099-contractor", label: "1099 contractor" },
                { value: "w2-employee", label: "W-2 employee" },
              ]}
            />
          </Field>
        </div>
        <FormNotice state={state} />
        <div className="adm-actions">
          <Button loading={pending} type="submit" variant="secondary">
            Grant organization role
          </Button>
        </div>
      </form>
    </ToolSection>
  );
}

function EventAssignmentForm({
  personId,
  events,
}: {
  readonly personId: string;
  readonly events: SuperAdminPeopleOverview["events"];
}) {
  const [state, action, pending] = useActionState(
    assignPersonToEventAction,
    initialState,
  );
  return (
    <ToolSection
      description="Add this person to an event anywhere on Duna. Capacity and event-status checks still apply."
      id="people-event"
      title="Event assignment"
    >
      <form action={action} className="adm-form">
        <input name="personId" type="hidden" value={personId} />
        <Field label="Upcoming event">
          <Select
            defaultValue=""
            name="sessionId"
            options={[
              { value: "", label: "Choose an event" },
              ...events.map((event) => ({
                value: event.id,
                label: `${event.title} · ${event.organizationName} · ${when(event.startsAt)} · ${event.confirmedCount}/${event.capacity}`,
              })),
            ]}
            required
          />
        </Field>
        <Field label="Assignment reason">
          <Textarea
            minLength={10}
            name="reason"
            placeholder="Why Duna is placing this person in this event"
            required
          />
        </Field>
        <FormNotice state={state} />
        <div className="adm-actions">
          <Button loading={pending} type="submit" variant="secondary">
            Assign to event
          </Button>
        </div>
      </form>
    </ToolSection>
  );
}

function PlatformWorkspaceSyncForm({
  personId,
}: {
  readonly personId: string;
}) {
  const [state, action, pending] = useActionState(
    setPersonSuperAdminAction,
    initialState,
  );
  return (
    <ToolSection
      aside={<Chip>Private workspace</Chip>}
      description="Repairs this Super Admin's hidden Duna WorkOS membership. It does not change platform authority or expose Duna as a tenant."
      id="people-sync"
      title="Synchronize Duna workspace"
    >
      <form action={action} className="adm-form">
        <input name="personId" type="hidden" value={personId} />
        <input name="enabled" type="hidden" value="true" />
        <input name="mode" type="hidden" value="sync" />
        <Field label="Audit reason">
          <Textarea
            defaultValue="Synchronize hidden Duna platform workspace membership."
            minLength={12}
            name="reason"
            required
          />
        </Field>
        <Checkbox
          description="The Duna workspace remains hidden from organization selectors and cannot become an operating context."
          label="I understand this synchronizes provider access."
          name="confirmed"
          required
          value="true"
        />
        <FormNotice state={state} />
        <div className="adm-actions">
          <Button loading={pending} type="submit" variant="secondary">
            Synchronize Duna workspace
          </Button>
        </div>
      </form>
    </ToolSection>
  );
}

function PlatformAccessForm({
  personId,
  enabled,
}: {
  readonly personId: string;
  readonly enabled: boolean;
}) {
  const [state, action, pending] = useActionState(
    setPersonSuperAdminAction,
    initialState,
  );
  return (
    <>
      {enabled ? <PlatformWorkspaceSyncForm personId={personId} /> : null}
      <ToolSection
        aside={
          <Chip tone={enabled ? "warning" : "neutral"}>
            {enabled ? "Elevated access" : "No platform access"}
          </Chip>
        }
        description={
          enabled
            ? "This removes platform-wide authority, not organization access."
            : "Creates an audited Duna platform grant and links the person to the hidden Duna WorkOS workspace when available."
        }
        id="people-platform"
        title={enabled ? "Super Admin active" : "Make Super Admin"}
      >
        <form action={action} className="adm-form">
          <input name="personId" type="hidden" value={personId} />
          <input
            name="enabled"
            type="hidden"
            value={enabled ? "false" : "true"}
          />
          <Field label="Audit reason">
            <Textarea
              minLength={12}
              name="reason"
              placeholder={
                enabled
                  ? "Why this platform access is being removed"
                  : "Why this person needs platform-wide authority"
              }
              required
            />
          </Field>
          <Checkbox
            description="This access is audited and the Duna system organization remains invisible in tenant selectors."
            label="I understand this changes platform-wide authority."
            name="confirmed"
            required
            value="true"
          />
          <FormNotice state={state} />
          <div className="adm-actions">
            <Button
              loading={pending}
              type="submit"
              variant={enabled ? "secondary" : "primary"}
            >
              {enabled ? "Revoke Super Admin" : "Grant Super Admin"}
            </Button>
          </div>
        </form>
      </ToolSection>
    </>
  );
}

function RefundControls({
  personId,
  purchase,
}: {
  readonly personId: string;
  readonly purchase: SuperAdminPersonProfile["purchases"][number];
}) {
  const [reviewState, prepare, preparing] = useActionState(
    prepareSuperAdminRefundAction,
    initialState,
  );
  const [confirmState, confirm, confirming] = useActionState(
    confirmSuperAdminRefundAction,
    initialState,
  );
  if (purchase.refundableMinor <= 0) return null;
  return (
    <div className="adm-stack">
      <form action={prepare} className="adm-form">
        <input name="personId" type="hidden" value={personId} />
        <input name="orderId" type="hidden" value={purchase.id} />
        <div className="adm-fields">
          <Field label="Refund amount">
            <Input
              defaultValue={(purchase.refundableMinor / 100).toFixed(2)}
              inputMode="decimal"
              max={(purchase.refundableMinor / 100).toFixed(2)}
              min="0.01"
              name="amount"
              required
              step="0.01"
              type="number"
            />
          </Field>
          <Field label="Return to">
            <Select
              defaultValue="original-payment"
              name="disposition"
              options={[
                { value: "original-payment", label: "Original payment" },
                {
                  value: "organization-credit",
                  label: "Organization credit",
                },
              ]}
            />
          </Field>
          <Field label="Credits, only if applicable" optional>
            <Input
              min="1"
              name="credits"
              placeholder="Optional"
              type="number"
            />
          </Field>
        </div>
        <Field label="Refund reason">
          <Textarea
            minLength={12}
            name="reason"
            placeholder="Why this money movement is warranted"
            required
          />
        </Field>
        <FormNotice state={reviewState} />
        <div className="adm-actions">
          <Button loading={preparing} type="submit" variant="secondary">
            Review refund
          </Button>
        </div>
      </form>
      {reviewState.reviewId && reviewState.confirmationCode ? (
        <form action={confirm} className="adm-form">
          <input name="reviewId" type="hidden" value={reviewState.reviewId} />
          <p className="adm-quiet">
            <strong>Second validation required.</strong> Type{" "}
            <code className="adm-code">{reviewState.confirmationCode}</code>{" "}
            exactly. This review expires{" "}
            {reviewState.expiresAt ? when(reviewState.expiresAt) : "soon"}.
          </p>
          <Field label="Confirmation code">
            <Input autoComplete="off" name="confirmationCode" required />
          </Field>
          <FormNotice state={confirmState} />
          <div className="adm-actions">
            <Button loading={confirming} type="submit" variant="primary">
              Confirm refund
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function PersonProfile({
  overview,
  profile,
}: {
  readonly overview: SuperAdminPeopleOverview;
  readonly profile: SuperAdminPersonProfile;
}) {
  const { person } = profile;
  return (
    <div className="adm-stack">
      <ToolSection
        aside={
          <span className="adm-chips">
            {person.accountRoles.map((role) => (
              <Chip
                key={role}
                tone={role === "super-admin" ? "warning" : "neutral"}
              >
                {roleLabel(role)}
              </Chip>
            ))}
          </span>
        }
        id="people-profile"
        title={person.displayName}
      >
        <div className="adm-person">
          <Avatar name={person.displayName} size="lg" src={person.avatarUrl} />
          <span className="adm-row-main">
            <span className="td-meta">
              Duna account · {person.dunaMemberId}
            </span>
            <span>
              {person.email ?? "No email linked"} · {person.status} ·{" "}
              {person.ageBand.replaceAll("-", " ")}
            </span>
          </span>
        </div>
      </ToolSection>

      <OrganizationRoleForm
        organizations={overview.organizations}
        personId={person.id}
      />
      <EventAssignmentForm events={overview.events} personId={person.id} />
      <PlatformAccessForm enabled={person.isSuperAdmin} personId={person.id} />

      <ToolSection
        aside={<Chip>{profile.organizationRoles.length}</Chip>}
        id="people-roles"
        title="Roles and access"
      >
        {profile.organizationRoles.length ? (
          <ul className="adm-list">
            {profile.organizationRoles.map((membership) => (
              <li key={`${membership.organizationId}-${membership.role}`}>
                <span className="adm-row-main">
                  <strong>{membership.organizationName}</strong>
                  <span className="td-meta">{roleLabel(membership.role)}</span>
                </span>
                <Chip tone={membership.active ? "positive" : "neutral"}>
                  {membership.active ? "Active" : "Inactive"}
                </Chip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="adm-quiet">No organization staff roles yet.</p>
        )}
      </ToolSection>

      <ToolSection
        aside={<Chip>{profile.eventAssignments.length}</Chip>}
        id="people-assignments"
        title="Event assignments"
      >
        {profile.eventAssignments.length ? (
          <ul className="adm-list">
            {profile.eventAssignments.map((assignment) => (
              <li key={assignment.id}>
                <span className="adm-row-main">
                  <strong>{assignment.title}</strong>
                  <span className="td-meta">
                    {assignment.organizationName ?? "Organization unavailable"}{" "}
                    · {when(assignment.startsAt)}
                  </span>
                </span>
                <Chip>{assignment.status}</Chip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="adm-quiet">No event assignments yet.</p>
        )}
      </ToolSection>

      <ToolSection
        description="Every amount comes from the original order and refund ledger. Refunds require a server-issued second validation code."
        id="people-purchases"
        title="Purchase history"
      >
        {profile.purchases.length ? (
          <ul className="adm-list">
            {profile.purchases.map((purchase) => (
              <li key={purchase.id}>
                <div className="adm-stack" style={{ flex: "1 1 100%" }}>
                  <div className="adm-actions">
                    <span className="adm-row-main">
                      <strong className="td-num">
                        {money(purchase.totalMinor, purchase.currency)}
                      </strong>
                      <span className="td-meta">
                        {purchase.organizationName ?? "Platform purchase"} ·{" "}
                        {when(purchase.createdAt)}
                      </span>
                    </span>
                    <Chip
                      tone={
                        purchase.refundableMinor > 0 ? "warning" : "neutral"
                      }
                    >
                      {purchase.status}
                    </Chip>
                    <span className="td-meta">
                      Remaining refundable:{" "}
                      {money(purchase.refundableMinor, purchase.currency)}
                    </span>
                  </div>
                  <RefundControls personId={person.id} purchase={purchase} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="adm-quiet">
            No purchases are attached to this account.
          </p>
        )}
      </ToolSection>
    </div>
  );
}

export function PeopleAdmin({
  overview,
  personProfile,
  query,
}: {
  readonly overview: SuperAdminPeopleOverview;
  readonly personProfile?: SuperAdminPersonProfile | null;
  readonly query?: string;
}) {
  const queryString = query ? `&q=${encodeURIComponent(query)}` : "";
  const directoryHref = (page: number) =>
    `/admin/people?page=${page}${queryString}`;
  return (
    <div className="adm-stack">
      <MetricRow
        metrics={[
          {
            label: "Duna accounts",
            value: overview.totals.accounts.toLocaleString(),
          },
          {
            label: "Super Admins",
            value: overview.totals.superAdmins.toLocaleString(),
          },
          {
            label: "Active organizations",
            value: overview.totals.activeOrganizations.toLocaleString(),
          },
          {
            label: "Upcoming events",
            value: overview.totals.upcomingEvents.toLocaleString(),
          },
        ]}
      />
      <div className="adm-split">
        <ToolSection
          aside={<Chip>Page {overview.page}</Chip>}
          id="people-directory"
          title="Every Duna account"
        >
          <div className="adm-stack">
            <form
              action="/admin/people"
              className="adm-search-form"
              method="get"
            >
              <Field label="Search accounts">
                <Input
                  defaultValue={query}
                  name="q"
                  placeholder="Name, email, handle, member ID"
                />
              </Field>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </form>
            {overview.people.length ? (
              <ul className="adm-list">
                {overview.people.map((person) => (
                  <li key={person.id}>
                    <Link
                      aria-current={
                        personProfile?.person.id === person.id
                          ? "true"
                          : undefined
                      }
                      className="adm-person"
                      href={`/admin/people?person=${person.id}&page=${overview.page}${queryString}`}
                    >
                      <Avatar
                        decorative
                        name={person.displayName}
                        size="sm"
                        src={person.avatarUrl}
                      />
                      <span className="adm-row-main">
                        <strong>{person.displayName}</strong>
                        <span className="td-meta">
                          {person.email ?? person.dunaMemberId}
                        </span>
                        <span className="td-meta">
                          {person.accountRoles.map(roleLabel).join(" · ")}
                        </span>
                      </span>
                    </Link>
                    {person.isSuperAdmin ? (
                      <Chip tone="warning">Super Admin</Chip>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="adm-quiet">No Duna accounts match this search.</p>
            )}
            {overview.page > 1 || overview.hasNextPage ? (
              <nav aria-label="People directory pages" className="adm-pager">
                {overview.page > 1 ? (
                  <Button
                    href={directoryHref(overview.page - 1)}
                    size="sm"
                    variant="secondary"
                  >
                    Previous
                  </Button>
                ) : (
                  <span />
                )}
                <span className="td-meta">
                  {overview.people.length} accounts on this page
                </span>
                {overview.hasNextPage ? (
                  <Button
                    href={directoryHref(overview.page + 1)}
                    size="sm"
                    variant="secondary"
                  >
                    Next
                  </Button>
                ) : (
                  <span />
                )}
              </nav>
            ) : null}
          </div>
        </ToolSection>
        {personProfile ? (
          <PersonProfile overview={overview} profile={personProfile} />
        ) : (
          <EmptyState
            description="Open an account to see its roles, event assignments, purchase history, refund controls, and platform authority."
            icon="users"
            title="Choose a person"
          />
        )}
      </div>
    </div>
  );
}
