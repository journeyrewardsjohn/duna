import type { CSSProperties } from "react";
import {
  CRESTS,
  HORIZONTAL,
  MARK_VIEWBOX,
  NET,
  WORDMARK_SHAPES,
  WORDMARK_STROKE,
} from "../../brand/geometry";
import { tidelineTokens } from "../tokens/tokens";
import { medalFor, ordinal, type ShareCard } from "./celebration-core";
import { MedalArt } from "./medal";
import { medalWords } from "./medal-art";

/**
 * The share card's drawing, one layout for two places: the image routes
 * (`/s/<token>/card`, `/api/og/share`, drawn by `next/og`) and the in-app
 * preview in `ShareSheet`. Inline styles only, every box with more than one
 * child is a flex box, colours from the token table: that is what the image
 * renderer reads, and a browser draws it the same.
 *
 * It is made to read at the size a message shows it (about 300 px wide): the
 * club first, then the place in words, the team in large type, the medal,
 * and the Duna lock-up at the foot. Never a photo, money or health data: the
 * card it draws has already been through `toShareCard`.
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
const SOLAR = c["brand-solar"].toLowerCase();
const GEIST = "Geist, system-ui, sans-serif";
const JOST = "Jost, Geist, system-ui, sans-serif";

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

/**
 * What the card shows beyond the cleaned `ShareCard`: the club's own mark,
 * the team in place of the headline, the place in words. All of it comes
 * from the saved snapshot; nothing here is typed by a visitor.
 */
export interface ShareCardLook {
  /** The club's colour, `#rrggbb`: its monogram tile and the medal's ribbon. */
  readonly clubColour?: string;
  /** Two characters for the tile when the club has no logo. */
  readonly clubMonogram?: string;
  /** The club's logo for a dark ground (an absolute URL). */
  readonly clubLogo?: string;
  /**
   * Who the moment belongs to, in large type: both partners
   * ("Mara Lewis / Jo Park") or the team's name for fours and sixes. Without
   * it the card's title leads.
   */
  readonly team?: string;
  /** The line above the name: "1st place", "3rd place, shared", "Match won". */
  readonly kicker?: string;
  /** A place shared with another team. */
  readonly shared?: boolean;
}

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
  look?: ShareCardLook;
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

/** Sizes in the image's own pixels, per format. */
const LAYOUT = {
  link: {
    pad: [56, 64],
    tile: 76,
    club: 34,
    kicker: 40,
    title: [100, 84, 70, 58],
    detail: 30,
    lockup: 52,
    tagline: 0,
    medal: 286,
    art: 420,
    gap: 22,
  },
  square: {
    pad: [72, 72],
    tile: 88,
    club: 40,
    kicker: 46,
    title: [104, 88, 74, 62],
    detail: 34,
    lockup: 56,
    tagline: 30,
    medal: 300,
    art: 760,
    gap: 22,
  },
  story: {
    pad: [132, 88],
    tile: 104,
    club: 46,
    kicker: 56,
    title: [128, 108, 90, 74],
    detail: 40,
    lockup: 68,
    tagline: 34,
    medal: 470,
    art: 860,
    gap: 30,
  },
} as const;

type Layout = (typeof LAYOUT)[ShareCardFormat];
type Unit = (px: number) => number;

/** The headline's size steps down as it gets longer, so it never crowds. */
function titleSize(sizes: Layout["title"], text: string): number {
  const length = text.length;
  return length <= 12
    ? sizes[0]
    : length <= 20
      ? sizes[1]
      : length <= 30
        ? sizes[2]
        : sizes[3];
}

