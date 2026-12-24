"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reads the page again while Duna works, so its state moves by itself. */
export function LookAgain({ moving }: { readonly moving: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 6_000);
    return () => clearInterval(timer);
  }, [moving, router]);
  return null;
}
