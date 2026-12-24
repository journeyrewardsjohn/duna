/**
 * What an MP4 holds, read from its own header: how long it runs, the size
 * and format of its picture. Only box headers and a few fixed fields are
 * read; nothing is decoded or run.
 */
export interface Mp4Summary {
  readonly seconds: number;
  /** As shown: a phone video turned on its side has these swapped back. */
  readonly width: number;
  readonly height: number;
  /** The four-letter name of the picture's format; `avc1` is H.264. */
  readonly codec: string;
}

interface Box {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl"]);

/** The boxes in a range; stops at the first one that does not fit. */
function boxes(view: DataView, start: number, end: number): Box[] {
  const found: Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) break;
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) break;
    found.push({
      type: fourCc(view, at + 4),
      start: at + header,
      end: at + size,
    });
    at += size;
  }
  return found;
}

function fourCc(view: DataView, at: number) {
  return String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3),
  );
}

function find(view: DataView, within: Box, ...path: string[]): Box | undefined {
  let box: Box | undefined = within;
  for (const type of path) {
    if (!box || !CONTAINERS.has(box.type)) return undefined;
    box = boxes(view, box.start, box.end).find((item) => item.type === type);
  }
  return box;
}

/** Undefined when it is not an MP4 with one readable picture track. */
export function readMp4(bytes: Uint8Array): Mp4Summary | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const moov = boxes(view, 0, bytes.length).find(
      (box) => box.type === "moov",
    );
    if (!moov) return undefined;
    const mvhd = find(view, moov, "mvhd");
    if (!mvhd) return undefined;
    const long = view.getUint8(mvhd.start) === 1;
    const timescale = view.getUint32(mvhd.start + (long ? 20 : 12));
    const duration = long
      ? Number(view.getBigUint64(mvhd.start + 24))
      : view.getUint32(mvhd.start + 16);
    if (!timescale) return undefined;

    for (const trak of boxes(view, moov.start, moov.end)) {
      if (trak.type !== "trak") continue;
      const hdlr = find(view, trak, "mdia", "hdlr");
      if (!hdlr || fourCc(view, hdlr.start + 8) !== "vide") continue;
      const tkhd = find(view, trak, "tkhd");
      const stsd = find(view, trak, "mdia", "minf", "stbl", "stsd");
      if (!tkhd || !stsd) return undefined;
      // The matrix, then width and height, end the box (16.16 fixed point).
      const width = view.getUint32(tkhd.end - 8) / 65_536;
      const height = view.getUint32(tkhd.end - 4) / 65_536;
      const turned = view.getInt32(tkhd.end - 44) === 0;
      return {
        seconds: duration / timescale,
        width: Math.round(turned ? height : width),
        height: Math.round(turned ? width : height),
        codec: fourCc(view, stsd.start + 12),
      };
    }
    return undefined;
  } catch {
    // A field ran past the end of the file.
    return undefined;
  }
}
