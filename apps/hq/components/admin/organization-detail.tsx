import type { AdminOrganizationDetail } from "@duna/api";
import { Avatar, Chip } from "@duna/ui/tideline";
import { OrganizationAccessControls } from "./organization-access";
import { OrganizationCommissionControls } from "./organization-commission";
import { OrganizationPlanControls } from "./organization-plan";
import { OrganizationVideoAllowanceControls } from "./organization-video-allowance";
function toneForStatus(status: string): "positive" | "warning" | "neutral" {
  return ["healthy", "configured", "connected"].includes(status)
    ? "positive"
    : status === "attention" || status === "pending"
      ? "warning"
      : "neutral";
}
export function AdminOrganizationDetailView({
  consumerOrigin,
  detail,
}: {
  readonly consumerOrigin: string;
  readonly detail: AdminOrganizationDetail;
}) {
  const { organization } = detail;
  const upcomingEvents = detail.events
    .filter(
      (event) =>
        new Date(event.endsAt).getTime() >= Date.now() &&
        event.lifecycleStatus !== "cancelled",
    )
    .slice(0, 8);
  const staff = detail.people.filter((person) =>
    person.roles.some((role) =>
      ["owner", "manager", "coach", "front-desk", "accountant"].includes(role),
    ),
  );
  const formatMoney = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: detail.commerce.currency,
    maximumFractionDigits: 0,
  });
  const dateTime = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const dayMonth = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  });
  return (
    <div className="adm-stack">
      <dl className="adm-metrics">
        {detail.metrics.map((metric) => (
          <div className="adm-metric" key={metric.label}>
            <dt className="td-meta">{metric.label}</dt>
            <dd className="adm-metric__value td-num">{metric.value}</dd>
            {metric.change ? (
              <dd className="td-meta">{metric.change}</dd>
            ) : null}
          </div>
        ))}
      </dl>

      <div className="adm-grid">
        <section className="adm-card" aria-labelledby="org-readiness">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">Operational readiness</span>
              <h2 id="org-readiness">Account controls</h2>
            </div>
          </header>
          <ul className="adm-list">
            <li>
              <span>Money movement</span>
              <Chip
                kind="status"
                tone={toneForStatus(organization.stripeStatus)}
              >
                {organization.stripeStatus}
              </Chip>
            </li>
            <li>
              <span>Staff coverage</span>
              <Chip
                kind="status"
                tone={staff.length > 0 ? "positive" : "warning"}
              >
                {staff.length} {staff.length === 1 ? "person" : "people"}
              </Chip>
            </li>
            <li>
              <span>Bookable footprint</span>
              <Chip
                kind="status"
                tone={detail.venues.length > 0 ? "positive" : "warning"}
              >
                {detail.venues.length}{" "}
                {detail.venues.length === 1 ? "venue" : "venues"}
              </Chip>
            </li>
          </ul>
        </section>

        <section className="adm-card" aria-labelledby="org-orders">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">Connected commerce</span>
              <h2 id="org-orders">Order health</h2>
            </div>
          </header>
          <dl className="adm-facts">
            <div>
              <dt className="td-meta">Gross paid volume</dt>
              <dd className="adm-figure">
                {formatMoney.format(detail.commerce.grossVolumeMinor / 100)}
              </dd>
            </div>
            <div>
              <dt className="td-meta">Paid</dt>
              <dd className="adm-figure">{detail.commerce.paidOrders}</dd>
            </div>
            <div>
              <dt className="td-meta">Pending</dt>
              <dd className="adm-figure">{detail.commerce.pendingOrders}</dd>
            </div>
            <div>
              <dt className="td-meta">Refunded</dt>
              <dd className="adm-figure">{detail.commerce.refundedOrders}</dd>
            </div>
          </dl>
        </section>
      </div>

      <OrganizationPlanControls
        billing={detail.billing}
        canManage={detail.canManageCommission}
      />

      <OrganizationCommissionControls
        billing={detail.billing}
        canManage={detail.canManageCommission}
      />

      <OrganizationVideoAllowanceControls detail={detail} />

      <OrganizationAccessControls
        canManage={detail.canManageCommission}
        organizationId={organization.id}
      />

      <div className="adm-grid">
        <section className="adm-card" aria-labelledby="org-people">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">People</span>
              <h2 id="org-people">Members + operators</h2>
            </div>
            <Chip kind="metric" value={detail.people.length}>
              people
            </Chip>
          </header>
          {detail.people.length === 0 ? (
            <p className="adm-quiet adm-empty">
              No active organization members.
            </p>
          ) : (
            <ul className="adm-list">
              {detail.people.slice(0, 12).map((person) => (
                <li key={person.id}>
                  <span className="adm-person">
                    <Avatar
                      decorative
                      name={person.displayName}
                      size="sm"
                      src={person.avatarUrl ?? undefined}
                    />
                    <span className="adm-row-main">
                      <span>{person.displayName}</span>
                      <span className="td-meta">
                        @{person.handle} · {person.roles.join(", ")}
                      </span>
                    </span>
                  </span>
                  <span className="adm-figure" title="Duna Rating">
                    {person.rating.display.toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="adm-card" aria-labelledby="org-venues">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">Facilities</span>
              <h2 id="org-venues">Venues + courts</h2>
            </div>
            <Chip kind="metric" value={detail.venues.length}>
              venues
            </Chip>
          </header>
          {detail.venues.length === 0 ? (
            <p className="adm-quiet adm-empty">No connected venues.</p>
          ) : (
            <ul className="adm-list">
              {detail.venues.map((venue) => (
                <li key={venue.id}>
                  <span className="adm-row-main">
                    <span>{venue.name}</span>
                    <span className="td-meta">
                      {venue.city}, {venue.region} · {venue.timezone}
                    </span>
                  </span>
                  <Chip
                    kind="status"
                    tone={venue.openNow ? "positive" : "neutral"}
                  >
                    {venue.courtCount} courts
                  </Chip>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="adm-card" aria-labelledby="org-events">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Upcoming activity</span>
            <h2 id="org-events">Events + sessions</h2>
          </div>
          <Chip kind="metric" value={upcomingEvents.length}>
            upcoming
          </Chip>
        </header>
        {upcomingEvents.length === 0 ? (
          <p className="adm-quiet adm-empty">No upcoming connected activity.</p>
        ) : (
          <ul className="adm-list">
            {upcomingEvents.map((event) => (
              <li key={event.id}>
                <a
                  className="adm-person"
                  href={`${consumerOrigin}/events/${event.slug}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  <time className="adm-figure" dateTime={event.startsAt}>
                    {dayMonth.format(new Date(event.startsAt))}
                  </time>
                  <span className="adm-row-main">
                    <span>{event.title}</span>
                    <span className="td-meta">
                      {event.venueName} · {event.spotsRemaining} spots left
                    </span>
                  </span>
                </a>
                <Chip kind="status" tone={event.live ? "live" : "neutral"}>
                  {event.live ? "Live" : event.kind}
                </Chip>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="adm-card" aria-labelledby="org-audit">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Organization audit</span>
            <h2 id="org-audit">Recent activity</h2>
          </div>
          <Chip kind="metric" value={detail.audit.length}>
            events
          </Chip>
        </header>
        {detail.audit.length === 0 ? (
          <p className="adm-quiet adm-empty">
            No organization-scoped audit events.
          </p>
        ) : (
          <ul className="adm-list">
            {detail.audit.slice(0, 12).map((event) => (
              <li key={event.id}>
                <span className="adm-row-main">
                  <span className="adm-mono">{event.action}</span>
                  <span className="td-meta">
                    {event.actorName} · {event.entity}
                  </span>
                  {event.reason ? <span>{event.reason}</span> : null}
                </span>
                <time className="td-meta" dateTime={event.occurredAt}>
                  {dateTime.format(new Date(event.occurredAt))}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
