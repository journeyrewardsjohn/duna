# Duna Connect: members on a club's own website

Status: implemented 1 December 2026 (branch `codex/connect-20261201`).
Owner direction: 1 December 2026. Implements the "Central Duna sign-in with a
verified redirect/token exchange" line of
[`duna-hq-sites-and-relationships-20261104.md`](duna-hq-sites-and-relationships-20261104.md).

A club has two ways to bring its members from its own website into Duna:

1. **The member link** — one link, no code. It takes a member through Duna
   sign-in into the club's space on duna.coach.
2. **Sign in with Duna (Connect)** — the member signs in on Duna and comes
   back to the club's website signed in. The club site's server then calls
   Duna for that member's wallet, membership, schedule, bookings and credit
   purchases at that club, and nothing else.

The few pages a member sees on duna.coach in between carry the club's own
look (see "Club-themed hosted steps").

---

## For a club owner

### The member link

Put this link on any page of your website (a "Members" button, a menu item):

```
https://duna.coach/clubs/<your-club>/member
```

`<your-club>` is your club's address on Duna (the part after `/clubs/` on your
Duna club page; HQ → Settings → Website sign-in shows the exact link). Add
`?to=` to open a different page:

| `to`       | Opens                                                |
| ---------- | ---------------------------------------------------- |
| (none)     | `wallet`: the member's card and credits at your club |
| `wallet`   | the member's card and credits at your club           |
| `plans`    | the member's plans (`/app/play`)                     |
| `messages` | the member's conversation with your club             |
| `join`     | your club page's join section                        |
| `book`     | your club page's training section                    |

A member who is signed out signs in first and lands on that page; someone
who is not yet a member lands on your club page's join section. Anything
else in `to` opens the wallet.

### Sign in with Duna on your website

1. In HQ, open **Settings → Website sign-in** (owners and managers).
2. Add your website's address exactly as the browser shows it, for example
   `https://beachelite.org`. Only `https` is accepted (your developer may add
   `http://localhost:<port>` while testing). Up to ten addresses; no
   wildcards; a Duna address is refused.
3. Give your website developer the section below.

Removing an address signs every member out of that website at once.
Members see the websites they are signed in to in their own Duna
**Settings → Club websites** and can sign out of any of them.

---

## For the developer of a club's website

Connect is OAuth 2.0 authorization code with PKCE (S256), with Duna as the
authorization server. There is no client secret: your origin, listed by the
club in HQ, is what Duna trusts, and every call is made from your **server**.

### 1. Send the member to Duna

```
GET https://duna.coach/connect/authorize
  ?organization=<club slug>
  &redirect_uri=<your callback URL>
  &state=<random, 1–512 printable ASCII>
  &code_challenge=<BASE64URL(SHA-256(code_verifier)), 43 chars>
  &code_challenge_method=S256
  [&screen_hint=sign-in|sign-up]
```

- `redirect_uri` must be on an origin the club listed: the scheme, host and
  port must match exactly (`https://beachelite.org/auth/duna/callback` for
  `https://beachelite.org`). It may carry its own path and query; it may not
  carry a fragment or user info.
- `code_verifier`: 43–128 characters of `A–Z a–z 0–9 - . _ ~`. Keep it in your
  server session with `state`.
- A missing or malformed parameter, an unknown club or an unlisted
  `redirect_uri` shows an error page on duna.coach; Duna never sends the
  browser to an address it has not validated.

Duna signs the member in if needed (`screen_hint=sign-up` opens account
creation), then asks once: "Continue to <club>'s website <host> as <name>".
The answer is remembered for that member, club and website until they or
the club revoke it; a remembered member is redirected straight back with a
code (no question). Then:

- **Continue** → `303` to `redirect_uri?code=<code>&state=<state>`
- **Cancel** → `redirect_uri?error=access_denied&state=<state>`

Check `state` matches what you stored before doing anything else. The code
is single use and expires 60 seconds after it is issued.

### 2. Exchange the code (server to server)

```http
POST https://duna.coach/api/connect/token
Content-Type: application/json

{
  "grant_type": "authorization_code",
  "code": "<code>",
  "code_verifier": "<code_verifier>",
  "redirect_uri": "<exactly the redirect_uri you sent>"
}
```

