import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import OpenAI, { toFile } from "openai";
import { getSecrets } from "./config";

import { createId } from "./ids";
import { readPublicFile } from "./assets";
import type { Project, Scene, Song, SongBeat, SongLine, SongPerformance, SongWord } from "./types";

export const SONG_MIN_SECONDS = 4;

export function songLipsync(song?: { performance?: SongPerformance } | null) {
  return song?.performance === "lipsync";
}

// Cuts of 2 or 3 seconds that add up to the song. A 30s part is ten 3s cuts.
export function songCutSeconds(totalSeconds: number): number[] {
  let left = Math.max(4, Math.round(totalSeconds));
  const cuts: number[] = [];
  while (left > 3) {
    const next = left % 3 === 1 ? 2 : 3;
    cuts.push(next);
    left -= next;
  }
  if (left > 0) cuts.push(left);
  if (cuts.length > 1 && cuts[cuts.length - 1] < 2) {
    const extra = cuts.pop() || 0;
    cuts[cuts.length - 1] += extra;
  }
  return cuts;
}

export function lyricForWindow(
  song: { lyrics?: string; durationSeconds?: number; words?: SongWord[] },
  start: number,
  end: number,
) {
  const words = song.words || [];
  if (words.length) {
    return words
      .filter((word) => word.end > start + 0.04 && word.start < end - 0.02)
      .map((word) => word.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }
  const all = (song.lyrics || "").split(/\s+/).filter(Boolean);
  if (!all.length) return "";
  const total = Math.max(1, song.durationSeconds || end);
  const from = Math.min(all.length - 1, Math.floor((start / total) * all.length));
  const to = Math.max(from + 1, Math.min(all.length, Math.ceil((end / total) * all.length)));
  return all.slice(from, to).join(" ");
}

const SONG_CAMERAS = ["Wide shot", "Medium shot", "Close-up", "Low angle", "High angle", "Tracking shot", "Insert", "Full shot", "Dutch angle", "Overhead"];

function heardCuts(song: Song): Array<{ seconds: number; text: string }> | null {
  if (!songLipsync(song) || !song.lines?.length) return null;
  const rows: Array<{ seconds: number; text: string }> = [];
  for (const clip of song.clips) {
    const local = song.lines.filter((line) => line.part === clip.index).sort((a, b) => a.start - b.start);
    const piece = local.map((line) => ({
      seconds: Math.min(3, Math.max(2, Math.round(line.end - line.start) || 3)),
      text: line.text.trim(),
    }));
    rows.push(...fitCuts(piece.length ? piece : songCutSeconds(clip.durationSeconds).map((seconds) => ({ seconds, text: "" })), Math.round(clip.durationSeconds)));
  }
  return rows.length ? rows : null;
}

function fitCuts(rows: Array<{ seconds: number; text: string }>, target: number) {
  const next = rows.map((row) => ({ ...row, seconds: Math.min(3, Math.max(2, Math.round(row.seconds) || 2)) }));
  if (!next.length) return songCutSeconds(target).map((seconds) => ({ seconds, text: "" }));
  const sum = () => next.reduce((total, row) => total + row.seconds, 0);
  for (let guard = 0; sum() > target && guard < 40; guard += 1) {
    const index = [...next.keys()].reverse().find((item) => next[item].seconds > 2);
    if (index == null) break;
    next[index].seconds -= 1;
  }
  for (let guard = 0; sum() < target && guard < 40; guard += 1) {
    const index = next.findIndex((row) => row.seconds < 3);
    if (index >= 0) {
      next[index].seconds += 1;
      continue;
    }
    const add = Math.min(3, target - sum());
    if (add < 2) {
      next[next.length - 1].seconds += add;
      break;
    }
    next.push({ seconds: add, text: "" });
  }
  return next;
}

function beatOfScene(scene: Scene) {
  const match = /^\s*(?:beat|row)\s*(\d+)/i.exec(scene.title || "");
  return match ? Number(match[1]) - 1 : -1;
}

// With a brief timeline, each cut takes the scenes the plan wrote for the beat
// playing at that moment of the song, so the picture lands on the brief's clock.
export function briefScenePicker(beats: SongBeat[], source: Scene[]) {
  const tags = source.map(beatOfScene);
  if (!beats.length || !source.length || tags.every((tag) => tag < 0)) return null;
  const byBeat = beats.map((_, beat) => source.filter((_, index) => tags[index] === beat));
  const used = beats.map(() => 0);
  return (start: number, seconds: number) => {
    const middle = start + seconds / 2;
    let beat = beats.findIndex((item) => middle >= item.start && middle < item.end);
    if (beat < 0) beat = middle < beats[0].start ? 0 : beats.length - 1;
    const turn = used[beat];
    used[beat] += 1;
    const pool = byBeat[beat];
    if (pool.length) return { from: pool[Math.min(turn, pool.length - 1)], repeated: turn >= pool.length };
    // The plan skipped this beat: stage the brief's picture on the nearest scene.
    const near = byBeat.slice(0, beat).reverse().find((list) => list.length)?.[0] || byBeat.find((list) => list.length)?.[0] || source[0];
    const row = beats[beat];
    return {
      from: { ...near, title: `Beat ${beat + 1} · ${row.section || "Beat"}`, summary: row.picture },
      repeated: turn > 0,
    };
  };
}

export function expandSongScenes(project: Project) {
  if (!project.song || !project.scenes.length) return;
  const heard = heardCuts(project.song);
  const cuts = heard || songCutSeconds(project.song.durationSeconds).map((seconds) => ({ seconds, text: "" }));
  const source = project.scenes;
  const lipsync = songLipsync(project.song);
  const lead = project.characters.find((character) => !character.isExtra)?.name || "";
  const pick = project.song.beats?.length ? briefScenePicker(project.song.beats, source) : null;
  let cursor = 0;
  const next: Scene[] = [];
  for (let index = 0; index < cuts.length; index += 1) {
    const seconds = cuts[index].seconds;
    let from: Scene;
    let repeated: boolean;
    if (pick) {
      ({ from, repeated } = pick(cursor, seconds));
    } else {
      from = source[Math.min(source.length - 1, Math.floor((index * source.length) / cuts.length))];
      const previousIndex = index > 0 ? Math.min(source.length - 1, Math.floor(((index - 1) * source.length) / cuts.length)) : -1;
      repeated = previousIndex === Math.min(source.length - 1, Math.floor((index * source.length) / cuts.length));
    }
    const names = (from.characterNames || []).map((name) => name.trim()).filter(Boolean);
    const speaker = names[0] || lead;
    const line = lipsync ? cuts[index].text || lyricForWindow(project.song, cursor, cursor + seconds) : "";
    const camera = repeated ? SONG_CAMERAS[index % SONG_CAMERAS.length] : from.camera || SONG_CAMERAS[index % SONG_CAMERAS.length];
    const summary = repeated
      ? `${(from.summary || "").replace(/\s+/g, " ").trim()} A new action in a different situation. Do not repeat the previous gesture.`.trim()
      : from.summary;
    next.push({
      ...from,
      id: repeated ? createId("scene") : from.id,
      camera,
      summary,
      shots: [{ seconds, camera, action: summary || "" }],
      estimatedSeconds: seconds,
      characterNames: names.length ? names : speaker ? [speaker] : [],
      dialogue: line && speaker ? [{ speaker, line }] : [],
    });
    cursor += seconds;
  }
  project.scenes = next.map((scene, index) => ({ ...scene, index: index + 1 }));
}
export const SONG_MAX_SECONDS = 10 * 60;

export function songPartDurations(totalSeconds: number): number[] {
  const total = Math.round(totalSeconds);
  if (total <= 30) return [Math.max(4, total)];
  const parts: number[] = [];
  let left = total;
  while (left > 30) {
    parts.push(30);
    left -= 30;
  }
  if (left > 0 && left < 4 && parts.length) {
    const need = 4 - left;
    parts[parts.length - 1] -= need;
    left += need;
  }
  if (left > 0) parts.push(left);
  return parts;
}

function ffmpegBinary() {
  if (!ffmpegPath) throw new Error("ffmpeg is not available.");
  return ffmpegPath;
}

function runFfmpeg(args: string[], allowProbe = false) {
  return new Promise<string>((resolve, reject) => {
    execFile(ffmpegBinary(), args, { timeout: 180_000, maxBuffer: 20 * 1024 * 1024 }, (error, stdout, stderr) => {
      const text = `${stderr || ""}\n${stdout || ""}`;
      if (error && !(allowProbe && /Duration:/.test(text))) {
        reject(new Error((stderr || error.message).trim().slice(0, 500)));
        return;
      }
      resolve(text);
    });
  });
}

export async function probeAudioDuration(buffer: Buffer, ext: string) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "song-"));
  const input = path.join(dir, `in${ext || ".mp3"}`);
  await writeFile(input, buffer);
  try {
    const text = await runFfmpeg(["-hide_banner", "-i", input], true);
    const match = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (!match) throw new Error("Couldn't read the song length.");
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function fileDuration(file: string) {
  const text = await runFfmpeg(["-hide_banner", "-i", file], true);
  const match = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) throw new Error("Couldn't read the song length.");
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

// MP3 frames land a little past the requested length. Shorten the cut until the
// file duration is the requested length and not past it.
export async function sliceAudioMp3(buffer: Buffer, ext: string, start: number, duration: number) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "song-cut-"));
  const input = path.join(dir, `in${ext || ".mp3"}`);
  await writeFile(input, buffer);
  try {
    let cut = duration;
    let produced: Buffer | null = null;
    const from = Math.max(0, start);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const out = path.join(dir, `out-${attempt}.mp3`);
      await runFfmpeg([
        "-y",
        "-i",
        input,
        "-vn",
        "-af",
        `atrim=start=${from}:end=${from + cut},asetpts=PTS-STARTPTS`,
        "-c:a",
        "libmp3lame",
        "-q:a",
        "4",
        out,
      ]);
      produced = await readFile(out);
      const probed = await fileDuration(out);
      if (probed <= duration + 0.001) return produced;
      cut = Math.max(0.05, Number((cut - Math.max(0.02, probed - duration)).toFixed(3)));
    }
    if (!produced) throw new Error("Couldn't cut the song.");
    return produced;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function beatClock(seconds: number) {
  const whole = Math.max(0, seconds);
  const minutes = Math.floor(whole / 60);
  const rest = +(whole - minutes * 60).toFixed(1);
  return `${minutes}:${String(rest).padStart(rest % 1 ? 4 : 2, "0")}`;
}

