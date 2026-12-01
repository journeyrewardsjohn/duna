"use client";

/** A recording's poster frame; a frame that fails to load hides itself. */
export function VideoPoster({ src }: { readonly src: string }) {
  return (
    <img
      alt=""
      decoding="async"
      loading="lazy"
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
      src={src}
    />
  );
}