export function ShareCardArt({
  card,
  format = "story",
  scale = 1,
  powder,
  tone,
  look = {},
}: ShareCardArtProps) {
  const size = SHARE_CARD_SIZE[format];
  const L = LAYOUT[format];
  const row = format === "link";
  const u: Unit = (px) => px * scale;
  const width = size.width * scale;
  const height = size.height * scale;
  // The cloud sits behind the art: to the right on the link card, above the
  // words on the tall ones.
  const artX = row ? width - u(L.pad[1]) - u(L.art) / 2 : width / 2;
  const artY = row ? height / 2 : height * (format === "story" ? 0.36 : 0.38);
  return (
    <div
      style={flex({
        flexDirection: "column",
        width,
        height,
        padding: `${u(L.pad[0])}px ${u(L.pad[1])}px`,
        justifyContent: "space-between",
        color: K.salt,
        backgroundColor: K.ground,
        backgroundImage: `radial-gradient(circle at ${Math.round((artX / width) * 100)}% ${Math.round((artY / height) * 100)}%, ${K.glow} 0%, ${K.deep} 36%, ${K.ground} 74%)`,
        fontFamily: GEIST,
        overflow: "hidden",
        position: "relative",
      })}
    >
      {powder === undefined ? null : (
        <PowderStill
          cx={artX}
          cy={artY}
          height={height}
          progress={powder}
          tone={tone}
          width={width}
        />
      )}
      {row ? (
        <div style={flex({ flex: 1, alignItems: "stretch", gap: u(40) })}>
          <div
            style={flex({
              flex: 1,
              flexDirection: "column",
              justifyContent: "space-between",
            })}
          >
            <ClubHead card={card} L={L} look={look} u={u} />
            <Words L={L} card={card} look={look} u={u} />
            <Foot L={L} u={u} />
          </div>
          <div
            style={flex({
              width: u(L.art),
              alignItems: "center",
              justifyContent: "center",
            })}
          >
            <Centre L={L} card={card} look={look} u={u} />
          </div>
        </div>
      ) : (
        <div
          style={flex({
            flex: 1,
            flexDirection: "column",
            justifyContent: "space-between",
          })}
        >
          <ClubHead card={card} L={L} look={look} u={u} />
          <div
            style={flex({
              flexDirection: "column",
              alignItems: "center",
              gap: u(format === "story" ? 72 : 44),
            })}
          >
            <Centre L={L} card={card} look={look} u={u} />
            <Words L={L} card={card} centred look={look} u={u} />
          </div>
          <Foot L={L} u={u} />
        </div>
      )}
    </div>
  );
}

type Part = { card: ShareCard; look: ShareCardLook; L: Layout; u: Unit };

/** Night court or Salt, whichever reads on the colour. */
function inkOn(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const v = ((value >> shift) & 255) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
  return luminance > 0.36 ? K.ground : K.salt;
}

const hexOf = (colour?: string): string | undefined => {
  const value = colour?.trim().toLowerCase();
  return value && /^#[0-9a-f]{6}$/.test(value) && value !== SOLAR
    ? value
    : undefined;
};

function monogramOf(card: ShareCard, look: ShareCardLook): string {
  const given = look.clubMonogram?.trim();
  if (given) return given.slice(0, 3);
  const words = (card.club ?? "Duna").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : words[0]!)
    .slice(0, 2)
    .toUpperCase();
}

/** The club leads: its logo (or its monogram on its colour) and its name. */
function ClubHead({ card, look, L, u }: Part) {
  const colour = hexOf(look.clubColour) ?? K.glow;
  const tile = u(L.tile);
  return (
    <div style={flex({ alignItems: "center", gap: u(L.tile * 0.3) })}>
      {look.clubLogo ? (
        // An image renderer draws this, so it is a plain <img>.
        <img
          alt=""
          height={tile}
          src={look.clubLogo}
          style={{ objectFit: "contain", borderRadius: tile * 0.22 }}
          width={tile}
        />
      ) : card.club ? (
        <div
          style={flex({
            width: tile,
            height: tile,
            flexShrink: 0,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: tile * 0.26,
            backgroundColor: colour,
            color: inkOn(colour),
            fontFamily: JOST,
            fontSize: tile * 0.42,
            letterSpacing: "-0.015em",
          })}
        >
          {monogramOf(card, look)}
        </div>
      ) : null}
      <div
        style={flex({
          fontSize: u(L.club),
          lineHeight: 1.15,
          color: K.salt,
        })}
      >
        {card.club ?? "Duna"}
      </div>
    </div>
  );
}

