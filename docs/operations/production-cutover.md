# Production cutover: WorkOS production, live Stripe, staging.duna.coach

Owner decision, 4 December 2026: duna.coach and hq.duna.coach move to the
WorkOS Production environment and the live Stripe account with Connect;
staging.duna.coach and staging-hq.duna.coach stay on WorkOS Staging and the
Stripe sandbox.

## Environment map

|               | Production                                                                | Staging                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web           | `duna.coach` (Vercel `duna-web`, Production)                              | `staging.duna.coach` (custom environment `staging`)                                                                                                                       |
| HQ            | `hq.duna.coach` (Vercel `duna-hq`, Production)                            | `staging-hq.duna.coach` (custom environment `staging`)                                                                                                                    |
| Deploys from  | `main`                                                                    | the `staging` branch                                                                                                                                                      |
| Database      | Neon `duna` / `duna-production`                                           | Neon `duna` / `duna-staging` (copied from production on 4 Dec 2026, before cutover)                                                                                       |
| WorkOS        | Production env, app "Duna Production" `client_01M91CX38CD3JXR9C8HXFH6B89` | Staging env, app "Duna HQ Default" `client_01KYZD6CFHPKW2C43JMF1GKQDN`                                                                                                    |
| Stripe        | live account `acct_1TyxUFEm0gOLDnIs`, live Connect                        | sandbox "Beach Elite Volleyball LLC sandbox" `acct_1TyxULIHZooZ8OZZ`; its webhook `we_1TzdmXIHZooZ8OZZyd7uOl0P` points at `https://staging.duna.coach/api/stripe/webhook` |
| Native builds | `testflight`, `production` profiles                                       | `development`, `preview`, `preview-simulator` profiles                                                                                                                    |

The staging custom environment shares the provider credentials that are not
mode-specific (AI Gateway, R2, Blob, Mux, LiveKit, APNs, Wallet, Resend,
Upstash, Mapbox and the rest) with Production. It has its own
`NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_HQ_URL` and database settings. Club
website hosting (`DUNA_SITES_*`) and Neon realtime (`DUNA_NEON_*`) are not
configured on staging. Staging can still send real email and push.

## WorkOS production state

Redirect URIs: `https://duna.coach/auth/callback` (default),
`https://hq.duna.coach/auth/callback`, `duna://auth/callback`,
`duna-pro://auth/callback`. Sign-out: `https://duna.coach` (default),
`https://hq.duna.coach/sign-in`. Email + password is on (10 characters,
complexity 3, as staging) and passkeys are on. AuthKit is served from
`auth.duna.coach` (WorkOS custom domain, $99/month for all WorkOS custom
domains, enabled 4 Dec 2026): Vercel DNS has `CNAME auth -> cname.workos-dns.com`
(keep it) and `TXT _workos-challenge.auth` (may be removed now that the
domain is verified). Passkeys are bound to this domain. Google and
Apple sign-in need Duna's own OAuth credentials in production (staging uses
WorkOS demo credentials).

Organizations were created with `external_id` = Duna `organizations.id`,
which `resolveWorkOSOrganization` also uses to re-link a club; the owner was
created with `external_id` = Duna `people.id` and no password. People re-link to their Duna record on first sign-in through
`resolveWorkOSPerson` (WorkOS user id, then external id, then email). Players
need nothing.

| Organization                                            | Staging org                      | Production org                   | WorkOS member               |
| ------------------------------------------------------- | -------------------------------- | -------------------------------- | --------------------------- |
| Beach Elite VB Academy                                  | `org_01KYZJXEWEN1WSN4NDX3N0ZSW4` | `org_01M91E31EWQYJH8HP50SY3JW2Y` | john@beachelite.org, admin  |
| Duna (platform workspace, `system_key = duna-platform`) | `org_01M0AJ7ZP2C61B7KEM4G9V8WEC` | `org_01M91E3ZT1YR44NR9AV3ZTBSY3` | john@beachelite.org, member |

Owner decision, 5 December 2026: only Beach Elite moves to production. The
two Phil Dalhausser Beach Volleyball Academy rows and Coach Sutton Elite
Skills were not fully set up and have no production WorkOS organization; the
cutover clears their staging WorkOS ids. The platform workspace stays because
super-admin provisioning adds people to it in WorkOS
(`super-admin-people-service.ts`). Staff and players reach Beach Elite through
their Duna membership; only the owner needs a WorkOS membership.

## Cutover steps

Vercel environment changes only take effect on the next deploy, so nothing
switches until step 5.

1. **Owner, Vercel Production, both projects:** detach the current WorkOS
   and Stripe entries from Production so they stay only on `staging`, then
   add the production values: `WORKOS_CLIENT_ID`
   (`client_01M91CX38CD3JXR9C8HXFH6B89`), `WORKOS_API_KEY` (Production
   environment key), a new `WORKOS_COOKIE_PASSWORD` (`openssl rand -base64
32`), `STRIPE_SECRET_KEY` (`sk_live_`, not `rk_live_`),
   `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (`pk_live_`). Set `NEXT_PUBLIC_APP_URL`
   to `https://duna.coach` (it reads `https://duna-web.vercel.app` today).
