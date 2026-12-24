"use client";

import { useState } from "react";
import { Icon } from "../base/icons";

export interface FilmTileProps {
  readonly title: string;
  /** Who or what it is, or the site a link goes to. */
  readonly meta?: string;
  readonly posterUrl?: string;
  /** "12m", in the corner of the picture. */
  readonly length?: string;
  readonly play?: boolean;
}

/**
 * A film as a picture with its title: the poster frame when Duna has one,
 * otherwise a quiet gradient. Goes inside the button or link that plays it.
 */
export function FilmTile({
  title,
  meta,
  posterUrl,
  length,
  play = false,
}: FilmTileProps) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="td-film">
      <span aria-hidden="true" className="td-film__frame">
        {posterUrl && !broken ? (
          <img
            alt=""
            decoding="async"
            loading="lazy"
            onError={() => setBroken(true)}
            src={posterUrl}
          />
        ) : null}
        {play ? (
          <span className="td-film__play">
            <Icon name="media-play" />
          </span>
        ) : null}
        {length ? <span className="td-film__length">{length}</span> : null}
      </span>
      <span className="td-film__text">
        <span className="td-film__title">{title}</span>
        {meta ? <span className="td-film__meta">{meta}</span> : null}
      </span>
    </span>
  );
}
