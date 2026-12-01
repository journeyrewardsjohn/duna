/**
 * Joining a match as another camera.
 *
 * The phone already filming a match shows a code. A second phone that scans
 * it opens Duna on "Film this match" with the match and its court settings
 * already filled in, records with its own camera, and its video is saved to
 * the same match under that person's own account.
 *
 * This file is the hand-off between the pieces: the link the code carries,
 * the invitation a link brought with it, and the request that tells the Film
 * screen to open its camera on a match. Nothing here touches the camera.
 */

export interface FilmMatchRequest {
  /** The match's event as it appears in links. */
  readonly slug: string;
  readonly matchId: string;
  /** The invitation the link carried, when it came from another camera. */
  readonly joinToken?: string;
  /**
   * The match's film details (teams, court size, net height), as the server
   * returned them. Typed loosely here; the Film screen knows the shape.
   */
  readonly association?: unknown;
}

/** The web address a second camera's code carries. The app opens it too. */
export function secondCameraLink(input: {
  readonly webUrl: string;
  readonly slug: string;
  readonly matchId: string;
  readonly joinToken?: string;
}): string {
  const base = input.webUrl.replace(/\/+$/, "");
  const path = `/events/${encodeURIComponent(input.slug)}/matches/${encodeURIComponent(input.matchId)}/film`;
  return input.joinToken
    ? `${base}${path}?join=${encodeURIComponent(input.joinToken)}`
    : `${base}${path}`;
}

// The invitation a link carried, kept until the screen for that match asks
// for it. One per match; a newer link for the same match replaces it.
const invitations = new Map<string, string>();

export function rememberCameraInvitation(
  matchId: string,
  joinToken: string | undefined,
): void {
  if (joinToken) invitations.set(matchId, joinToken);
  else invitations.delete(matchId);
}

export function cameraInvitationFor(matchId: string): string | undefined {
  return invitations.get(matchId);
}

let pending: FilmMatchRequest | undefined;
const listeners = new Set<() => void>();

/** Asks the Film screen to open its camera on this match. */
export function requestFilmMatch(request: FilmMatchRequest): void {
  pending = request;
  for (const listener of listeners) listener();
}

/** The waiting request, handed over once. */
export function takeFilmMatchRequest(): FilmMatchRequest | undefined {
  const request = pending;
  pending = undefined;
  return request;
}

/** Tells the Film screen when a request arrives. Returns the unsubscribe. */
export function onFilmMatchRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
