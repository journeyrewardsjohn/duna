# Schema request: H-REPORTS (indexes only)

`operator.reports.overview` (packages/api/src/services/reports/database.ts) reads, per period, through the read replica.

Every read is bounded by organisation and time:

- **Sessions:** `starts_at` range on `session_start_idx`, joined to `programs` by primary key.
- **Plays:** `starts_at` from 24 weeks back to a year ahead.
- **Registrations and attendance:** by session id, through the existing unique indexes.
- **Participants:** by `organization_id`, the prefix of `organization_participant_unique`.

Three reads have no supporting index today, so their cost grows with the whole table, not with one club. `operator.dashboard` and `operator.transactions` have the same exposure.

| Table         | Index (btree)                   | Why                                                                                                                             |
| ------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `orders`      | `(organization_id, created_at)` | Paid orders for one club in a period. Today this scans `orders`.                                                                |
| `order_items` | `(order_id)`                    | The lines of those orders. Today the join scans `order_items`. The foreign key has no index.                                    |
| `programs`    | `(organization_id)`             | The club's sessions. The plays read filters by club through `programs`. Small table today, but it is used on every report read. |

There are no new columns, no constraints and no data changes.