```json
200 OK  (cache-control: no-store)
{
  "accessToken": "<JWT, about 10 minutes>",
  "expiresAt": "2026-12-01T12:10:00.000Z",
  "refreshToken": "<opaque>",
  "user": { "id": "<uuid>", "email": "…", "firstName": "…", "lastName": "…" },
  "organization": { "id": "<uuid>", "slug": "<club slug>", "name": "<club name>" }
}
```

`email`, `firstName` and `lastName` may be `null`. Store the tokens in your
server session only (never in the browser, a URL or a log).

### 3. Refresh

Before `expiresAt`, exchange the refresh token. Every refresh returns a NEW
refresh token; the old one stops working. Presenting a refresh token that was
already used ends the whole session (treat it as theft), so never retry a
refresh with a token you already sent successfully.

```json
POST /api/connect/token
{ "grant_type": "refresh_token", "refresh_token": "<refreshToken>" }
```

Same response shape. A session that is not refreshed for 30 days expires.

### 4. Sign out

```json
POST https://duna.coach/api/connect/revoke
Content-Type: application/json

{ "refresh_token": "<refreshToken>" }
→ 200 { "revoked": true }
```

It answers the same for unknown tokens. Revoking also forgets the member's
"Continue" for your site, so the next sign-in asks again.

### Errors

The token and revoke endpoints answer JSON with `cache-control: no-store`:

