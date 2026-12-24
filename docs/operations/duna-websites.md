# Club websites

Every club website on Duna is bespoke: its own design and code in the `duna-sites` repository, on the shared `@duna/site-kit`. There are no templates and no section editor. A club changes its site by asking, on Website in HQ or through its own assistant over [Duna's MCP](../MCP.md). The engine is `packages/api/src/services/website-workspace`.

## How a change works

1. An owner or manager says what should change, and can attach pictures, videos and documents. Duna may also read websites the club has approved, and no others.
2. The editor (an AI model with only the tools in `editor.ts`) writes files in a copy of the live version. The harness checks every file as it is written and the whole change before it is saved.
3. The change becomes one commit on a `site-change/…` branch, on top of what is live, and hosting builds a private preview. A build that fails goes back to the editor, twice at most.
4. The person looks at the preview, asks for more, or discards it.
5. An owner publishes. The live branch moves to exactly the previewed commit, hosting builds it for production, and HQ records a version once hosting says it is ready. Until then visitors keep the version before.
6. Any version can come back: undo takes back the latest publish, and restore brings back the club's files from an earlier one. Duna's own files stay as they are now.

A person's own assistant can read the site's files and send finished ones (`propose_website_change`). They pass the same checks. It can't publish; the answer carries a link to the change in HQ.

## Editing on the site itself

`https://club.duna.page/any-page?preview=code` shows that page in the change's newest finished version. The address bar follows the page. An owner or manager who presses **Sign in to edit** gets Ask Duna beside it; it knows which page is open. **Edit on the site** in HQ goes there too. Everything asked for is saved as a version; only an owner's **Publish** puts one live, and only the version on their screen.

- The code opens the preview and nothing else. Anyone who has the link can look, so **Get a new link** closes the old one. Once a change is published or discarded, its link shows the live site.
- Editing needs a sign-in in HQ. It lasts 12 hours in that tab, for that site, and the person's role is read again on every request.
- Each preview has an address of its own, `code.preview.duna.page`, so it never shares a sign-in with HQ or the live site. It only shows pages: booking, payment and sign-in don't work in it.
- The site's own part is in `@duna/site-kit` (`sessionProxy`). A site with an older kit opens its live page and ignores the code.

To set it up: add `*.preview.duna.page` as a domain of the HQ hosting project (the domain's DNS is with the same host), then set `DUNA_SITE_PREVIEW_HOST=preview.duna.page` on HQ and deploy. Without it, HQ hides **Edit on the site**.

## What can't be changed

`duna.site.json` in the site's folder says which files are the club's, which are Duna's, and what each page must keep using. It is read from the live version, never from the change. Locked on every site: packages and settings, server routes, sign-in, checkout, environment files and the file itself. Site code also can't call other services, store data on a visitor's device, add forms or scripts, load files from other websites, or hide Duna's notices. See `harness/manifest.ts` and `harness/policy.ts`. The site checks its manifest again when it builds.

Prices, events, spots, booking, accounts and payments come from Duna, so they change in HQ.

## Plan and credits

$200 a month per site includes hosting, a domain and 1,000 credits that expire each month. A round of work by Duna costs 25, charged when its preview is ready and never otherwise. Files sent by the club's own assistant use none and need no plan. Billing is confirmed by signed Stripe webhooks, not by the return URL. Running out of credits doesn't stop the site or bookings.

A super admin can comp a club on its page in HQ admin: its Duna plan at any level, and its website plan. A comped website plan covers every site the club has or gets, gives the same 1,000 credits each calendar month, and never asks for a card. A club that pays by card ends that plan first. Each comp needs a reason and is in the audit log.

## Connecting a site (Duna staff)

1. The club exists in Duna, and the site is in `duna-sites` with a valid `duna.site.json` on its live branch.
2. Its live branch is its own, such as `live/club`. Two sites on one branch block each other: publishing one moves the branch, and HQ then refuses to publish the other.
3. Its hosting project exists, builds from that branch, and serves its newest commit.
4. In HQ, open Duna Admin, then the club, and fill in **Connect a website**: name, address, repository, folder, live branch and hosting project ID. The `connect_website` MCP tool does the same with the club's slug.

**Pushing to a live branch by hand:** only while nothing is publishing (HQ says "Going live now"). Then deploy, and connect the website again. Until you do, HQ refuses to publish, so your work isn't overwritten. A push during a publish is the one case it can't protect (finding F39).

## Configuration

All on the HQ app. Each missing one shows as "not set up yet" on Website; the rest of the page still works.

| Variable                                               | For                                                                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `DUNA_SITES_GITHUB_TOKEN`                              | Reading and committing to `duna-sites`. A fine-grained token with Contents read and write on that repository only. |
| `DUNA_SITES_VERCEL_TOKEN`, `DUNA_SITES_VERCEL_TEAM_ID` | Previews, publishing and domains                                                                                   |
| `DUNA_SITE_PREVIEW_HOST`                               | Editing on the site itself: where previews are served, `preview.duna.page`                                         |
| `AI_GATEWAY_API_KEY`                                   | The editor; `DUNA_WEBSITE_MODEL` picks another model                                                               |
| `BLOB_READ_WRITE_TOKEN`                                | Attached files                                                                                                     |
| `FIRECRAWL_API_KEY`                                    | Reading approved websites                                                                                          |
| `STRIPE_WEBSITE_MONTHLY_PRICE_ID`                      | Optional; otherwise the $200 price is found or created                                                             |
| `CRON_SECRET`                                          | `/api/cron/websites`, which finishes work nobody is waiting for                                                    |

The web app needs the same `DUNA_SITES_*` values for the MCP tools.

## When something is stuck

Work is held by a lease; the cron picks up work whose lease ran out, three times at most. Then the change says it didn't finish, with nothing charged, or the publish says it didn't go live and the branch goes back. Logs: `website.change.failed` and `website.publish.failed`. The states are in [club websites](../state-machines/identity/website-provisioning.md), checked by `docs/state-machines/tla/WebsiteChange.tla`.
