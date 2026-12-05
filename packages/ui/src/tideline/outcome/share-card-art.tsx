import type { CSSProperties } from "react";
import {
  CREST_LINE,
  CREST_PATHS,
  CREST_VIEWBOX,
  WORDMARK_PATHS,
  WORDMARK_VIEWBOX,
} from "../motion/crest";
import { tidelineTokens } from "../tokens/tokens";
import { medalFor, ordinal, type ShareCard } from "./celebration-core";

/**
 * The share card's drawing, one layout for two places: the image route
 * (`apps/web/app/api/og/share`, drawn by `next/og`) and the in-app preview
 * in `ShareSheet`. Inline styles only, every box with more than one child is
 * a flex box, colours from the token table: that is what the image renderer
 * reads, and a browser draws it the same. Club first, Duna at the foot,
 * "Meet you at the net." Never a photo, money or health data: the card it
 * draws has already been through `toShareCard`.
 */

const c = tidelineTokens.color.dark;
export const SHARE_CARD_COLOURS = {
  ground: c["brand-night-court"],
  deep: c["tide-900"],
  glow: c["tide-800"],
  salt: c["brand-salt"],
  dune: c["brand-dune"],
  hardwood: c["brand-hardwood"],
  muted: c["on-sf-muted"],
  line: c["mesh-night-court-b"],
  gold: c["medal-gold"],
  goldDeep: c["medal-gold-deep"],
  silver: c["medal-silver"],
  silverDeep: c["medal-silver-deep"],
  bronze: c["medal-bronze"],
  bronzeDeep: c["medal-bronze-deep"],
  onMedal: c["on-medal"],
} as const;

export const SHARE_CARD_SIZE = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  link: { width: 1200, height: 630 },
} as const;

const K = SHARE_CARD_COLOURS;
/**
 * Every box is a flex box. A style whose value is `undefined` is left out:
 * the image renderer reads each value as text and fails on a missing one.
 */
const flex = (style: CSSProperties): CSSProperties =>
  Object.fromEntries(
    Object.entries({ display: "flex", ...style }).filter(
      ([, value]) => value !== undefined,
    ),
  ) as CSSProperties;

export interface ShareCardArtProps {
  card: ShareCard;
  format?: ShareCardFormat;
  /** Draw at a fraction of the image's size (the in-app preview). */
  scale?: number;
  /**
   * The powder cloud behind the card: how far through its bloom it is, 0 to
   * 1. A still card is drawn at `POWDER_STILL`; the animated card steps it.
   * Leave it out for no cloud (a loss, a quiet place).
   */
  powder?: number;
  /** A club's colour as one of the cloud's tones. Solar is never passed. */
  tone?: string;
}

export type ShareCardFormat = keyof typeof SHARE_CARD_SIZE;

/** Where a still card stops the cloud: bloomed, not yet thinning. */
export const POWDER_STILL = 0.42;

/** The cloud's puffs: angle (deg), reach, size and tone, fixed so it never jumps. */
const PUFFS = [
  { a: -150, r: 0.3, s: 0.62, t: 0 },
  { a: -95, r: 0.36, s: 0.7, t: 1 },
  { a: -40, r: 0.32, s: 0.58, t: 2 },
  { a: 20, r: 0.26, s: 0.5, t: 3 },
  { a: 160, r: 0.24, s: 0.52, t: 1 },
  { a: 95, r: 0.18, s: 0.44, t: 0 },
  { a: -120, r: 0.5, s: 0.4, t: 3 },
  { a: -60, r: 0.52, s: 0.42, t: 0 },
] as const;

function PowderStill({
  width,
  height,
  cx,
  cy,
  progress,
  tone,
}: {
  width: number;
  height: number;
  cx: number;
  cy: number;
  progress: number;
  tone?: string;
}) {
  const p = Math.min(1, Math.max(0, progress));
  // Out fast, then drift; thin to nothing over the last half.
  const reach = 1 - Math.pow(1 - p, 3);
  const fade =
    p < 0.45 ? Math.min(1, p / 0.12) : Math.max(0, 1 - (p - 0.45) / 0.55);
  const tones = [K.dune, K.hardwood, tone ?? K.glow, K.salt];
  const base = Math.min(width, height);
  return (
    <div
      style={flex({
        position: "absolute",
        left: 0,
        top: 0,
        width,
        height,
      })}
    >
      {PUFFS.map((puff, index) => {
        const size = base * puff.s * (0.55 + 0.6 * reach);
        const angle = (puff.a * Math.PI) / 180;
        const x = cx + Math.cos(angle) * base * puff.r * reach - size / 2;
        const y =
          cy +
          Math.sin(angle) * base * puff.r * reach -
          size / 2 -
          base * 0.05 * p;
        const colour = tones[puff.t]!;
        return (
          <div
            key={index}
            style={flex({
              position: "absolute",
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: "50%",
              opacity: fade * (puff.t === 3 ? 0.34 : 0.5),
              backgroundImage: `radial-gradient(circle at 50% 50%, ${colour} 0%, ${colour}99 28%, ${colour}00 68%)`,
            })}
          />
        );
      })}
    </div>
  );
}

