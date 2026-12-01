import Image from "next/image";
import type { SitePhoto } from "./media";

/**
 * One of the site's photographs filling its frame (a `PhotoWash`, a card):
 * `next/image` serves AVIF or WebP at the width asked for, with the blur
 * placeholder, and the focal point keeps the subject in the crop.
 */
export function SitePicture({
  photo,
  sizes,
  priority = false,
  alt,
}: {
  readonly photo: SitePhoto;
  readonly sizes: string;
  /** The largest photograph of the first screen: eager and high priority. */
  readonly priority?: boolean;
  /** Overrides the photograph's own description ("" when it is decoration). */
  readonly alt?: string;
}) {
  return (
    <Image
      alt={alt ?? photo.alt}
      fill
      fetchPriority={priority ? "high" : undefined}
      loading={priority ? "eager" : "lazy"}
      placeholder="blur"
      preload={priority}
      sizes={sizes}
      src={photo.image}
      style={{ objectFit: "cover", objectPosition: photo.focal }}
    />
  );
}
