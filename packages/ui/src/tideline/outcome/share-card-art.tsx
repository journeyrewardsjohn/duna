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
  link: { width: 1200, height: 630 },
} as const;

const K = SHARE_CARD_COLOURS;
const flex = (style: CSSProperties): CSSProperties => ({
  display: "flex",
  ...style,
});

export interface ShareCardArtProps {
  card: ShareCard;
  format?: "story" | "link";
  /** Draw at a fraction of the image's size (the in-app preview). */
  scale?: number;
}

export function ShareCardArt({
  card,
  format = "story",
  scale = 1,
}: ShareCardArtProps) {
  const size = SHARE_CARD_SIZE[format];
  const story = format === "story";
  const u = (px: number) => px * scale * (story ? 1 : 0.62);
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
      })}
    >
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
