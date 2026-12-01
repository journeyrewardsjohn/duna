"use client";

import { Icon } from "@duna/ui/icons";
import { Button } from "@duna/ui/tideline";
import { useEffect } from "react";

/**
 * Opens the same waiver in the Duna app. On a phone it tries once on
 * arrival; if the app is not installed this page stays, and is the
 * dependable way to sign in a browser.
 */
export function WaiverAppHandoff({
  organizationId,
  waiverDocumentId,
  subjectPersonId,
}: {
  readonly organizationId: string;
  readonly waiverDocumentId: string;
  readonly subjectPersonId: string;
}) {
  const appUrl = () => {
    const query = new URLSearchParams({
      organizationId,
      waiverDocumentId,
      subjectPersonId,
    });
    return `duna://waiver/complete?${query.toString()}`;
  };
  const openInApp = () => {
    window.location.assign(appUrl());
  };

  useEffect(() => {
    const isMobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isMobile) openInApp();
    // An unavailable custom scheme leaves this HTTPS page in place, which is
    // the dependable browser fallback for every signer.
  }, []); // Link fields are immutable for the lifetime of this page.

  return (
    <Button
      icon={<Icon name="phone-bubble" />}
      onClick={openInApp}
      variant="secondary"
    >
      Open in the Duna app
    </Button>
  );
}
