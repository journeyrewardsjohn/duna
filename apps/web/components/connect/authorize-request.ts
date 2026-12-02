/**
 * Duna Connect authorize request (`GET /connect/authorize`): its parameters
 * checked before anything else happens. Pure, so the rules are tested
 * without a server. Whether `redirect_uri` belongs to the organization is
 * decided afterwards, against the organization's list, on the server.
 */
export interface AuthorizeParams {
  readonly organization: string;
  readonly redirectUri: string;
  readonly state: string;
  readonly codeChallenge: string;
  readonly screenHint?: "sign-in" | "sign-up";
}

export type AuthorizeProblem =
  "missing-parameter" | "malformed-parameter" | "unsupported-method";

export type AuthorizeParse =
  | { readonly ok: true; readonly params: AuthorizeParams }
  | {
      readonly ok: false;
      readonly problem: AuthorizeProblem;
      readonly parameter: string;
      /** The organization slug, when it was given well-formed (for theming). */
      readonly organization?: string;
    };

type Query = Readonly<Record<string, string | readonly string[] | undefined>>;

/** A club's address name. Duna ends them in letters and digits of either case. */
const SLUG = /^[A-Za-z0-9-]{1,64}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
/** Printable ASCII, 1–512 characters: echoed back to the site exactly. */
const STATE = /^[!-~]{1,512}$/;

export const AUTHORIZE_PATH = "/connect/authorize";

export function parseAuthorizeParams(query: Query): AuthorizeParse {
  const one = (name: string): string | undefined | null => {
    const value = query[name];
    if (value === undefined) return undefined;
    return typeof value === "string" ? value : null; // repeated: refused
  };
  const organizationRaw = one("organization");
  const organization =
    typeof organizationRaw === "string" && SLUG.test(organizationRaw)
      ? organizationRaw
      : undefined;
  const refuse = (
    problem: AuthorizeProblem,
    parameter: string,
  ): AuthorizeParse => ({
    ok: false,
    problem,
    parameter,
    ...(organization ? { organization } : {}),
  });
  const required = [
    "organization",
    "redirect_uri",
    "state",
    "code_challenge",
    "code_challenge_method",
  ] as const;
  for (const name of required) {
    const value = one(name);
    if (value === undefined || value === "") {
      return refuse("missing-parameter", name);
    }
    if (value === null) return refuse("malformed-parameter", name);
  }
  if (!organization) return refuse("malformed-parameter", "organization");
  const redirectUri = one("redirect_uri") as string;
  if (redirectUri.length > 2048) {
    return refuse("malformed-parameter", "redirect_uri");
  }
  const state = one("state") as string;
  if (!STATE.test(state)) return refuse("malformed-parameter", "state");
  const codeChallenge = one("code_challenge") as string;
  if (!CHALLENGE.test(codeChallenge)) {
    return refuse("malformed-parameter", "code_challenge");
  }
  if (one("code_challenge_method") !== "S256") {
    return refuse("unsupported-method", "code_challenge_method");
  }
  const responseType = one("response_type");
  if (responseType !== undefined && responseType !== "code") {
    return refuse("malformed-parameter", "response_type");
  }
  const hint = one("screen_hint");
  if (hint !== undefined && hint !== "sign-in" && hint !== "sign-up") {
    return refuse("malformed-parameter", "screen_hint");
  }
  return {
    ok: true,
    params: {
      organization,
      redirectUri,
      state,
      codeChallenge,
      ...(hint ? { screenHint: hint } : {}),
    },
  };
}

/** This request as a relative path on duna.coach (to come back after sign-in). */
export function authorizePath(params: AuthorizeParams): string {
  const search = new URLSearchParams({
    organization: params.organization,
    redirect_uri: params.redirectUri,
    state: params.state,
    code_challenge: params.codeChallenge,
    code_challenge_method: "S256",
  });
  if (params.screenHint) search.set("screen_hint", params.screenHint);
  return `${AUTHORIZE_PATH}?${search.toString()}`;
}

/** The hidden fields that carry the request into the Continue / Cancel forms. */
export function authorizeFields(
  params: AuthorizeParams,
): readonly (readonly [string, string])[] {
  return [
    ["organization", params.organization],
    ["redirect_uri", params.redirectUri],
    ["state", params.state],
    ["code_challenge", params.codeChallenge],
    ["code_challenge_method", "S256"],
  ];
}

/** Form data back into a query (single values only). */
export function queryFromForm(form: FormData): Query {
  const query: Record<string, string> = {};
  for (const name of [
    "organization",
    "redirect_uri",
    "state",
    "code_challenge",
    "code_challenge_method",
  ]) {
    const values = form.getAll(name);
    if (values.length === 1 && typeof values[0] === "string") {
      query[name] = values[0];
    }
  }
  return query;
}
