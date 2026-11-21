import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";

function ffmpegBinary() {
  if (!ffmpegPath) throw new Error("ffmpeg is not available.");
  return ffmpegPath;
}

function runFfmpeg(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    execFile(ffmpegBinary(), args, { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error) reject(new Error(stderr?.trim() || error.message));
      else resolve();
    });
  });
}

export async function replaceVideoAudio(video: Buffer, audio: Buffer) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mux-"));
  const videoPath = path.join(dir, "in.mp4");
  const audioPath = path.join(dir, "in.mp3");
  const out = path.join(dir, "out.mp4");
  await writeFile(videoPath, video);
  await writeFile(audioPath, audio);
  const args = ["-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-shortest", "-movflags", "+faststart", out];
  try {
    try {
      await runFfmpeg(["-y", "-i", videoPath, "-i", audioPath, "-c:v", "copy", ...args]);
    } catch {
      await runFfmpeg(["-y", "-i", videoPath, "-i", audioPath, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", ...args]);
    }
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function tailVideoBuffer(buffer: Buffer, seconds = 5) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "tail-"));
  const input = path.join(dir, "in.mp4");
  const out = path.join(dir, "tail.mp4");
  await writeFile(input, buffer);
  try {
    await runFfmpeg([
      "-y",
      "-sseof",
      `-${Math.max(1, seconds)}`,
      "-i",
      input,
      "-t",
      String(Math.max(1, seconds)),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function clipVideoPieces(pieces: { buffer: Buffer; start: number; end: number }[], minPiece = 2, maxPieces = 4) {
  const clean = pieces.filter((piece) => piece.end - piece.start >= minPiece).slice(0, maxPieces);
  if (!clean.length) throw new Error("No clip is long enough.");
  const dir = await mkdtemp(path.join(os.tmpdir(), "clips-"));
  try {
    const files: string[] = [];
    for (let index = 0; index < clean.length; index += 1) {
      const piece = clean[index];
      const input = path.join(dir, `in-${index}.mp4`);
      const out = path.join(dir, `clip-${index}.mp4`);
      await writeFile(input, piece.buffer);
      await runFfmpeg([
        "-y",
        "-ss",
        piece.start.toFixed(2),
        "-i",
        input,
        "-t",
        (piece.end - piece.start).toFixed(2),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "28",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        out,
      ]);
      files.push(out);
    }
    if (files.length === 1) return await readFile(files[0]);
    return await concatVideoFiles(files);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
export async function cutVoiceClip(buffer: Buffer, ranges: { start: number; end: number }[]) {
  const clean = ranges.filter((range) => range.end - range.start >= 0.3);
  const total = clean.reduce((sum, range) => sum + (range.end - range.start), 0);
  if (total < 2.9) throw new Error("That speaking cut is too short.");
  if (clean.length === 1) return cutSpokenClip(buffer, clean[0].start, clean[0].end);
  return clipVideoPieces(
    clean.map((range) => ({ buffer, start: range.start, end: range.end })),
    0.3,
    8,
  );
}

export async function cutSpokenClip(buffer: Buffer, start: number, end: number) {
  const length = Math.min(4, end - start);
  if (length < 1) throw new Error("That speaking cut is too short.");
  const dir = await mkdtemp(path.join(os.tmpdir(), "voice-"));
  const input = path.join(dir, "in.mp4");
  const out = path.join(dir, "clip.mp4");
  await writeFile(input, buffer);
  try {
    await runFfmpeg([
      "-y",
      "-ss",
      Math.max(0, start).toFixed(2),
      "-i",
      input,
      "-t",
      length.toFixed(2),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function clipVideoBuffer(buffer: Buffer, ranges: { start: number; end: number }[]) {
  const clean = ranges.filter((range) => range.end - range.start >= 2).slice(0, 4);
  if (!clean.length) return tailVideoBuffer(buffer, 7);
  return clipVideoPieces(clean.map((range) => ({ buffer, start: range.start, end: range.end })));
}

export async function sliceVideoBuffer(buffer: Buffer, start: number, end?: number) {
  const span = end === undefined ? undefined : end - start;
  if (span !== undefined && span < 0.12) return null;
  const dir = await mkdtemp(path.join(os.tmpdir(), "slice-"));
  const input = path.join(dir, "in.mp4");
  const out = path.join(dir, "out.mp4");
  await writeFile(input, buffer);
  const args = ["-y", "-i", input, "-ss", Math.max(0, start).toFixed(3)];
  if (span !== undefined) args.push("-t", Math.max(0.12, span).toFixed(3));
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", out);
  try {
    await runFfmpeg(args);
    const file = await readFile(out);
    return file.length > 1200 ? file : null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function compressVideoBuffer(buffer: Buffer) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "compact-"));
  const input = path.join(dir, "in.mp4");
  const out = path.join(dir, "out.mp4");
  await writeFile(input, buffer);
  try {
    await runFfmpeg([
      "-y",
      "-i",
      input,
      "-vf",
      "scale=640:-2",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "32",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function spliceVideoBuffer(source: Buffer, start: number, end: number, insert: Buffer, mode: "edit" | "add") {
  const parts: Buffer[] = [];
  if (start >= 0.2) {
    const before = await sliceVideoBuffer(source, 0, start);
    if (!before) throw new Error("Couldn't keep the opening of the video.");
    parts.push(before);
  }
  if (mode === "add") {
    const kept = await sliceVideoBuffer(source, start, end);
    if (!kept) throw new Error("Couldn't keep the selected moment.");
    parts.push(kept);
  }
  parts.push(insert);
  const after = await sliceVideoBuffer(source, end);
  if (after) parts.push(after);
  if (parts.length === 1) return parts[0];
  return concatVideoBuffers(parts);
}

export async function concatVideoBuffers(buffers: Buffer[]) {
  if (buffers.length < 2) throw new Error("Need at least two videos to join.");
  const dir = await mkdtemp(path.join(os.tmpdir(), "parts-"));
  try {
    const files: string[] = [];
    for (let index = 0; index < buffers.length; index += 1) {
      const file = path.join(dir, `part-${index}.mp4`);
      await writeFile(file, buffers[index]);
      files.push(file);
    }
    return await concatVideoFiles(files);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function probeMedia(file: string) {
  return new Promise<string>((resolve) => {
    execFile(ffmpegBinary(), ["-hide_banner", "-i", file], { timeout: 30_000 }, (_error, _stdout, stderr) => {
      resolve(stderr || "");
    });
  });
}

function mediaSeconds(info: string) {
  const clock = info.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!clock) return 0;
  return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
}

function concatListLine(file: string) {
  return `file '${file.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`;
}

async function frameExists(file: string, second: number, dest: string) {
  await runFfmpeg(["-y", "-i", file, "-ss", Math.max(0, second).toFixed(2), "-frames:v", "1", "-update", "1", dest]);
  const frame = await readFile(dest);
  if (frame.length < 500) throw new Error("Joined video has no picture at the end.");
}

async function concatVideoFiles(files: string[]) {
  if (files.length < 2) throw new Error("Need at least two videos to join.");
  const dir = await mkdtemp(path.join(os.tmpdir(), "join-"));
  const out = path.join(dir, "joined.mp4");
  const info = await Promise.all(files.map((file) => probeMedia(file)));
  const tail = Math.max(0.4, info.reduce((sum, item) => sum + mediaSeconds(item), 0) - 1);
  try {
    try {
      const normalized: string[] = [];
      for (let index = 0; index < files.length; index += 1) {
        const file = path.join(dir, `norm-${index}.mp4`);
        await runFfmpeg(["-y", "-i", files[index], "-c", "copy", "-video_track_timescale", "90000", file]);
        normalized.push(file);
      }
      await writeFile(path.join(dir, "list.txt"), normalized.map(concatListLine).join("\n"), "utf8");
      await runFfmpeg(["-y", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"), "-c", "copy", "-movflags", "+faststart", out]);
      await frameExists(out, tail, path.join(dir, "tail.jpg"));
    } catch {
      const filters: string[] = [];
      const labels: string[] = [];
      for (let index = 0; index < files.length; index += 1) {
        filters.push(`[${index}:v:0]setpts=PTS-STARTPTS,fps=24,format=yuv420p[v${index}]`);
        if (/Audio:/.test(info[index])) {
          filters.push(`[${index}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${index}]`);
        } else {
          filters.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${Math.max(0.2, mediaSeconds(info[index]) || 1).toFixed(3)},asetpts=PTS-STARTPTS[a${index}]`);
        }
        labels.push(`[v${index}][a${index}]`);
      }
      filters.push(`${labels.join("")}concat=n=${files.length}:v=1:a=1[v][a]`);
      await runFfmpeg([
        "-y",
        ...files.flatMap((file) => ["-i", file]),
        "-filter_complex",
        filters.join(";"),
        "-map",
        "[v]",
        "-map",
        "[a]",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-movflags",
        "+faststart",
        out,
      ]);
    }
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
