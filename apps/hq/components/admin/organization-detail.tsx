import type { AdminOrganizationDetail } from "@duna/api";
import { Chip } from "@duna/ui/tideline";
import { OrganizationAccessControls } from "./organization-access";
import { OrganizationCommissionControls } from "./organization-commission";
import { OrganizationPlanControls } from "./organization-plan";
import { OrganizationVideoAllowanceControls } from "./organization-video-allowance";
import { OrganizationWebsiteConnect } from "./organization-website-connect";
import { OrganizationWebsitePlan } from "./organization-website-plan";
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
  return (
    <div className="adm-stack">
      <section className="adm-grid">
        {detail.metrics.map((metric) => {
          return (
            <article key={metric.label}>
              <small>{metric.label}</small>
              <span className="td-num">{metric.value}</span>
              <p>{metric.change ?? "Connected value"}</p>
            </article>
          );
        })}
      </section>

      <section className="adm-grid">
        <section className="adm-card">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">Operational readiness</span>
              <h2>Account controls</h2>
            </div>
          </header>
          <div>
            <article>
              <span>
                <strong>Money movement</strong>
              </span>
              <Chip tone={toneForStatus(organization.stripeStatus)}>
                {organization.stripeStatus}
              </Chip>
            </article>
            <article>
              <span>
                <strong>Staff coverage</strong>
              </span>
              <Chip tone={staff.length > 0 ? "positive" : "warning"}>
                {staff.length} team members
              </Chip>
            </article>
            <article>
              <span>
                <strong>Bookable footprint</strong>
              </span>
              <Chip tone={detail.venues.length > 0 ? "positive" : "warning"}>
                {detail.venues.length} venues
              </Chip>
            </article>
          </div>
        </section>

        <section className="adm-card">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">Connected commerce</span>
              <h2>Order health</h2>
            </div>
          </header>
          <strong>
            {formatMoney.format(detail.commerce.grossVolumeMinor / 100)}
          </strong>
          <span>Gross paid volume</span>
          <dl>
            <div>
              <dt>Paid</dt>
              <dd>{detail.commerce.paidOrders}</dd>
            </div>
            <div>
              <dt>Pending</dt>
              <dd>{detail.commerce.pendingOrders}</dd>
            </div>
            <div>
              <dt>Refunded</dt>
              <dd>{detail.commerce.refundedOrders}</dd>
            </div>
          </dl>
        </section>
      </section>

      <OrganizationPlanControls
        billing={detail.billing}
        canManage={detail.canManageCommission}
      />

      <OrganizationWebsitePlan
        canManage={detail.canManageCommission}
        organizationId={organization.id}
        website={detail.billing.website}
      />

      <OrganizationWebsiteConnect
        canManage={detail.canManageCommission}
        organizationId={organization.id}
        organizationSlug={organization.slug}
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

      <section className="adm-grid">
        <section className="adm-card">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">People</span>
              <h2>Members + operators</h2>
            </div>
            <Chip>{detail.people.length}</Chip>
          </header>
          <div>
            {detail.people.slice(0, 12).map((person) => (
              <article key={person.id}>
                <span>
                  {person.avatarUrl ? (
                    <img alt="" src={person.avatarUrl} />
                  ) : (
                    person.initials
                  )}
                </span>
                <div>
                  <strong>{person.displayName}</strong>
                  <small>
                    @{person.handle} · {person.roles.join(", ")}
                  </small>
                </div>
                <span>{person.rating.display.toFixed(2)}</span>
              </article>
            ))}
            {detail.people.length === 0 && (
              <p className="adm-quiet adm-empty">
                No active organization members.
              </p>
            )}
          </div>
        </section>

        <section className="adm-card">
          <header className="adm-card__head">
            <div>
              <span className="td-meta">Facilities</span>
              <h2>Venues + courts</h2>
            </div>
            <Chip>{detail.venues.length}</Chip>
          </header>
          <div>
            {detail.venues.map((venue) => (
              <article key={venue.id}>
                <span></span>
                <div>
                  <strong>{venue.name}</strong>
                  <small>
                    {venue.city}, {venue.region} · {venue.timezone}
                  </small>
                </div>
                <Chip tone={venue.openNow ? "positive" : "neutral"}>
                  {venue.courtCount} courts
                </Chip>
              </article>
            ))}
            {detail.venues.length === 0 && (
              <p className="adm-quiet adm-empty">No connected venues.</p>
            )}
          </div>
        </section>
      </section>

      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Upcoming activity</span>
            <h2>Events + sessions</h2>
          </div>
          <Chip>{upcomingEvents.length}</Chip>
        </header>
        <div>
          {upcomingEvents.map((event) => (
            <a
              href={`${consumerOrigin}/events/${event.slug}`}
              key={event.id}
              rel="noreferrer"
              target="_blank"
            >
              <time dateTime={event.startsAt}>
                {new Intl.DateTimeFormat("en-US", {
                  month: "short",
                  day: "numeric",
                }).format(new Date(event.startsAt))}
              </time>
              <div>
                <strong>{event.title}</strong>
                <small>
                  {event.venueName} · {event.spotsRemaining} spots remaining
                </small>
              </div>
              <Chip tone={event.live ? "positive" : "neutral"}>
                {event.live ? "live" : event.kind}
              </Chip>
            </a>
          ))}
          {upcomingEvents.length === 0 && (
            <p className="adm-quiet adm-empty">
              No upcoming connected activity.
            </p>
          )}
        </div>
      </section>

      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Organization audit</span>
            <h2>Recent control-plane activity</h2>
          </div>
          <Chip>{detail.audit.length}</Chip>
        </header>
        <div>
          {detail.audit.slice(0, 12).map((event) => (
            <article key={event.id}>
              <div>
                <strong>{event.action}</strong>
                <small>
                  {event.actorName} · {event.entity}
                </small>
              </div>
              <p>{event.reason}</p>
              <time dateTime={event.occurredAt}>
                {new Intl.DateTimeFormat("en-US", {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(event.occurredAt))}
              </time>
            </article>
          ))}
          {detail.audit.length === 0 && (
            <p className="adm-quiet adm-empty">
              No organization-scoped audit events.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