export function ShareCardArt({
  card,
  format = "story",
  scale = 1,
  powder,
  tone,
}: ShareCardArtProps) {
  const size = SHARE_CARD_SIZE[format];
  // The square card is the story card's layout, set smaller.
  const story = format !== "link";
  const u = (px: number) =>
    px * scale * (format === "story" ? 1 : format === "square" ? 0.56 : 0.62);
  return (
    <div
      style={flex({
        flexDirection: story ? "column" : "row",
        width: size.width * scale,
        height: size.height * scale,
        padding: story
          ? `${u(120)}px ${u(96)}px ${u(104)}px`
          : `${u(88)}px ${u(104)}px`,
        justifyContent: "space-between",
        alignItems: story ? "stretch" : "center",
        gap: u(48),
        color: K.salt,
        backgroundColor: K.ground,
        backgroundImage: `radial-gradient(circle at 50% ${story ? "34%" : "50%"}, ${K.glow} 0%, ${K.deep} 38%, ${K.ground} 72%)`,
        fontFamily: "Geist, system-ui, sans-serif",
        overflow: "hidden",
        position: "relative",
      })}
    >
      {powder === undefined ? null : (
        <PowderStill
          cx={size.width * scale * (story ? 0.5 : 0.72)}
          cy={size.height * scale * (story ? 0.42 : 0.5)}
          height={size.height * scale}
          progress={powder}
          tone={tone}
          width={size.width * scale}
        />
      )}
      <div
        style={flex({
          flexDirection: "column",
          gap: u(36),
          flex: story ? undefined : 1,
          justifyContent: "space-between",
          height: story ? undefined : "100%",
        })}
      >
        <ClubHead card={card} u={u} />
        {story ? null : <Words card={card} u={u} />}
      </div>
      <div
        style={flex({
          justifyContent: "center",
          alignItems: "center",
          flex: story ? 1 : undefined,
        })}
      >
        <Centre card={card} u={u} />
      </div>
      {story ? <Words card={card} u={u} /> : null}
      {story ? <Foot u={u} /> : null}
    </div>
  );
}

type Unit = (px: number) => number;

function ClubHead({ card, u }: { card: ShareCard; u: Unit }) {
  return (
    <div style={flex({ flexDirection: "column", gap: u(26) })}>
      <div
        style={flex({
          fontSize: u(30),
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: K.dune,
        })}
      >
        {card.club ?? "Duna"}
      </div>
      <div style={flex({ alignItems: "center" })}>
        <div
          style={flex({ width: u(5), height: u(24), backgroundColor: K.salt })}
        />
        <div style={flex({ flex: 1, height: u(2), backgroundColor: K.line })} />
      </div>
    </div>
  );
}

function Words({ card, u }: { card: ShareCard; u: Unit }) {
  return (
    <div style={flex({ flexDirection: "column", gap: u(22) })}>
      <div
        style={flex({
          fontFamily: "Jost, Geist, system-ui, sans-serif",
          fontSize: u(card.title.length > 28 ? 92 : 118),
          lineHeight: 1.04,
          letterSpacing: "-0.02em",
        })}
      >
        {card.title}
      </div>
      {card.detail ? (
        <div style={flex({ fontSize: u(34), color: K.muted })}>
          {card.detail}
        </div>
      ) : null}
    </div>
  );
}

function Foot({ u }: { u: Unit }) {
  return (
    <div
      style={flex({
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: u(56),
      })}
    >
      <svg
        fill="none"
        height={u(40)}
        stroke={K.salt}
        strokeLinecap="square"
        strokeWidth={9}
        viewBox={WORDMARK_VIEWBOX}
        width={u(122)}
      >
        {WORDMARK_PATHS.map((path) => (
          <path d={path} key={path} />
        ))}
      </svg>
      <div style={flex({ fontSize: u(30), color: K.dune })}>
        Meet you at the net.
      </div>
    </div>
  );
}

