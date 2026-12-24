# Duna MCP server

Duna exposes a Model Context Protocol server for beach-volleyball discovery,
players, rankings, booking entry points, and audited data repair.

## Connection

- Production endpoint: `https://duna.coach/api/mcp`
- Transport: Streamable HTTP
- MCP protocol: `2025-06-18`
- Requests: JSON-RPC 2.0 over `POST`
- Server-to-client SSE: not enabled; `GET` returns `405`
- Authentication: public tools need none. Player/admin tools use a WorkOS
  access token as `Authorization: Bearer <token>`.

The server validates browser `Origin`, caps request bodies, returns
`MCP-Protocol-Version`, and does not create server-side sessions.

### Initialize

```http
POST /api/mcp
Content-Type: application/json

{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"duna-agent","version":"1.0.0"}}}
```

Send `notifications/initialized`, then use `tools/list` and `tools/call`.

### Tool call

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "search_players",
    "arguments": { "query": "Kelly", "limit": 10 }
  }
}
```

Successful calls return both text content and `structuredContent`. Domain or
validation failures are tool results with `isError: true`; malformed JSON-RPC
requests use JSON-RPC errors.

## Public tools

| Tool                     | Result                                                       |
| ------------------------ | ------------------------------------------------------------ |
| `search_events`          | Filtered public events and canonical registration URLs       |
| `get_event`              | One public event with schedule and eligibility context       |
| `search_players`         | Public player identities and Duna Rating context             |
| `get_player`             | Public profile, match/rating history, sources, and claim URL |
| `get_world_rankings`     | Official or Duna top 200, by men/women                       |
| `get_rating_methodology` | How the Duna Rating works, plus the audited backtest         |
| `find_coaches`           | Public coach options                                         |
| `get_coach`              | One coach profile                                            |
| `find_booking_options`   | Events, lessons, venues, and action URLs                     |

Discovery tools never book, purchase, register, accept a waiver, or move money.
They return canonical Duna actions so the user can review price, eligibility,
policies, and checkout.

## Authenticated player tool

`report_match_issue` is available to an authenticated participant. It opens an
accuracy review and holds the match out of ratings. The underlying API rejects
reports from non-participants. Agents should supply and reuse an
`idempotencyKey` UUID when retrying the same report.

## Club website tools

Shown to a club's owners and managers. A club's own assistant (Claude,
ChatGPT, Cursor) can change the club's bespoke website with them, held to the
same rules as Duna's own editor. None of them publishes: every answer about a
change carries `reviewUrl`, where an owner looks at the preview and puts it
live.

| Tool                          | Result                                                                  |
| ----------------------------- | ----------------------------------------------------------------------- |
| `list_websites`               | The club's sites, live version and open changes                         |
| `get_website`                 | Pages (and which Duna runs), changes, versions, approved websites       |
| `list_website_files`          | Files with who may edit them, the rules and the guides                  |
| `read_website_file`           | One file's text                                                         |
| `propose_website_change`      | Sends files as a change with a private preview. No credits              |
| `ask_duna_for_website_change` | Duna's editor makes the change from words. Uses the club's credits      |
| `get_website_change`          | Status, conversation, checks and preview; poll it until it stops moving |
| `update_website_change`       | Moves an out-of-date change onto the live site                          |

The usual loop: `list_websites`, `list_website_files` (read the rules and
guides), `read_website_file`, `propose_website_change`, then
`get_website_change` until it is `ready-for-review`. A refusal says which file
and rule; nothing was saved, so fix it and send again. Pictures come from an
approved website (`imageAddress`) or a file a person attached in HQ
(`attachmentId`). Which websites are approved is decided in HQ only. A request
is at most 256 KB, so send large changes in parts with `changeId`.

## Super-admin repair tools

| Tool                             | Safety boundary                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| `list_data_issues`               | Read-only queues for mappings, matches, disputes, and claims                         |
| `inspect_player_identity`        | Read-only canonical/source candidate inspection                                      |
| `resolve_player_identity`        | Requires ≥0.98 confidence, at least one evidence URL, exact IDs, and an audit reason |
| `review_profile_claim`           | Professional approval requires official-profile attestation or a matched ID check    |
| `request_profile_claim_id_check` | Super Admin; asks the player for a Stripe ID check (in-app and push), never a junior |
| `review_match_issue`             | Audited decision followed by rating replay                                           |
| `run_rating_backtest`            | Persists a new audited walk-forward run; does not promote a model                    |
| `find_matches`                   | Read-only: matches by id or player name, with scores and correction state            |
| `preview_match_result_edit`      | Read-only: each participant's Duna Rating now and after a proposed edit or void      |
| `edit_match_result`              | Super Admin; confirm with the person first. Audited before/after, replay, notices    |
| `void_match_result`              | Super Admin; confirm with the person first. The match leaves every record; replay    |
| `connect_website`                | Points a club at its bespoke site's code and hosting; again after a push by hand     |

`edit_match_result` and `void_match_result` are destructive (risk tier
`confirm-always`): an agent previews the effect, shows it, and calls them only
after a person confirms. Reuse the same `idempotencyKey` when retrying. A Duna
Live tournament match is corrected through the event's own corrections, so its
bracket stays consistent. The method is described in
[`product/duna-rating.md`](product/duna-rating.md).

The server derives admin authority from the WorkOS actor attached to the bearer
token. A client cannot unlock admin tools by declaring a role in tool arguments.

## Recommended Duna AI repair loop

1. Call `list_data_issues` and choose one bounded issue.
2. Use `inspect_player_identity` plus public player/source pages.
3. Compare stable source IDs, official URLs, partners, dates, and match history.
4. If evidence is ambiguous, stop and leave the issue queued.
5. If the identity is exact, call `resolve_player_identity` with the source URLs
   and a concise evidence reason.
6. Re-read the issue and public player page to verify the result.
7. If the correction changes approved evidence, run or request the appropriate
   rating replay/backtest; never hand-edit rating rows.

## Deployment configuration

No MCP-specific secret is required. WorkOS bearer verification uses the same
production identity configuration as the typed API. Optional
`DUNA_MCP_ALLOWED_ORIGINS` is a comma-separated allowlist for additional browser
origins. `NEXT_PUBLIC_WEB_URL` or `NEXT_PUBLIC_DUNA_WEB_URL` controls canonical
action URLs.

The MCP endpoint depends on the same Neon migration state as Duna Web. Apply
database migrations before deploying code that reads new rating backtest
tables.
