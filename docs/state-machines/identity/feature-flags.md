# Feature flags

**Kind today:** explicit and small (a registry default plus override rows; evaluation is a pure function). **Area:** identity. **Modelled in TLA+:** see README

## Where it lives

| Thing         | Where                                                                                                                                                                                                                            |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registry      | `packages/core/src/flags.ts` `featureFlagRegistry` (per key: `description`, `owner`, `defaultEnabled`, `clientVisible`), `featureFlagDefault`, `isFeatureFlagKey`, `clientVisibleFeatureFlagKeys`                                |
| Override rows | `feature_flags` (`key`, `organization_id` nullable, `market` nullable, `enabled` default **false**); four partial unique indexes: global, per organisation, per market, per organisation and market. `packages/db/src/schema.ts` |
| Evaluation    | `packages/api/src/feature-flag-evaluator.ts` `resolveFeatureFlag`, `isFeatureEnabled`, `evaluateFeatureFlags`, `evaluateClientFeatureFlags`                                                                                      |
| Editing       | `packages/api/src/feature-flags.ts` `loadFeatureFlags`, `createFeatureFlag`, `updateFeatureFlag` (Super Admin); router `packages/api/src/routers/flags.ts` (`public.flags.enabled`)                                              |
| Policy        | `AGENTS.md`: flags default on and are kill switches, not gates (owner decision 2026-11-27)                                                                                                                                       |

## States

For one key in one scope (organisation, market):

| State               | Meaning                                  | Data                                                                                   |
| ------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------- |
| default             | No row applies                           | `featureFlagDefault(key)` (on, for shipped features)                                   |
| overridden on / off | The most specific row decides            | highest rank wins: organisation + market (3), organisation (2), market (1), global (0) |
| unreadable          | The table could not be read this request | registry default is used; logged once per process                                      |
| demo mode           | No database                              | registry default (per the comment in `flags.ts`)                                       |

## Events

| Event                 | Source                                                        |
| --------------------- | ------------------------------------------------------------- |
| Create / update a row | super admin                                                   |
| Evaluate              | system, on each request (cached per request and organisation) |
| Table read fails      | system                                                        |

## Transitions

| From         | Event                                    | Guard       | To                           | Side effects                     |
| ------------ | ---------------------------------------- | ----------- | ---------------------------- | -------------------------------- |
| default      | create global row `enabled = false`      | super admin | off everywhere (kill switch) | audit (not traced)               |
| off (global) | create organisation row `enabled = true` |             | on for that club             | none                             |
| any          | update row                               |             | per the new value            | takes effect on the next request |
| any          | table unreadable                         |             | default                      | one warning per process          |

No row is ever deleted by code that was found; turning an override "off" means editing `enabled`.

## Who may cause each transition

Super admin only. Clients read `clientVisible` keys through `public.flags.enabled`.

## Invariants

1. At most one row per (key, organisation, market) combination. DB partial unique indexes.
2. A more specific row beats a less specific one. Code (`resolveFeatureFlag`).
3. An unknown key is never evaluated from the table. Code (the loader filters on the registry's keys).
4. A flag never fails a request. Code (`loadRowsSafely` catches and falls back).

## Terminal states

None.

## Timeouts and background jobs

None. No cache beyond the request.

## What the user sees

| State                         | Player web                                                                                                                                    | Player native | HQ                                     | Pro         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------- | ----------- |
| on                            | the feature                                                                                                                                   | the feature   | the feature                            | the feature |
| off                           | per feature: hidden, or an honest "not available" state. What each surface shows when off is decided at each call site and was **not traced** | same          | same; Super Admin editor shows the row | same        |
| provider missing (not a flag) | "not configured yet" state                                                                                                                    | same          | same                                   | same        |

## Interactions with other machines

Read by any service that calls `isFeatureEnabled`. Ask Duna has its own switch (`ask_duna_controls`), outside this machine. Check-in and arrival settings are club settings, not flags.

## If implicit: the explicit machine it should be

Already explicit.

## Gaps and risks noticed

1. **Partly fixed (G9).** A failed read now serves the last values this server instance read for that scope, so a switch already seen off stays off. An instance that has never read the table (a cold start during the outage) still falls back to the registry defaults. Test: `feature-flag-evaluator.test.ts` "G9: …". Before: **a kill switch failed open.** If `feature_flags` cannot be read, every flag returns its registry default, which is on. A feature that was switched off for safety comes back for the length of the outage, with one log line per process. Severity: wrong result at the worst moment. Confirmed in code (`loadRowsSafely`, `logFailure`).
2. **The column default is the opposite of the policy.** `feature_flags.enabled` defaults to `false`; a row created without a value turns the feature off for its scope. Severity: confusing. Confirmed in schema (whether `createFeatureFlag` always supplies the value was not traced).
3. **An organisation row silently beats a global kill.** A club that was given `enabled = true` keeps the feature when the global row is set to off. That is the documented precedence, but there is no "kill for everyone" that overrides it. Severity: wrong result during an incident. Confirmed in code.
4. **Clients evaluate once per fetch.** A switch-off reaches open apps only when they next ask `public.flags.enabled`; how often each client asks was not traced. Severity: confusing. Possible, not confirmed.
5. **What each surface shows when a flag is off is not specified in one place.** Not found.