/** The place in words, the team in large type, then event, division, date. */
function Words({ card, look, L, u, centred }: Part & { centred?: boolean }) {
  const kicker =
    look.kicker ??
    (card.place && (card.moment === "placed" || card.moment === "league-won")
      ? medalWords(card.place, look.shared)
      : undefined);
  const title = look.team ?? card.title;
  return (
    <div
      style={flex({
        flexDirection: "column",
        alignItems: centred ? "center" : "flex-start",
        gap: u(L.gap * 0.6),
      })}
    >
      {kicker ? (
        <div
          style={flex({
            fontSize: u(L.kicker),
            lineHeight: 1.1,
            color: K.dune,
          })}
        >
          {kicker}
        </div>
      ) : null}
      <div
        style={flex({
          // Jost never sets a numeral: a name with one is set in Geist.
          fontFamily: /\d/.test(title) ? GEIST : JOST,
          fontSize: u(titleSize(L.title, title) * (/\d/.test(title) ? 0.9 : 1)),
          lineHeight: 1.02,
          letterSpacing: "-0.015em",
          textAlign: centred ? "center" : "left",
          justifyContent: centred ? "center" : "flex-start",
        })}
      >
        {title}
      </div>
      {card.detail ? (
        <div
          style={flex({
            marginTop: u(L.gap * 0.3),
            fontSize: u(L.detail),
            lineHeight: 1.25,
            color: K.muted,
            textAlign: centred ? "center" : "left",
            justifyContent: centred ? "center" : "flex-start",
          })}
        >
          {card.detail}
        </div>
      ) : null}
    </div>
  );
}

/** Duna signs at the foot: the mark and the wordmark, locked up. */
function Foot({ L, u }: { L: Layout; u: Unit }) {
  const height = u(L.lockup);
  return (
    <div
      style={flex({
        justifyContent: "space-between",
        alignItems: "center",
      })}
    >
      <svg
        height={height}
        viewBox={`0 0 ${HORIZONTAL.width} ${HORIZONTAL.height}`}
        width={(height * HORIZONTAL.width) / HORIZONTAL.height}
      >
        <g
          fill={K.salt}
          transform={`translate(${-MARK_VIEWBOX.x} ${-MARK_VIEWBOX.y})`}
        >
          <rect height={NET.height} width={NET.width} x={NET.x} y={NET.y} />
          {CRESTS.map((d) => (
            <path d={d} key={d} />
          ))}
        </g>
        <g
          fill="none"
          stroke={K.salt}
          strokeLinecap="square"
          strokeWidth={WORDMARK_STROKE}
          transform={`translate(${HORIZONTAL.wordmarkX} 0) scale(${HORIZONTAL.wordmarkScale})`}
        >
          {WORDMARK_SHAPES.circles.map((circle) => (
            <circle
              cx={circle.cx}
              cy={circle.cy}
              key={circle.cx}
              r={circle.r}
            />
          ))}
          {WORDMARK_SHAPES.paths.map((d) => (
            <path d={d} key={d} />
          ))}
        </g>
      </svg>
      {L.tagline ? (
        <div style={flex({ fontSize: u(L.tagline), color: K.dune })}>
          Meet you at the net.
        </div>
      ) : null}
    </div>
  );
}

function Centre({ card, look, L, u }: Part) {
  if (
    (card.moment === "placed" || card.moment === "league-won") &&
    card.place
  ) {
    return medalFor(card.place) ? (
      <MedalArt
        numeralFont={GEIST}
        place={card.place}
        ribbon={hexOf(look.clubColour)}
        size={u(L.medal)}
      />
    ) : (
      <div
        style={flex({
          padding: `${u(L.medal * 0.07)}px ${u(L.medal * 0.2)}px`,
          borderRadius: u(999),
          border: `${u(3)}px solid ${K.line}`,
          backgroundColor: "rgba(255,255,255,0.06)",
          fontSize: u(L.medal * 0.3),
        })}
      >
        {ordinal(card.place)}
      </div>
    );
  }
  if (card.moment === "membership" && card.memberNumber) {
    return (
      <div
        style={flex({
          flexDirection: "column",
          gap: u(L.gap * 0.6),
          padding: u(L.gap * 1.6),
          borderRadius: u(L.gap * 1.3),
          border: `${u(2)}px solid ${K.line}`,
          backgroundColor: "rgba(255,255,255,0.08)",
        })}
      >
        <div style={flex({ fontSize: u(L.detail), color: K.dune })}>Member</div>
        <div
          style={flex({
            fontFamily: GEIST,
            fontWeight: 600,
            fontSize: u(L.kicker * 1.7),
          })}
        >
          {`No. ${String(card.memberNumber).padStart(4, "0")}`}
        </div>
      </div>
    );
  }
  if (card.sides.length > 0) return <Sides L={L} card={card} u={u} />;
  return <Crest u={u} width={L.medal * 0.6} />;
}

