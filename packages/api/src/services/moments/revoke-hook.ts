/**
 * What to clean up when a share link is turned off. The API owns the link;
 * the web app owns the files drawn for it (the preview video). The web
 * registers its clean-up here, and `revokeShare` runs it at once, so a
 * revoked link's files are gone when the revoke returns, whichever app asked.
 * A clean-up that fails never fails the revoke: the link already answers
 * "gone", and the failure is reported.
 */
type Listener = (token: string) => Promise<void> | void;

const listeners = new Set<Listener>();

export function onMomentsShareRevoked(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function notifyMomentsShareRevoked(
  token: string,
  report: (error: unknown) => void = () => undefined,
): Promise<void> {
  await Promise.all(
    [...listeners].map(async (listener) => {
      try {
        await listener(token);
      } catch (error) {
        report(error);
      }
    }),
  );
}
