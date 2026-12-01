import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { cx } from "../base/cx";

type PhotoSource =
  | {
      /** The photograph. */
      src: string;
      /** What the photograph shows. Use "" only when the text beside it says it. */
      alt: string;
      image?: undefined;
    }
  | {
      /** Your own image element (for example a framework image component). */
      image: ReactNode;
      src?: undefined;
      alt?: undefined;
    };

export type PhotoWashProps = PhotoSource &
  Omit<ComponentProps<"div">, "children"> & {
    /**
     * `foot` darkens the lower part, for a caption or glass at the bottom;
     * `full` darkens the whole photograph, for text anywhere on it; `none`
     * shows the photograph alone (no text or glass may sit on it).
     */
    wash?: "foot" | "full" | "none";
    radius?: "card" | "panel" | "none";
    /** The frame's shape, as a CSS aspect ratio: "4 / 5". */
    ratio?: string;
    /** Where the photograph is anchored when cropped: "70% 50%". */
    focus?: string;
    /** What sits on the photograph: a caption, chips, `Glass`. */
    children?: ReactNode;
  };

/**
 * A photograph in a soft frame, with the Night Court wash that makes text
 * and glass readable on it. With a wash it is a ground `Glass` may sit on.
 */
export function PhotoWash({
  src,
  alt,
  image,
  wash = "foot",
  radius = "card",
  ratio,
  focus,
  className,
  style,
  children,
  ...props
}: PhotoWashProps) {
  const frame = {
    ...(ratio ? { aspectRatio: ratio } : {}),
    ...(focus ? { "--td-photo-focus": focus } : {}),
    ...style,
  } as CSSProperties;
  return (
    <div
      className={cx(
        "td-photowash",
        `td-photowash--${wash}`,
        radius !== "none" && `td-surface--r-${radius}`,
        className,
      )}
      data-glass-ground={wash === "none" ? undefined : ""}
      style={frame}
      {...props}
    >
      {image ?? (
        <img
          alt={alt}
          className="td-photowash__img"
          decoding="async"
          loading="lazy"
          src={src}
        />
      )}
      {wash === "none" ? null : (
        <span aria-hidden="true" className="td-photowash__wash" />
      )}
      {children ? (
        <div className="td-photowash__content">{children}</div>
      ) : null}
    </div>
  );
}