// The user's brief on the song clock, one row per beat.
export function songBeatSheet(beats: SongBeat[]) {
  return beats
    .map((beat, index) => {
      const sung = beat.lyric ? ` Sung: "${beat.lyric}"` : " No words sung.";
      const product = beat.product ? " PRODUCT ON SCREEN." : "";
      return `Row ${index + 1} [${beatClock(beat.start)}–${beatClock(beat.end)}] ${beat.section || "Beat"}:${product} ${beat.picture}${sung}`;
    })
    .join("\n");
}

export function songScriptText(song: { lyrics: string; productBrief?: string; timedLyrics?: string; beats?: SongBeat[] }, selling = true) {
  const lyrics = song.lyrics.trim();
  const heard = song.timedLyrics?.trim();
  const brief = song.productBrief?.trim();
  const lead = !brief ? "" : selling ? `This song is about this product and brand: ${brief}` : `Notes:\n${brief}`;
  const timeline = song.beats?.length
    ? `BRIEF TIMELINE. The user's brief, matched to the song's clock. Each row is one beat of the film.\n${songBeatSheet(song.beats)}`
    : "";
  const body = heard ? `${heard}\n\nLyrics, in the order they are sung:\n${lyrics}` : lyrics;
  return [lead, timeline, body].filter(Boolean).join("\n\n");
}