| Status | `error`                   | When                                                                                                                                                      |
| ------ | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_request`         | Not `application/json`, not an object, or a required field is missing                                                                                     |
| 400    | `unsupported_grant_type`  | `grant_type` is not `authorization_code` or `refresh_token`                                                                                               |
| 400    | `invalid_grant`           | Code unknown, used, expired, for another `redirect_uri` or verifier; refresh token unknown, reused, revoked or idle-expired; the club removed your origin |
| 429    | `slow_down`               | Too many requests from your server; back off                                                                                                              |
| 503    | `temporarily_unavailable` | Connect is not configured in this environment                                                                                                             |
| 500    | `server_error`            | Duna failed; `error_description` has a reference for support                                                                                              |

Every error carries `error_description` in words. There are no CORS headers:
these endpoints are not callable from a browser.

### 5. Call Duna for the member

Send the access token to the typed API from your server:

```
POST https://duna.coach/api/trpc/<procedure>     (mutations)
GET  https://duna.coach/api/trpc/<procedure>?input=…   (queries)
Authorization: Bearer <accessToken>
```

The token works for the member, at the club it was issued for, from your
site, and only for these procedures. Everything else answers `FORBIDDEN`.

| Procedure                            | What it does for the member at this club                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `public.*` (queries)                 | Public club data (run without the member)                                                             |
| `player.siteProfile`                 | Their name and email; household members' names, initials, relationship, role, verified flag, age band |
| `player.organizationWallets`         | Credits and membership (only this club's)                                                             |
| `player.familyWallets`               | Juniors' credits (only this club's)                                                                   |
| `player.catalogOfferEligibility`     | Whether an offering is included / bookable                                                            |
| `player.startCatalogCheckout`        | Buy (card, credits, cash); card pages return to your site                                             |
| `player.catalogCheckoutStatus`       | The outcome of a purchase made at this club                                                           |
| `player.bookCatalogSessions`         | Book sessions with credits                                                                            |
| `player.clubProfiles.mine`           | Which of the family has a player page here, and whether it is on the website (only this club's)       |
| `player.catalogSessionBookings`      | Their schedule (only this club's sessions), each row with its `soloPrivateOffer` when one applies     |
| `player.cancelCatalogSessionBooking` | Cancel one of their bookings here                                                                     |
| `player.answerSoloPrivateOffer`      | Answer "run it as a private lesson?" for one of their bookings here (accept or decline)               |
| `player.transferFamilyCredits`       | Move credits to a junior's wallet here                                                                |

An input that names another club's offering, session, order, booking or
wallet answers `NOT_FOUND`. For `player.startCatalogCheckout`, `successUrl`
and `cancelUrl` must both be on your listed origin (exact scheme, host and
port) or the call answers `BAD_REQUEST`.

---

## Club-themed hosted steps

These pages on duna.coach carry the club's theme (its logo or name in its
heading face, its colour, its ground and ink when they read at WCAG 4.5:1)
with no Duna site navigation, one quiet "Secured by Duna", and a "Back to
<site>" link:

- `/sign-in` and `/sign-up` when `returnTo` is a club's member link or a valid
  Connect request;
- the Connect confirmation ("Continue to <club>");
- the Connect error pages for a known club (without a "Back to" link when the
  website was not one the club listed).

The club is read from the request itself (the member link's slug, or the
authorize request's `organization`); theming adds no parameter. The "Back to"
link is only ever an origin the club listed and the request was validated
against (for the member link, the club's first listed website).

**Not club-themed:** the WorkOS-hosted sign-in screen in between (email,
password, passkeys, social sign-in). AuthKit's hosted page is styled once for
Duna and cannot vary per club. Club-branded sign-in itself would mean
Duna-hosted sign-in forms on WorkOS's headless User Management API
(password, magic code, OAuth start and callback rendered by Duna, with Duna
owning rate limits, bot protection and MFA prompts). That is a separate
follow-up and is not built.

What a club fills in, in HQ Club setup → Identity, for these pages to match
its own website: the brand display name, a logo (https image), the primary
colour, the canvas and ink colours (readable together), the heading font with
"font licence confirmed" ticked, and a safe fallback font. Without a logo the
club's name is shown in the heading face; without a published theme the
pages show the club's name on Duna's own look.

---

## Security model

- **Where codes go.** A code is only ever sent to a `redirect_uri` whose
  parsed origin exactly equals one the club listed (no prefix, substring or
  wildcard matching; no user info, fragments, backslashes, trailing-dot hosts
  or Duna hosts). Everything is validated before any redirect off duna.coach.
  Continue and Cancel are server actions (same-origin only) that validate
  again. `returnTo` on sign-in is a path on duna.coach only.
- **Codes.** 32 random bytes; only a SHA-256 hash is stored; consumed by one
  conditional `UPDATE` (single use even under races); 60 seconds; bound to the
  person, club, origin, exact `redirect_uri` and the PKCE challenge, compared
  in constant time.
- **Refresh tokens.** 32 random bytes, hashed at rest, rotated on every use;
  reuse revokes the session and the remembered approval; 30-day idle expiry.
  One exception keeps real members signed in: a token presented again within
  20 seconds of its rotation (two tabs or two page loads refreshing at once)
  is refused with `invalid_grant` but does not end the session. Keep the
  tokens from the request that succeeded and ignore the one that failed.
- **Access tokens.** HS256 JWTs signed with a Connect-only key, with issuer
  `https://duna.coach/connect`, audience `duna-api:club-site` and type
  `duna-site-access`, carrying the person, club, origin and session. A WorkOS
  token can never pass as one and one never reaches the WorkOS path. Each call
  also checks the session is live (not revoked, not idle, origin still listed).
- **What a token can reach.** Only `/api/trpc` accepts it; MCP, Ask Duna,
  uploads, messaging, HQ and the mobile auth routes treat it as anonymous.
  The actor holds only the player (and guardian) role, with the club fixed to
  the token's. One middleware (`packages/api/src/auth.ts`, list in
  `packages/api/src/services/connect/site-gate.ts`) refuses every procedure
  not on the list, checks inputs against the club before the procedure runs
  and filters lists after it.
- **Revocation.** The member (Settings → Club websites), the site (revoke
  endpoint), refresh reuse, and the club (removing the origin, audited) all
  end sessions and forget the approval.
- **Logs** carry ids and outcomes only, never codes, tokens or verifiers.

Keys: `DUNA_CONNECT_TOKEN_SECRET`, or a key derived from
`WORKOS_COOKIE_PASSWORD` when it is not set (see
[`../ENVIRONMENT_VARIABLES.md`](../ENVIRONMENT_VARIABLES.md)).

## What is not built

- `player.dashboard` is not on the list: it returns bookings at every club and
  narrowing it touches the shared dashboard. A site reads the schedule from
  `player.catalogSessionBookings`.
- `player.settings` is not on the list; `player.siteProfile` is the narrow
  read made for a club site.
- Club-branded sign-in itself (above).
