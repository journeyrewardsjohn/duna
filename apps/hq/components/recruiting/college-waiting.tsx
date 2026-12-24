import type { RecruitingAccount } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { Button, Icon, Surface } from "@duna/ui/tideline";

/** Where a college's confirmation stands, and what it can do meanwhile. */
export function CollegeWaiting({
  account,
}: {
  readonly account: RecruitingAccount;
}) {
  const declined = account.status === "declined";
  const steps = [
    {
      label: `You chose ${account.college?.name ?? "your college"}`,
      done: true,
    },
    {
      label: declined
        ? "Duna could not confirm that you coach there"
        : "A person at Duna confirms that you coach there",
      done: false,
    },
    { label: "Player pages open to your whole staff", done: false },
  ];
  return (
    <Surface
      as="section"
      aria-labelledby="recruit-waiting"
      className="recruit-waiting"
      variant="first-light"
    >
      <h2 className="recruit-waiting__title" id="recruit-waiting">
        {declined ? "We need a little more from you" : "Almost there"}
      </h2>
      <p className="recruit-waiting__lead">
        {declined
          ? (account.reviewNote ??
            "Add a link to your staff page so that we can confirm it.")
          : "Many players here are under 18, so a person checks every college before it sees a page. We confirm from your school email and your staff page."}
      </p>
      <ol className="recruit-waiting__steps">
        {steps.map((step) => (
          <li data-done={step.done || undefined} key={step.label}>
            <Icon name={step.done ? "check" : "clock"} size="sm" />
            {step.label}
          </li>
        ))}
      </ol>
      <div className="recruit-waiting__actions">
        <Button href={hqHref("recruitingAccount")} variant="primary">
          {declined ? "Update your account" : "See your account"}
        </Button>
        <Button href={hqHref("recruitingRules")} variant="secondary">
          Look up contact dates
        </Button>
      </div>
    </Surface>
  );
}
