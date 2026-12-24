/**
 * Website workspace: a club's bespoke website, changed by asking Duna or by
 * a person's own assistant over MCP, and published by an owner.
 *
 *   workspace.ts   what a person can do, and the rules for it
 *   on-site.ts     the same, from the club's own address with a preview link
 *   preview-address.ts   where preview links are served
 *   worker.ts      the work behind it, run by the minute cron
 *   editor.ts      Duna's AI editor and its tools
 *   harness/       what a club site may and may not change
 *   site-draft.ts  a site's files with a change on top
 *   repository.ts, hosting.ts, domains.ts   the outside services
 *
 * ../../routers/website-workspace.ts answers with fixtures from
 * @duna/core/demo/website-workspace in demo mode and calls this otherwise.
 */
export * from "./workspace";
export * from "./on-site";
export * from "./preview-address";
export { runWebsiteWork } from "./worker";
export { WebsiteRefusal } from "./errors";