const GEMINI_MODEL = "gemini-3.8-flash";

type RawLine = { start: number; end: number; text: string };

function parseHeard(text: string, duration: number): { rhythm: string; lines: RawLine[] } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Couldn't hear the song.");
  const parsed = JSON.parse(text.slice(start, end + 1)) as { rhythm?: string; lines?: Array<{ start?: number; end?: number; text?: string }> };
  const lines = (parsed.lines || [])
    .map((line) => ({
      start: Math.max(0, Math.min(duration, Number(line.start) || 0)),
      end: Math.max(0, Math.min(duration, Number(line.end) || 0)),
      text: String(line.text || "").replace(/\s+/g, " ").trim(),
    }))
    .filter((line) => line.end > line.start + 0.2)
    .sort((a, b) => a.start - b.start);
  return { rhythm: String(parsed.rhythm || "").replace(/\s+/g, " ").trim(), lines };
}

function splitHeard(lines: RawLine[], duration: number) {
  const split: RawLine[] = [];
  for (const line of lines) {
    const span = line.end - line.start;
    if (span <= 3.2 || !line.text) {
      split.push(line);
      continue;
    }
    const words = line.text.split(" ").filter(Boolean);
    const chunks = Math.max(1, Math.round(span / 3));
    const size = Math.max(1, Math.ceil(words.length / chunks));
    for (let index = 0; index < chunks; index += 1) {
      const text = words.slice(index * size, (index + 1) * size).join(" ");
      const start = line.start + (span * index) / chunks;
      const end = index === chunks - 1 ? line.end : line.start + (span * (index + 1)) / chunks;
      if (text) split.push({ start, end, text });
    }
  }
  const rows = split.length ? split.map((line) => ({ seconds: line.end - line.start || 3, text: line.text })) : [];
  return fitCuts(rows, duration);
}

