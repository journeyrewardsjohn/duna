"use client";

import { useEffect, useRef } from "react";

const key = (inviteToken: string) => `duna:join:${inviteToken}`;

/**
 * "Create account and join" is one decision, so it is asked once: the press
 * is kept in this tab while the person signs in, and the invitation is
 * accepted when they come back. It is never read from the address, so a link
 * can't accept for someone.
 */
export function rememberAccept(inviteToken: string): void {
  try {
    sessionStorage.setItem(key(inviteToken), "1");
  } catch {
    // Without storage they press Accept themselves.
  }
}

export function useAcceptAfterSignIn(
  inviteToken: string,
  ready: boolean,
  accept: () => unknown,
): void {
  const run = useRef(accept);
  run.current = accept;
  useEffect(() => {
    if (!ready) return;
    try {
      if (!sessionStorage.getItem(key(inviteToken))) return;
      sessionStorage.removeItem(key(inviteToken));
    } catch {
      return;
    }
    void run.current();
  }, [inviteToken, ready]);
}
