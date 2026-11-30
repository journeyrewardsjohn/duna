"use client";

import { useEffect, useRef } from "react";

/** The attribute a glass ground carries: a dark `Surface` or a washed photo. */
export const GLASS_GROUND_ATTRIBUTE = "data-glass-ground";

/** True when the element sits on a ground glass is allowed on. */
export function hasGlassGround(element: {
  closest: (selector: string) => unknown;
}): boolean {
  return element.closest(`[${GLASS_GROUND_ATTRIBUTE}]`) !== null;
}

export const GLASS_GROUND_WARNING =
  "[tideline glass] Glass is not inside a dark Surface or a PhotoWash, so it renders a solid fill. Glass goes only over a mesh or a washed photograph, never on white (docs/design/tideline-5.md).";

/**
 * Development only: warns once per pane when `Glass` is used off a glass
 * ground. The pane already renders its solid fallback through CSS; this just
 * tells the person building the screen why.
 */
export function GlassGroundCheck() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const pane = marker.current?.parentElement;
    if (pane && !hasGlassGround(pane)) console.warn(GLASS_GROUND_WARNING, pane);
  }, []);
  return <span data-td-glass-check="" hidden ref={marker} />;
}