async function hearClip(buffer: Buffer, clip: { index: number; startSeconds: number; durationSeconds: number }) {
  const key = getSecrets().geminiApiKey;
  if (!key) throw new Error("GEMINI_API_KEY is missing.");
  const duration = Math.max(4, Math.round(clip.durationSeconds));
  const prompt = `Listen to this mp3. It is part ${clip.index} of a song. This slice is ${duration} seconds. It starts at ${clip.startSeconds.toFixed(1)} seconds of the full song.
Identify the sung words and the rhythm. Return JSON only, no markdown:
{"rhythm":"one sentence on the pulse and where the phrases land","lines":[{"start":0.0,"end":2.5,"text":"exact words"}]}
Rules:
- text is the exact words you hear, in the language that is sung. Do not paraphrase and do not translate.
- start and end are seconds from the start of THIS slice, between 0 and ${duration}.
- Each line is one sung phrase of 2 or 3 seconds. Split a longer phrase on the words.
- Keep the lines in the order they are sung.
- A row is empty only when that whole stretch has no voice. If the first word arrives before second 2, the first row starts at 0 and its text is those words. Do not call the opening silent.
- Do not overlap the rows.`;
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(70_000),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              { inlineData: { mimeType: "audio/mpeg", data: buffer.toString("base64") } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
      }),
    },
  );
  const json = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  if (!response.ok) throw new Error(json.error?.message?.slice(0, 180) || "Couldn't hear the song.");
  const text = (json.candidates || [])
    .flatMap((candidate) => candidate.content?.parts || [])
    .map((part) => part.text || "")
    .join("\n")
    .trim();
  if (!text) throw new Error("Couldn't hear the song.");
  const heard = parseHeard(text, duration);
  return { rhythm: heard.rhythm, rows: splitHeard(heard.lines, duration) };
}

