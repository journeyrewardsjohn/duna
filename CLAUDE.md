@AGENTS.md

## Design work

Before changing anything a person sees, read:

- [`docs/design/README.md`](docs/design/README.md): which design documents hold, in what order.
- [`docs/design/decisions.md`](docs/design/decisions.md): the owner's design decisions, dated, with
  the reasons behind them, and the design boards each one came from.

New web UI uses `@duna/ui/tideline` (`packages/ui/src/tideline`); native UI uses `@duna/ui/native`
(`packages/ui/src/native`). The gallery is HQ `/tideline` (`TIDELINE_GALLERY=1`).