function Centre({ card, u }: { card: ShareCard; u: Unit }) {
  if (
    (card.moment === "placed" || card.moment === "league-won") &&
    card.place
  ) {
    return <Medal place={card.place} u={u} />;
  }
  if (card.moment === "membership" && card.memberNumber) {
    return (
      <div
        style={flex({
          flexDirection: "column",
          gap: u(24),
          padding: u(56),
          width: u(720),
          borderRadius: u(40),
          border: `${u(2)}px solid ${K.line}`,
          backgroundColor: "rgba(255,255,255,0.08)",
        })}
      >
        <div
          style={flex({
            fontSize: u(30),
            color: K.dune,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
          })}
        >
          Member
        </div>
        <div
          style={flex({
            fontFamily: "Geist Mono, Geist, monospace",
            fontSize: u(88),
          })}
        >
          {`No. ${String(card.memberNumber).padStart(4, "0")}`}
        </div>
      </div>
    );
  }
  if (card.sides.length > 0) return <Sides card={card} u={u} />;
  return <Crest u={u} />;
}

function Medal({ place, u }: { place: number; u: Unit }) {
  const medal = medalFor(place);
  const [face, deep] =
    medal === "gold"
      ? [K.gold, K.goldDeep]
      : medal === "silver"
        ? [K.silver, K.silverDeep]
        : medal === "bronze"
          ? [K.bronze, K.bronzeDeep]
          : [null, null];
  if (!face || !deep) {
    return (
      <div
        style={flex({
          padding: `${u(28)}px ${u(64)}px`,
          borderRadius: u(999),
          border: `${u(3)}px solid ${K.line}`,
          fontSize: u(96),
        })}
      >
        {ordinal(place)}
      </div>
    );
  }
  return (
    <div
      style={flex({
        width: u(440),
        height: u(440),
        borderRadius: u(440),
        alignItems: "center",
        justifyContent: "center",
        backgroundImage: `linear-gradient(145deg, ${face} 0%, ${face} 42%, ${deep} 100%)`,
        border: `${u(10)}px solid ${deep}`,
      })}
    >
      <div
        style={flex({
          width: u(340),
          height: u(340),
          borderRadius: u(340),
          alignItems: "center",
          justifyContent: "center",
          border: `${u(3)}px solid ${deep}`,
          color: K.onMedal,
          fontSize: u(200),
          fontFamily: "Geist, system-ui, sans-serif",
        })}
      >
        {String(place)}
      </div>
    </div>
  );
}

function Sides({ card, u }: { card: ShareCard; u: Unit }) {
  const many = card.sides.some((side) => side.people.length > 2);
  return (
    <div style={flex({ flexDirection: "column", gap: u(28), width: "100%" })}>
      {card.sides.map((side, index) => (
        <div
          key={index}
          style={flex({
            flexDirection: "column",
            gap: u(10),
            padding: `${u(28)}px ${u(36)}px`,
            borderRadius: u(28),
            backgroundColor:
              index === 0 ? "rgba(255,255,255,0.1)" : "rgba(255,255,255,0.04)",
            border: `${u(2)}px solid ${index === 0 ? K.dune : K.line}`,
          })}
        >
          {side.name ? (
            <div
              style={flex({
                fontFamily: "Jost, Geist, sans-serif",
                fontSize: u(48),
              })}
            >
              {side.name}
            </div>
          ) : null}
          <div
            style={flex({
              flexWrap: "wrap",
              gap: `${u(6)}px ${u(24)}px`,
              fontSize: u(many ? 30 : 40),
              color: side.name ? K.muted : K.salt,
            })}
          >
            {side.people.map((person) => (
              <div key={person.name} style={flex({ gap: u(10) })}>
                <div style={flex({})}>{person.name}</div>
                {person.rating === undefined ? null : (
                  <div style={flex({ color: K.dune })}>
                    {person.rating.toFixed(1)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
      {card.score ? (
        <div
          style={flex({
            justifyContent: "center",
            fontFamily: "Geist Mono, Geist, monospace",
            fontSize: u(56),
            color: K.dune,
          })}
        >
          {card.score}
        </div>
      ) : null}
    </div>
  );
}

function Crest({ u }: { u: Unit }) {
  // The Duna mark, as the outcome builds it: the line and three crests.
  return (
    <svg height={u(320)} viewBox={CREST_VIEWBOX} width={u(255)}>
      <rect fill={K.dune} {...CREST_LINE} />
      <g fill={K.dune} transform="translate(33 0)">
        {CREST_PATHS.map((d) => (
          <path d={d} key={d} />
        ))}
      </g>
    </svg>
  );
}
