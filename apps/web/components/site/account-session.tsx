"use client";

import {
  AuthKitProvider,
  useAuth,
} from "@workos-inc/authkit-nextjs/components";
import { useEffect } from "react";

function Probe({
  onSignedIn,
}: {
  readonly onSignedIn: (signedIn: boolean) => void;
}) {
  const { loading, user } = useAuth();
  const signedIn = !loading && Boolean(user);
  useEffect(() => {
    onSignedIn(signedIn);
  }, [onSignedIn, signedIn]);
  return null;
}

/**
 * Reads the visitor's session for the public header's account link. It
 * carries its own session provider, so it is the only part of a public page
 * that loads one (`AccountLink` brings it in after the first screen).
 */
export function AccountSession({
  onSignedIn,
}: {
  readonly onSignedIn: (signedIn: boolean) => void;
}) {
  return (
    <AuthKitProvider>
      <Probe onSignedIn={onSignedIn} />
    </AuthKitProvider>
  );
}
