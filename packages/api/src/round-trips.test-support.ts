import type { PGlite } from "@electric-sql/pglite";

/**
 * Counts what a service sends to the database: every statement, and every
 * "wave" (a group of statements sent together, before any of them answered).
 * Over the network each wave costs one round trip of waiting, so the number
 * of waves is the number of round trips a page waits for (HQ-SPEED).
 */
export function countRoundTrips(pg: PGlite) {
  const sent = { statements: 0, waves: 0, inFlight: 0 };
  const query = pg.query.bind(pg);
  pg.query = ((...parameters: Parameters<typeof query>) => {
    if (sent.inFlight === 0) sent.waves += 1;
    sent.statements += 1;
    sent.inFlight += 1;
    return query(...parameters).finally(() => {
      sent.inFlight -= 1;
    });
  }) as typeof pg.query;
  return async function measured<T>(run: () => Promise<T>) {
    sent.statements = 0;
    sent.waves = 0;
    const value = await run();
    return { value, statements: sent.statements, waves: sent.waves };
  };
}
