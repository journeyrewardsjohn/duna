"use client";

import { Button } from "@duna/ui/tideline";
import { useEffect, useRef, useState } from "react";

/** Copies the venue's address, and says so in words. */
export function CopyAddress({ address }: { readonly address: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2400);
  };
  return (
    <>
      <Button onClick={() => void copy()} size="sm" variant="ghost">
        {state === "copied" ? "Copied" : "Copy address"}
      </Button>
      <span aria-live="polite" className="td-sr">
        {state === "copied"
          ? "Address copied."
          : state === "failed"
            ? "The address could not be copied."
            : ""}
      </span>
    </>
  );
}
