/**
 * Demo fixture: club brand tools (owner: BRAND). What `operator.brand.studio`
 * answers without a database: nothing made yet, the full month's allowance.
 * HQ's demo layer (apps/hq/components/brand/brand-demo.ts) walks a request
 * through queued → making → ready on top of this.
 */
export const brandDemoAllowance = {
  limit: 10,
  used: 3,
  left: 7,
  resetsAt: "2027-01-01T00:00:00.000Z",
} as const;

export const brandDemoColors = ["#1F6F78", "#BDD2D9"] as const;

/** The bundled loop the demo shows as a finished result (made in code). */
export const brandDemoLoop = {
  loopUrl: "/media/brand/demo-card-loop.mp4",
  loopBytes: 56139,
  posterUrl: "/media/brand/demo-card-poster.png",
  stillUrl: "/media/brand/demo-card-poster.png",
} as const;
