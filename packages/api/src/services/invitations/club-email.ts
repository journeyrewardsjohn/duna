/**
 * The frame every invitation email shares: the club's picture and logo, one
 * headline, a few lines, the facts, one button. Mail apps know no variables,
 * no video and no SVG, so the tokens are written out, a film is shown by its
 * cover, and a logo that is only an SVG becomes the club's initial on its
 * colour. Pure: a preview is the email itself.
 */

/** Tideline tokens, written out. */
const INK = "#0E1A22";
const GROUND = "#F4F2EC";
const MUTED = "#55626B";
const LINE = "#E4E0D6";
const FONT =
  "Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

const escape = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** One line, so a name can never start a new header or paragraph. */
export const line = (value: string, max = 120): string =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/** An image a mail app can draw: https, and not an SVG. */
export function mailImage(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !/\.svgz?$/i.test(parsed.pathname)
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

/** Salt-white or ink, whichever reads on the club's colour. */
function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map(
    (at) => Number.parseInt(color.slice(at, at + 2), 16) / 255,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55 ? INK : "#fff";
}

export interface ClubEmailLook {
  readonly name: string;
  readonly logoUrl?: string;
  readonly primaryColor?: string;
  /** The club's own picture, or the cover of its film. */
  readonly coverUrl?: string;
}

export interface ClubEmail {
  readonly subject: string;
  readonly club: ClubEmailLook;
  readonly title: string;
  /** Paragraphs in order; the last is quieter. */
  readonly paragraphs: readonly string[];
  readonly details: readonly (readonly [string, string])[];
  readonly button: string;
  readonly link: string;
  readonly note?: string;
  readonly footer: string;
}

function logoHtml(club: ClubEmailLook): string {
  const logo = mailImage(club.logoUrl);
  if (logo) {
    return `<img src="${escape(logo)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;object-fit:contain;border-radius:14px">`;
  }
  const color = /^#[\da-f]{6}$/i.test(club.primaryColor ?? "")
    ? club.primaryColor!
    : INK;
  return `<div style="width:56px;height:56px;border-radius:14px;background:${color};color:${inkOn(color)};font:500 22px/56px ${FONT};text-align:center">${escape(club.name.slice(0, 1).toUpperCase())}</div>`;
}

export function clubEmail(input: ClubEmail): {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
} {
  const { paragraphs, details } = input;
  const text = [
    ...paragraphs.flatMap((paragraph) => [paragraph, ""]),
    ...details.map(([label, value]) => `${label}: ${value}`),
    ...(details.length ? [""] : []),
    `${input.button}: ${input.link}`,
    "",
    ...(input.note ? [input.note, ""] : []),
    input.footer,
  ].join("\n");

  const cover = mailImage(input.club.coverUrl);
  const rows = details
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:12px 0;${index ? `border-top:1px solid ${LINE};` : ""}font:400 14px/20px ${FONT};color:${MUTED};width:88px">${escape(label)}</td><td style="padding:12px 0;${index ? `border-top:1px solid ${LINE};` : ""}font:500 15px/20px ${FONT};color:${INK}">${escape(value)}</td></tr>`,
    )
    .join("");
  const words = paragraphs
    .map(
      (paragraph, index) =>
        `<p style="margin:${index === 0 ? 16 : index === paragraphs.length - 1 ? 12 : 8}px 0 0;font:400 16px/25px ${FONT};color:${index === paragraphs.length - 1 && index > 0 ? MUTED : INK}">${escape(paragraph)}</p>`,
    )
    .join("\n");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(input.subject)}</title></head>
<body style="margin:0;background:${GROUND}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GROUND}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:24px">${cover ? `<tr><td><img src="${escape(cover)}" width="520" alt="" style="display:block;width:100%;height:auto;max-height:260px;object-fit:cover;border-radius:24px 24px 0 0"></td></tr>` : ""}<tr><td style="padding:32px">
${logoHtml(input.club)}
<h1 style="margin:24px 0 0;font:500 26px/32px Jost,${FONT};letter-spacing:-0.015em;color:${INK}">${escape(input.title)}</h1>
${words}
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}">${rows}</table>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px"><tr><td align="center" bgcolor="${INK}" style="border-radius:16px"><a href="${escape(input.link)}" style="display:block;padding:18px 24px;font:500 16px/20px ${FONT};color:#fff;text-decoration:none">${escape(input.button)}</a></td></tr></table>
${input.note ? `<p style="margin:16px 0 0;font:400 14px/20px ${FONT};color:${MUTED};text-align:center">${escape(input.note)}</p>` : ""}
</td></tr></table>
<p style="max-width:456px;margin:20px auto 0;font:400 12px/18px ${FONT};color:${MUTED};text-align:center">${escape(input.footer)}</p>
</td></tr></table>
</body></html>`;
  return { subject: input.subject, html, text };
}
