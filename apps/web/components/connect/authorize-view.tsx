import type { HostedClub } from "./club-context";
import { HostedFrame } from "./hosted-frame";
import { authorizeFields, type AuthorizeParams } from "./authorize-request";
import type { AuthorizeProblem } from "./authorize-server";

export const AUTHORIZE_ERROR_PATH = "/connect/error";

export const AUTHORIZE_PROBLEMS: readonly AuthorizeProblem[] = [
  "missing-parameter",
  "malformed-parameter",
  "unsupported-method",
  "unknown-organization",
  "unregistered-redirect",
  "invalid-redirect",
  "not-available",
  "too-many-requests",
];

const problemWords: Record<
  AuthorizeProblem,
  { readonly title: string; readonly lead: string }
> = {
  "missing-parameter": {
    title: "This sign-in link is incomplete",
    lead: "The website that sent you here left something out. Go back and try again; if it keeps happening, tell the club.",
  },
  "malformed-parameter": {
    title: "This sign-in link isn't right",
    lead: "The website that sent you here sent something Duna can't read. Go back and try again; if it keeps happening, tell the club.",
  },
  "unsupported-method": {
    title: "This sign-in link isn't right",
    lead: "The website that sent you here asked for a kind of sign-in Duna doesn't offer. Tell the club.",
  },
  "unknown-organization": {
    title: "We couldn't find this club",
    lead: "The link names a club that isn't on Duna. Check with the club that sent you.",
  },
  "unregistered-redirect": {
    title: "This website isn't set up for Duna sign-in",
    lead: "For your safety, Duna only signs you in to websites the club has listed. Nothing was shared.",
  },
  "invalid-redirect": {
    title: "This website isn't set up for Duna sign-in",
    lead: "For your safety, Duna only signs you in to websites the club has listed. Nothing was shared.",
  },
  "not-available": {
    title: "Club website sign-in isn't available yet",
    lead: "Duna can't sign you in to a club's website right now. Nothing was shared.",
  },
  "too-many-requests": {
    title: "Too many tries",
    lead: "Wait a minute, then go back to the club's website and try again.",
  },
};

export function AuthorizeError({
  problem,
  club,
}: {
  readonly problem: AuthorizeProblem;
  readonly club?: HostedClub;
}) {
  const words = problemWords[problem];
  return (
    <HostedFrame club={club}>
      <h1 className="hosted__title">{words.title}</h1>
      <p className="hosted__lead">{words.lead}</p>
      <p className="hosted__error">Reason: {problem}</p>
    </HostedFrame>
  );
}

/**
 * "Continue to <club>'s website <host> as <name>": the one question before
 * Duna hands the club's site a sign-in code. Both buttons are forms posting
 * server actions, which check the whole request again.
 */
export function AuthorizeConfirm({
  club,
  params,
  host,
  personName,
  continueAction,
  cancelAction,
}: {
  readonly club: HostedClub;
  readonly params: AuthorizeParams;
  readonly host: string;
  readonly personName: string;
  readonly continueAction: (form: FormData) => Promise<void>;
  readonly cancelAction: (form: FormData) => Promise<void>;
}) {
  const fields = authorizeFields(params).map(([name, value]) => (
    <input key={name} name={name} type="hidden" value={value} />
  ));
  return (
    <HostedFrame club={club}>
      <h1 className="hosted__title">Continue to {club.view.name}</h1>
      <p className="hosted__lead">
        Continue to {club.view.name}&apos;s website <strong>{host}</strong> as{" "}
        <strong>{personName}</strong>. The club&apos;s site will see your name
        and email, and your bookings, credits and membership at {club.view.name}
        . Nothing from other clubs is shared.
      </p>
      <div className="hosted__actions">
        <form action={continueAction}>
          {fields}
          <button className="hosted__primary" type="submit">
            Continue
          </button>
        </form>
        <form action={cancelAction}>
          {fields}
          <button className="hosted__secondary" type="submit">
            Cancel
          </button>
        </form>
      </div>
    </HostedFrame>
  );
}
