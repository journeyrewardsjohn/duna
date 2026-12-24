/**
 * Opens the files directors send. A spreadsheet is read here, cell by cell;
 * a document or a photo is handed to the reader (./reader.ts). The bytes are
 * untrusted: sizes are checked before anything is unpacked, nothing is
 * evaluated, and the file itself is never stored.
 */
import {
  CLUB_ROSTER_LIMITS,
  readDelimitedRows,
  type RosterSheet,
} from "@duna/core/club-roster";
import { strFromU8, unzipSync } from "fflate";

export type RosterFile =
  | { readonly kind: "sheets"; readonly sheets: readonly RosterSheet[] }
  | {
      readonly kind: "document";
      readonly mediaType: string;
      readonly dataUrl: string;
    }
  | { readonly kind: "refused"; readonly note: string };

/** What one workbook may unpack to: a roster is far below, a bomb is not. */
const UNPACKED_MAX = 40_000_000;

const starts = (bytes: Uint8Array, ...magic: number[]) =>
  magic.every((byte, index) => bytes[index] === byte);

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const unescape = (text: string): string =>
  text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi,
    (whole, decimal?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name.toLowerCase()]!;
      const code = decimal ? Number(decimal) : Number.parseInt(hex!, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );

/** The words in a string item, without phonetic readings. */
const textOf = (xml: string): string =>
  [
    ...xml
      .replace(/<rPh\b[\s\S]*?<\/rPh>/g, "")
      .matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g),
  ]
    .map((match) => unescape(match[1]!))
    .join("");

/** "AB12" is column 27. */
function columnOf(reference: string): number {
  let column = 0;
  for (const letter of /^[A-Z]{1,3}/.exec(reference)?.[0] ?? "") {
    column = column * 26 + letter.charCodeAt(0) - 64;
  }
  return column - 1;
}

const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

function readWorkbook(bytes: Uint8Array): RosterSheet[] | undefined {
  let unpacked = 0;
  let tooLarge = false;
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (
        !/^xl\/(?:workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/i.test(
          name,
        )
      ) {
        return false;
      }
      unpacked += originalSize;
      if (unpacked > UNPACKED_MAX) tooLarge = true;
      return !tooLarge;
    },
  });
  if (tooLarge) return undefined;
  const xml = (path: string): string => {
    const found = Object.entries(files).find(
      ([name]) => name.toLowerCase() === path.toLowerCase(),
    );
    // Some exporters write <x:row>; the prefix says nothing.
    return found
      ? strFromU8(found[1]).replace(/<(\/?)[a-zA-Z0-9]+:/g, "<$1")
      : "";
  };
  const shared = [
    ...xml("xl/sharedStrings.xml").matchAll(
      /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\s*\/>/g,
    ),
  ].map((match) => textOf(match[1] ?? ""));
  const targets = new Map(
    [
      ...xml("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\s[^>]*>/g),
    ].map(([tag]) => [attribute(tag, "Id"), attribute(tag, "Target")]),
  );
  // Relationship ids lose their prefix's meaning, not their name: r:id.
  const sheets = [
    ...xml("xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g),
  ].flatMap(([tag]) => {
    if (/hidden/i.test(attribute(tag, "state") ?? "")) return [];
    const target = targets.get(
      attribute(tag, "r:id") ?? /\s\w+:id="([^"]*)"/.exec(tag)?.[1],
    );
    if (!target) return [];
    return [
      {
        name: unescape(attribute(tag, "name") ?? "Sheet"),
        path: target.startsWith("/") ? target.slice(1) : `xl/${target}`,
      },
    ];
  });
  return sheets.slice(0, CLUB_ROSTER_LIMITS.sheets).map(({ name, path }) => {
    const rows: string[][] = [];
    for (const [, body = ""] of xml(path).matchAll(
      /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g,
    )) {
      if (rows.length >= CLUB_ROSTER_LIMITS.rowsPerSheet) break;
      const cells: string[] = [];
      for (const [, attributes = "", inner = ""] of body.matchAll(
        /<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g,
      )) {
        const column = columnOf(attribute(attributes, "r") ?? "");
        const at = column >= 0 ? column : cells.length;
        if (at >= CLUB_ROSTER_LIMITS.columns) continue;
        const type = attribute(attributes, "t");
        const value = /<v(?:\s[^>]*)?>([^<]*)<\/v>/.exec(inner)?.[1] ?? "";
        while (cells.length < at) cells.push("");
        cells[at] =
          type === "s"
            ? (shared[Number(value)] ?? "")
            : type === "inlineStr"
              ? textOf(inner)
              : type === "e"
                ? ""
                : type === "b"
                  ? value === "1"
                    ? "Yes"
                    : "No"
                  : unescape(value);
      }
      rows.push(cells);
    }
    return { name, rows };
  });
}

const IMAGES: readonly (readonly [string, (bytes: Uint8Array) => boolean])[] = [
  ["image/png", (bytes) => starts(bytes, 0x89, 0x50, 0x4e, 0x47)],
  ["image/jpeg", (bytes) => starts(bytes, 0xff, 0xd8, 0xff)],
  [
    "image/webp",
    (bytes) =>
      starts(bytes, 0x52, 0x49, 0x46, 0x46) &&
      starts(bytes.subarray(8), 0x57, 0x45, 0x42, 0x50),
  ],
];

/** Decided by what the bytes are; the name only says which team. */
export function openRosterFile(name: string, content: string): RosterFile {
  const bytes = new Uint8Array(Buffer.from(content, "base64"));
  if (bytes.length === 0) {
    return { kind: "refused", note: "This file is empty." };
  }
  if (starts(bytes, 0x25, 0x50, 0x44, 0x46)) {
    return {
      kind: "document",
      mediaType: "application/pdf",
      dataUrl: `data:application/pdf;base64,${content}`,
    };
  }
  const image = IMAGES.find(([, is]) => is(bytes))?.[0];
  if (image) {
    return {
      kind: "document",
      mediaType: image,
      dataUrl: `data:${image};base64,${content}`,
    };
  }
  if (starts(bytes, 0x50, 0x4b)) {
    try {
      const sheets = readWorkbook(bytes);
      if (!sheets) {
        return {
          kind: "refused",
          note: "This workbook is too large. Send only the sheets with rosters.",
        };
      }
      if (sheets.length > 0) return { kind: "sheets", sheets };
    } catch {
      // Not a workbook, or a damaged one: said below.
    }
    return {
      kind: "refused",
      note: "Duna can't open this file. Save it as an Excel workbook, a CSV or a PDF.",
    };
  }
  if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) {
    return {
      kind: "refused",
      note: "This is an older Office file. Save it as .xlsx, CSV or PDF and send it again.",
    };
  }
  if (/\.hei[cf]$/i.test(name)) {
    return {
      kind: "refused",
      note: "Duna can't open HEIC photos yet. Send a screenshot or a JPEG.",
    };
  }
  let text: string;
  try {
    const encoding = starts(bytes, 0xff, 0xfe)
      ? "utf-16le"
      : starts(bytes, 0xfe, 0xff)
        ? "utf-16be"
        : "utf-8";
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    // Excel on Windows still writes CSV in its own code page.
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008]/.test(text)) {
    return {
      kind: "refused",
      note: "Duna can't read this kind of file. Send a spreadsheet, a PDF or a photo.",
    };
  }
  return { kind: "sheets", sheets: [{ name, rows: readDelimitedRows(text) }] };
}
