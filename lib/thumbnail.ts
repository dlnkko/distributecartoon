import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";

function ffmpegBinary() {
  if (!ffmpegPath) throw new Error("ffmpeg is not available.");
  return ffmpegPath;
}

export async function jpegFrame(input: string) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "thumb-"));
  const out = path.join(dir, "thumb.jpg");
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        ffmpegBinary(),
        ["-y", "-ss", "0.2", "-i", input, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "7", out],
        { timeout: 25_000, maxBuffer: 4 * 1024 * 1024 },
        (error, _stdout, stderr) => {
          if (error) reject(new Error(stderr?.trim() || error.message));
          else resolve();
        },
      );
    });
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