/** "18-21, 21-17" as points per set for each side. */
function setsOf(score: string | undefined): readonly [number[], number[]] {
  const own: number[] = [];
  const other: number[] = [];
  for (const set of score?.split(",") ?? []) {
    const [a, b] = set.trim().split(/[–-]/).map(Number);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return [[], []];
    own.push(a!);
    other.push(b!);
  }
  return [own, other];
}

/** The scoreboard: each side on a line of its own, its sets beside it. */
function Sides({ card, L, u }: { card: ShareCard; L: Layout; u: Unit }) {
  const many = card.sides.some((side) => side.people.length > 2);
  // The link card's scoreboard is a narrow column: smaller names, two lines.
  const name = L.detail * (L === LAYOUT.link ? 0.84 : many ? 0.9 : 1.06);
  const sets = setsOf(card.score);
  return (
    <div
      style={flex({
        flexDirection: "column",
        gap: u(L.gap * 0.6),
        width: "100%",
        maxWidth: u(L.art),
      })}
    >
      {card.sides.map((side, index) => {
        const people = side.people
          .map((person) =>
            person.rating === undefined
              ? person.name
              : `${person.name} ${person.rating.toFixed(1)}`,
          )
          .join(" / ");
        const points = sets[index as 0 | 1] ?? [];
        const against = sets[index === 0 ? 1 : 0] ?? [];
        return (
          <div
            key={index}
            style={flex({
              alignItems: "center",
              justifyContent: "space-between",
              gap: u(L.gap),
              padding: `${u(L.gap * 0.8)}px ${u(L.gap * 1.1)}px`,
              borderRadius: u(L.gap),
              backgroundColor:
                index === 0
                  ? "rgba(255,255,255,0.14)"
                  : "rgba(255,255,255,0.06)",
              border: `${u(2)}px solid ${index === 0 ? K.dune : K.line}`,
            })}
          >
            <div
              style={flex({
                flex: 1,
                flexDirection: "column",
                gap: u(4),
                minWidth: 0,
              })}
            >
              {side.name ? (
                <div
                  style={flex({
                    fontFamily: /\d/.test(side.name) ? GEIST : JOST,
                    fontSize: u(name * 1.08),
                    lineHeight: 1.1,
                  })}
                >
                  {side.name}
                </div>
              ) : null}
              {people ? (
                <div
                  style={flex({
                    fontSize: u(side.name ? name * 0.8 : name),
                    lineHeight: 1.2,
                    color: side.name ? K.muted : K.salt,
                  })}
                >
                  {people}
                </div>
              ) : null}
            </div>
            {points.length ? (
              <div
                style={flex({
                  gap: u(L.gap * 0.7),
                  fontFamily: GEIST,
                  fontWeight: 600,
                  fontSize: u(name * 1.2),
                })}
              >
                {points.map((value, set) => (
                  <div
                    key={set}
                    style={flex({
                      color: value > (against[set] ?? 0) ? K.salt : K.muted,
                      opacity: value > (against[set] ?? 0) ? 1 : 0.72,
                    })}
                  >
                    {String(value)}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function Crest({ u, width }: { u: Unit; width: number }) {
  // The Duna mark: the net and three crests.
  return (
    <svg
      height={u((width * MARK_VIEWBOX.height) / MARK_VIEWBOX.width)}
      viewBox={`${MARK_VIEWBOX.x} ${MARK_VIEWBOX.y} ${MARK_VIEWBOX.width} ${MARK_VIEWBOX.height}`}
      width={u(width)}
    >
      <rect
        fill={K.dune}
        height={NET.height}
        width={NET.width}
        x={NET.x}
        y={NET.y}
      />
      {CRESTS.map((d) => (
        <path d={d} fill={K.dune} key={d} />
      ))}
    </svg>
  );
}