2. **Owner, Stripe live:** create two webhook endpoints at
   `https://duna.coach/api/stripe/webhook`, one for "Your account" and one for
   "Connected accounts", each listening to `payment_intent.succeeded`,
   `payment_intent.payment_failed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.payment_succeeded`, `invoice.payment_failed`, `account.updated`,
   `payout.*`, `charge.dispute.*`, `refund.*`,
   `identity.verification_session.*`, `checkout.session.completed`,
   `checkout.session.expired`. Put the first signing secret in
   `STRIPE_WEBHOOK_SECRET` and the second in `STRIPE_CONNECT_WEBHOOK_SECRET`
   (`constructStripeEvent` tries both) in both projects.
3. **Owner, terminal:** create the live catalog with the live key. Leave
   `DATABASE_URL` unset; step 4 writes the membership prices.

   ```bash
   STRIPE_SECRET_KEY=sk_live_... pnpm stripe:bootstrap --confirm-live
   ```

   The JSON it prints has price ids only. Set each `environment` entry in
   both projects' Production (they replace the sandbox ids there).

4. **Database, production branch, one transaction:** run the SQL below with
   the printed Premium price ids filled in.
5. **Redeploy** `duna-hq` and `duna-web` Production.
6. **Native:** build the `testflight` profile of Player and Pro. TestFlight
   builds made before this sign in against Staging WorkOS and stop working
   once step 5 lands.
7. **Clubs:** each club with payments re-onboards Duna Pay (live Connect)
   from HQ, then re-publishes its paid products so live Stripe products and
   prices are created (`ensureCatalogStripeResources` runs on publish).

### Step 4 SQL

```sql
begin;
-- WorkOS: point each club at its production organization.
update organizations o set workos_organization_id = m.prod
from (values
  ('org_01KYZJXEWEN1WSN4NDX3N0ZSW4','org_01M91E31EWQYJH8HP50SY3JW2Y'),
  ('org_01M0AJ7ZP2C61B7KEM4G9V8WEC','org_01M91E3ZT1YR44NR9AV3ZTBSY3')
) as m(staging, prod)
where o.workos_organization_id = m.staging;
-- Clubs that stay behind: no production WorkOS organization.
update organizations set workos_organization_id = null
where workos_organization_id in ('org_01KZRNM3E5KEW0VCNJXF3EHD4T',
  'org_01M0B6ZNHT8Z6HZ39356J3J097', 'org_01M0ZE7Z839NBD8BW0CBX1TXGX');

-- Stripe: drop sandbox object ids; live ones are created on demand.
update organizations set
  stripe_account_id = null, stripe_account_type = null,
  stripe_charges_enabled = false, stripe_tax_enabled = false,
  stripe_fee_metadata_status = 'not-connected',
  stripe_fee_metadata_synced_at = null, stripe_fee_metadata_error = null,
  stripe_billing_customer_id = null, stripe_subscription_id = null,
  stripe_subscription_status = null,
  stripe_subscription_discount_coupon_id = null,
  stripe_billing_policy_synced_at = null, stripe_billing_policy_error = null;
update organization_money_settings set stripe_settings_status = 'not-synced',
  stripe_settings_synced_at = null, stripe_settings_error = null;
update people set stripe_customer_id = null where stripe_customer_id is not null;
update catalog_variants set stripe_product_id = null where stripe_product_id is not null;
update catalog_prices set stripe_price_id = null where stripe_price_id is not null;
update promo_codes set stripe_coupon_id = null, stripe_promotion_code_id = null,
  stripe_sync_status = 'pending', stripe_synced_at = null, stripe_sync_error = null
  where stripe_coupon_id is not null or stripe_promotion_code_id is not null;
update memberships set stripe_subscription_id = null, stripe_subscription_schedule_id = null
  where stripe_subscription_id is not null or stripe_subscription_schedule_id is not null;
update website_subscriptions set stripe_customer_id = null, stripe_subscription_id = null;
update organization_communication_settings set stripe_subscription_id = null,
  stripe_messaging_item_id = null, stripe_boost_item_id = null;
delete from organization_terminal_locations;  -- sandbox reader location
update membership_tiers set stripe_price_id = null where stripe_price_id is not null;
update membership_tiers set stripe_price_id = v.price from (values
  ('duna-premium-monthly', '<STRIPE_DUNA_PREMIUM_MONTHLY_PRICE_ID>'),
  ('duna-premium-annual', '<STRIPE_DUNA_PREMIUM_ANNUAL_PRICE_ID>'),
  ('duna-premium-plus-monthly', '<STRIPE_DUNA_PREMIUM_PLUS_MONTHLY_PRICE_ID>'),
  ('duna-premium-plus-annual', '<STRIPE_DUNA_PREMIUM_PLUS_ANNUAL_PRICE_ID>')
) as v(code, price) where membership_tiers.code = v.code;
commit;
```

Sandbox payment history (`payments`, `stripe_transaction_links` with
`livemode = false`) is kept. The staging branch keeps every sandbox id.

## Rollback

Put the staging values back on Production in Vercel, run the organization
update with the two columns swapped, and redeploy. Stripe ids cleared in
step 4 are still on the `duna-staging` branch if they are ever needed.
