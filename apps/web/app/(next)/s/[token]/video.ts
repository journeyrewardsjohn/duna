import "server-only";

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MomentsCard } from "@duna/api";
import ffmpegPath from "ffmpeg-static";
import { MOMENT_VIDEO } from "@/lib/moment-share";
import { momentFrames } from "./frames";
import {
  momentVideoKey,
  readMomentVideo,
  writeMomentVideo,
  type MomentVideoKey,
} from "./video-store";

/**
 * The link preview's video: a short, silent H.264 MP4 of the moment (the
 * powder blooms and thins, then the card rests), in the form Messages plays
 * by itself in a link preview: `yuv420p`, the index at the front of the file
 * (`faststart`) and no sound track. Made from the same frames as the GIF, at
 * the link card's size; frames are blended up to a smooth rate, which suits a
 * cloud.
 */
function encode(frames: readonly Buffer[]): Promise<Uint8Array> {
  const { width, height, sourceFps, fps, restSeconds } = MOMENT_VIDEO;
  return (async () => {
    const binary: string | null = ffmpegPath;
    if (!binary) throw new Error("The video encoder is not installed.");
    const directory = await mkdtemp(path.join(tmpdir(), "duna-moment-"));
    const output = path.join(directory, "card.mp4");
    try {
      await new Promise<void>((resolve, reject) => {
        const encoder = spawn(
          binary,
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgba",
            "-s",
            `${width}x${height}`,
            "-framerate",
            String(sourceFps),
            "-i",
            "pipe:0",
            "-vf",
            [
              // The rest first: held frames blend to themselves.
              `tpad=stop_mode=clone:stop_duration=${restSeconds}`,
              `framerate=fps=${fps}`,
              "format=yuv420p",
            ].join(","),
            "-c:v",
            "libx264",
            "-profile:v",
            "main",
            "-level",
            "3.1",
            "-preset",
            "veryfast",
            "-crf",
            "24",
            "-an",
            "-movflags",
            "+faststart",
            output,
          ],
          { stdio: ["pipe", "ignore", "pipe"] },
        );
        let problem = "";
        encoder.stderr.on("data", (chunk: Buffer) => {
          problem = (problem + chunk.toString()).slice(-600);
        });
        encoder.on("error", reject);
        encoder.on("close", (code) =>
          code === 0
            ? resolve()
            : reject(
                new Error(`The video encoder stopped (${code}): ${problem}`),
              ),
        );
        // A closed pipe is reported by `close` above.
        encoder.stdin.on("error", () => undefined);
        for (const frame of frames) encoder.stdin.write(frame);
        encoder.stdin.end();
      });
      return new Uint8Array(await readFile(output));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  })();
}

const making = new Map<string, Promise<Uint8Array>>();

/**
 * This share's video: read from where it is kept, or made now (once, even
 * when two requests arrive together) and kept.
 */
export async function momentVideo(
  token: string,
  card: MomentsCard,
): Promise<{ bytes: Uint8Array; key: MomentVideoKey }> {
  const key = momentVideoKey(token, card);
  const kept = await readMomentVideo(key);
  if (kept) return { bytes: kept, key };
  let made = making.get(key.pathname);
  if (!made) {
    made = (async () => {
      const bytes = await encode(await momentFrames(card, MOMENT_VIDEO));
      await writeMomentVideo(key, bytes);
      return bytes;
    })();
    making.set(key.pathname, made);
    void made.catch(() => undefined).finally(() => making.delete(key.pathname));
  }
  return { bytes: await made, key };
}
