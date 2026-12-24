"use client";

import { useState } from "react";
import { type AvatarSize, initialsOf } from "../avatar/avatar";
import { cx } from "../base/cx";

export interface CollegeMarkProps {
  /** The catalog id, like "us-stanford-university". */
  id?: string;
  /** Written beside the mark, so the mark itself is silent. */
  name: string;
  size?: AvatarSize;
  className?: string;
}

/** Where both websites serve a school's own mark. */
export const collegeMarkPath = (id: string) =>
  `/api/college-logo/${encodeURIComponent(id)}`;

/**
 * A school's own mark, whole and in its own colours. The monogram is there
 * from the start and stays when the school has no mark Duna can show.
 */
export function CollegeMark({
  id,
  name,
  size = "md",
  className,
}: CollegeMarkProps) {
  const [loaded, setLoaded] = useState<string>();
  const [failed, setFailed] = useState<string>();
  // "University of Utah" is "UU": the small words say nothing.
  const initials = initialsOf(
    name.replace(/\b(?:of|the|at|and|for|in|de|la|du)\b/gi, " "),
  );
  return (
    <span
      aria-hidden="true"
      className={cx(
        "td-college-mark",
        size !== "md" && `td-college-mark--${size}`,
        className,
      )}
      data-loaded={(id && loaded === id) || undefined}
    >
      <span className="td-college-mark__initials">{initials}</span>
      {id && failed !== id ? (
        <img
          alt=""
          decoding="async"
          loading="lazy"
          onError={() => setFailed(id)}
          onLoad={() => setLoaded(id)}
          ref={(image) => {
            // A cached mark can be done before React listens.
            if (image?.complete && image.naturalWidth > 0) setLoaded(id);
          }}
          src={collegeMarkPath(id)}
        />
      ) : null}
    </span>
  );
}
