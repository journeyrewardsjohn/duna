import type { AdminOverview } from "@duna/api";
import type { OrganizationSummary } from "@duna/core";
import { Chip, type TidelineTone } from "@duna/ui/tideline";
import type { ReactNode } from "react";

/**
 * Duna Admin's plain tables on the design system (H-LAST): a real table on
 * wide screens, each row a stacked card on a phone (`data-label` on each
 * cell names it there). Server components.
 */

export function statusTone(status: string): TidelineTone | "neutral" {
  if (["healthy", "configured", "connected", "active"].includes(status))
    return "positive";
  if (["attention", "pending", "restricted"].includes(status))
    return "attention";
  if (["failed", "error", "urgent", "disabled"].includes(status))
    return "danger";
  return "neutral";
}

export function AdminTable({
  caption,
  head,
  children,
  empty,
  count,
}: {
  readonly caption: string;
  readonly head: readonly string[];
  readonly children: ReactNode;
  readonly empty: string;
  readonly count: number;
}) {
  if (count === 0) return <p className="setup-quiet adm-empty">{empty}</p>;
  return (
    <div className="adm-table-wrap">
      <table className="adm-table">
        <caption className="td-sr">{caption}</caption>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "short",
  timeStyle: "short",
});

export function MetricRow({
  metrics,
}: {
  readonly metrics: AdminOverview["metrics"];
}) {
  return (
    <dl className="adm-metrics">
      {metrics.map((metric) => (
        <div className="adm-metric" key={metric.label}>
          <dt className="td-meta">{metric.label}</dt>
          <dd className="adm-metric__value td-num">{metric.value}</dd>
          {metric.change ? <dd className="td-meta">{metric.change}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export function OrganizationsTable({
  organizations,
}: {
  readonly organizations: readonly OrganizationSummary[];
}) {
  return (
    <AdminTable
      caption="Connected organizations"
      count={organizations.length}
      empty="No organizations are connected."
      head={[
        "Organization",
        "Plan",
        "People",
        "Places",
        "Club fee",
        "Duna Pay",
      ]}
    >
      {organizations.map((organization) => (
        <tr key={organization.id}>
          <th data-label="Organization" scope="row">
            <a
              className="setup-link"
              href={`/admin/organizations/${organization.id}`}
            >
              {organization.name}
            </a>
          </th>
          <td data-label="Plan">{organization.plan}</td>
          <td className="td-num" data-label="People">
            {organization.memberCount}
          </td>
          <td className="td-num" data-label="Places">
            {organization.venueCount}
          </td>
          <td className="td-num" data-label="Club fee">
            {(organization.operatorCommissionBps ?? 0) / 100}%
          </td>
          <td data-label="Duna Pay">
            <Chip kind="status" tone={statusTone(organization.stripeStatus)}>
              {organization.stripeStatus}
            </Chip>
          </td>
        </tr>
      ))}
    </AdminTable>
  );
}

export function QueueTable({
  queues,
}: {
  readonly queues: AdminOverview["queues"];
}) {
  return (
    <AdminTable
      caption="Needs review"
      count={queues.length}
      empty="No open governance cases. The queue is clear."
      head={["Case", "Detail", "Age", "Due", "Priority"]}
    >
      {queues.map((item) => (
        <tr key={item.id}>
          <th data-label="Case" scope="row">
            {item.title}
          </th>
          <td data-label="Detail">{item.detail}</td>
          <td data-label="Age">{item.age}</td>
          <td data-label="Due">{item.sla}</td>
          <td data-label="Priority">
            <Chip
              kind="status"
              tone={item.priority === "urgent" ? "danger" : "attention"}
            >
              {item.priority}
            </Chip>
          </td>
        </tr>
      ))}
    </AdminTable>
  );
}

export function SystemTable({
  system,
}: {
  readonly system: AdminOverview["system"];
}) {
  return (
    <AdminTable
      caption="Configuration health"
      count={system.length}
      empty="No services report their state yet."
      head={["Service", "Detail", "State"]}
    >
      {system.map((service) => (
        <tr key={service.service}>
          <th data-label="Service" scope="row">
            {service.service}
          </th>
          <td data-label="Detail">{service.detail}</td>
          <td data-label="State">
            <Chip kind="status" tone={statusTone(service.status)}>
              {service.status}
            </Chip>
          </td>
        </tr>
      ))}
    </AdminTable>
  );
}

export function AuditTable({
  audit,
  limit,
}: {
  readonly audit: AdminOverview["audit"];
  readonly limit?: number;
}) {
  const events = limit ? audit.slice(0, limit) : audit;
  return (
    <AdminTable
      caption="Audit events"
      count={events.length}
      empty="No audit events recorded."
      head={["When", "Who", "What", "Record", "Reason"]}
    >
      {events.map((event) => (
        <tr key={event.id}>
          <td className="td-num" data-label="When">
            <time dateTime={event.occurredAt}>
              {dateTime.format(new Date(event.occurredAt))}
            </time>
          </td>
          <td data-label="Who">{event.actorName}</td>
          <th data-label="What" scope="row">
            {event.action}
          </th>
          <td data-label="Record">{event.entity}</td>
          <td data-label="Reason">{event.reason}</td>
        </tr>
      ))}
    </AdminTable>
  );
}
