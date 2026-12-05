import type { CSSProperties } from "react";
import {
  MEDAL_GEOMETRY as G,
  MEDAL_GRADIENTS,
  MEDAL_RATIO,
  MEDAL_VIEWBOX,
  medalArt,
} from "./medal-art";

export interface MedalArtProps {
  /** 1, 2 or 3. Any other place draws nothing: use the place chip. */
  place: number;
  /**
   * How wide the medal is: px as a number (the share card image), or any CSS
   * length as text (`"2.75rem"`, `"var(--td-medal-size)"`).
   */
  size: number | string;
  /** The ribbon's colour, `#rrggbb`. Default Night court; Solar is refused. */
  ribbon?: string | null;
  /** Draw the band of light that crosses the face once (CSS moves it). */
  sheen?: boolean;
  /**
   * The numeral's font family. Leave it out in the browser (the stylesheet
   * sets Geist); the image renderer needs the name of a font it was given.
   */
  numeralFont?: string;
}

/**
 * The medal's drawing, from `medal-art.ts`: one SVG (ribbon, shadow, rim,
 * face, ring, highlight, Crest) with the numeral set over it. Plain inline
 * styles and attributes only, every box a flex box and no hooks, so the
 * image renderer (`next/og`) draws exactly what a browser does. It carries
 * no label: `PlaceMedal` names it for assistive technology.
 */
export function MedalArt({
  place,
  size,
  ribbon,
  sheen = false,
  numeralFont,
}: MedalArtProps) {
  const art = medalArt({ place, ribbon });
  if (!art) return null;
  const { metal, colours } = art;
  const band = art.ribbon;
  const tag = band.fill.replace("#", "");
  const id = (part: string) => `td-medal-${metal}-${part}`;
  const px = typeof size === "number";
  const box: CSSProperties = px
    ? { width: size, height: size * MEDAL_RATIO, fontSize: size }
    : { width: "1em", height: `${MEDAL_RATIO}em`, fontSize: size };
  const numeral: CSSProperties = {
    display: "flex",
    position: "absolute",
    left: 0,
    top: `${((G.numeral.cy - G.numeral.size / 2) / 128) * 100}%`,
    width: "100%",
    height: `${(G.numeral.size / 128) * 100}%`,
    alignItems: "center",
    justifyContent: "center",
    color: colours.ink,
    fontSize: px ? (size * G.numeral.size) / 100 : `${G.numeral.size / 100}em`,
    fontWeight: G.numeral.weight,
    lineHeight: 1,
    ...(numeralFont ? { fontFamily: numeralFont } : {}),
  };
  return (
    <span
      className="td-medal-art"
      style={{ display: "flex", position: "relative", flex: "none", ...box }}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        height="100%"
        viewBox={MEDAL_VIEWBOX}
        width="100%"
      >
        <defs>
          <linearGradient
            id={id("rim")}
            x1={MEDAL_GRADIENTS.rim.from.x}
            x2={MEDAL_GRADIENTS.rim.to.x}
            y1={MEDAL_GRADIENTS.rim.from.y}
            y2={MEDAL_GRADIENTS.rim.to.y}
          >
            {MEDAL_GRADIENTS.rim.stops.map((stop) => (
              <stop
                key={stop.at}
                offset={stop.at}
                stopColor={colours[stop.tone]}
              />
            ))}
          </linearGradient>
          <radialGradient
            cx={MEDAL_GRADIENTS.face.centre.x}
            cy={MEDAL_GRADIENTS.face.centre.y}
            id={id("face")}
            r={MEDAL_GRADIENTS.face.radius}
          >
            {MEDAL_GRADIENTS.face.stops.map((stop) => (
              <stop
                key={stop.at}
                offset={stop.at}
                stopColor={colours[stop.tone]}
              />
            ))}
          </radialGradient>
          <radialGradient id={id("light")}>
            <stop
              offset={0}
              stopColor={colours.light}
              stopOpacity={G.highlight.opacity}
            />
            <stop offset={1} stopColor={colours.light} stopOpacity={0} />
          </radialGradient>
          {sheen ? (
            <clipPath id="td-medal-face-clip">
              <circle cx={G.face.cx} cy={G.face.cy} r={G.face.r} />
            </clipPath>
          ) : null}
        </defs>
        <g data-ribbon={tag}>
          <path d={G.ribbon.left} fill={band.fill} />
          <path
            d={G.ribbon.left}
            fill={colours.ink}
            fillOpacity={G.ribbon.leftShade}
          />
          <path
            d={G.ribbon.leftStripe}
            fill={band.stripe}
            fillOpacity={G.ribbon.stripeOpacity * 0.8}
          />
          <path
            d={G.ribbon.left}
            fill="none"
            stroke={band.edge}
            strokeOpacity={G.ribbon.edgeOpacity}
            strokeWidth={G.ribbon.edgeWidth}
          />
          <path d={G.ribbon.right} fill={band.fill} />
          <path
            d={G.ribbon.rightStripe}
            fill={band.stripe}
            fillOpacity={G.ribbon.stripeOpacity}
          />
          <path
            d={G.ribbon.right}
            fill="none"
            stroke={band.edge}
            strokeOpacity={G.ribbon.edgeOpacity}
            strokeWidth={G.ribbon.edgeWidth}
          />
        </g>
        <circle
          cx={G.shadow.cx}
          cy={G.shadow.cy}
          fill={colours.ink}
          fillOpacity={G.shadow.opacity}
          r={G.shadow.r}
        />
        <circle
          cx={G.rim.cx}
          cy={G.rim.cy}
          fill={`url(#${id("rim")})`}
          r={G.rim.r}
        />
        <circle
          cx={G.face.cx}
          cy={G.face.cy}
          fill={`url(#${id("face")})`}
          r={G.face.r}
        />
        <circle
          cx={G.ring.cx}
          cy={G.ring.cy}
          fill="none"
          r={G.ring.r}
          stroke={colours.deep}
          strokeOpacity={G.ring.opacity}
          strokeWidth={G.ring.width}
        />
        <circle
          cx={G.ringLight.cx}
          cy={G.ringLight.cy}
          fill="none"
          r={G.ringLight.r}
          stroke={colours.light}
          strokeOpacity={G.ringLight.opacity}
          strokeWidth={G.ringLight.width}
        />
        <ellipse
          cx={G.highlight.cx}
          cy={G.highlight.cy}
          fill={`url(#${id("light")})`}
          rx={G.highlight.rx}
          ry={G.highlight.ry}
        />
        <g
          fill={colours.ink}
          fillOpacity={G.crest.opacity}
          transform={G.crest.transform}
        >
          <rect
            height={G.crest.line.height}
            width={G.crest.line.width}
            x={G.crest.line.x}
            y={G.crest.line.y}
          />
          <g transform={G.crest.crestsTransform}>
            {G.crest.paths.map((d) => (
              <path d={d} key={d} />
            ))}
          </g>
        </g>
        {sheen ? (
          <g clipPath="url(#td-medal-face-clip)">
            <path
              className="td-medal-art__sheen"
              d={G.sheen.band}
              fill={colours.light}
            />
          </g>
        ) : null}
      </svg>
      <span className="td-medal-art__numeral" style={numeral}>
        {art.numeral}
      </span>
    </span>
  );
}