export async function hearSongClips(
  clips: Array<{ index: number; startSeconds: number; durationSeconds: number; buffer: Buffer }>,
) {
  const lines: SongLine[] = [];
  const blocks: string[] = [];
  for (const clip of clips) {
    const heard = await hearClip(clip.buffer, clip);
    let cursor = clip.startSeconds;
    const rows: string[] = [];
    for (const row of heard.rows) {
      const start = Number(cursor.toFixed(1));
      cursor += row.seconds;
      const end = Number(cursor.toFixed(1));
      lines.push({ text: row.text, start, end, part: clip.index });
      rows.push(`${start.toFixed(1)}-${end.toFixed(1)} | ${row.text || "(no singing)"}`);
    }
    const rhythm = heard.rhythm ? ` Rhythm: ${heard.rhythm}` : "";
    blocks.push(`Part ${clip.index}. This mp3 slice is ${clip.startSeconds.toFixed(1)}s to ${(clip.startSeconds + clip.durationSeconds).toFixed(1)}s.${rhythm}\n${rows.join("\n")}`);
  }
  const lyrics = lines
    .map((line) => line.text)
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const words: SongWord[] = lines
    .filter((line) => line.text)
    .map((line) => ({ text: line.text, start: line.start, end: line.end }));
  const timedLyrics = `GEMINI HEARD THIS SONG. Each row is one scene. The time is where those words sit in the full song. Copy the words exactly. The situation is what those words are about.\n\n${blocks.join("\n\n")}`;
  return { lyrics, words, lines, timedLyrics };
}

async function transcribeWords(buffer: Buffer, filename: string, apiKey: string): Promise<{ text: string; words: SongWord[] }> {
  const body = new FormData();
  body.append("file", new Blob([new Uint8Array(buffer)]), filename || "song.mp3");
  body.append("model", "whisper-1");
  body.append("response_format", "verbose_json");
  body.append("timestamp_granularities[]", "word");
  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body,
  });
  const json = (await response.json().catch(() => ({}))) as {
    text?: string;
    error?: { message?: string };
    words?: Array<{ word?: string; start?: number; end?: number }>;
  };
  if (!response.ok) throw new Error(json.error?.message || "Couldn't read the lyric timing.");
  const words = (json.words || [])
    .map((word) => ({
      text: String(word.word || "").replace(/\s+/g, " ").trim(),
      start: Number(word.start) || 0,
      end: Number(word.end) || 0,
    }))
    .filter((word) => word.text);
  return { text: (json.text || words.map((word) => word.text).join(" ")).trim(), words };
}

export async function transcribeLyrics(buffer: Buffer, filename: string) {
  const { openaiApiKey } = getSecrets();
  if (!openaiApiKey) throw new Error("OPENAI_API_KEY is missing.");
  try {
    const timed = await transcribeWords(buffer, filename, openaiApiKey);
    if (timed.text.length >= 8) return timed;
  } catch (error) {
    console.warn("timed lyrics", error instanceof Error ? error.message : error);
  }
  const client = new OpenAI({ apiKey: openaiApiKey });
  const file = await toFile(buffer, filename || "song.mp3");
  const result = await client.audio.transcriptions.create({
    file,
    model: "gpt-4o-mini-transcribe",
  });
  return { text: (result.text || "").trim(), words: [] as SongWord[] };
}

export async function ensureSongWords(project: Project) {
  if (!project.song || !songLipsync(project.song) || project.song.lyricSource === "gemini") return;
  const clips = [];
  for (const clip of project.song.clips) {
    if (!clip.publicPath) continue;
    clips.push({
      index: clip.index,
      startSeconds: clip.startSeconds,
      durationSeconds: clip.durationSeconds,
      buffer: await readPublicFile(clip.publicPath),
    });
  }
  if (!clips.length) return;
  const heard = await hearSongClips(clips);
  if (heard.lyrics) project.song.lyrics = heard.lyrics;
  project.song.words = heard.words;
  project.song.lines = heard.lines;
  project.song.timedLyrics = heard.timedLyrics;
  project.song.lyricSource = "gemini";
  const selling = project.references.some((item) => item.kind === "product" && (item.originalPublicPath || item.originalRemoteUrl));
  project.scriptText = songScriptText(project.song, selling);
}
