import { sonnetText } from "./sonnet";
import { lyricForWindow } from "./song";
import type { Song, SongBeat, SongWord } from "./types";

export const SONG_BRIEF_MAX_CHARS = 20000;
const MIN_BEAT_SECONDS = 2;

function clock(seconds: number) {
  const whole = Math.max(0, seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

// Groups the transcribed words into sung phrases with their times.
export function timedLyricLines(song: Pick<Song, "words" | "lyrics" | "durationSeconds">) {
  const words: SongWord[] = song.words || [];
  if (!words.length) return [] as Array<{ start: number; end: number; text: string }>;
  const lines: Array<{ start: number; end: number; text: string }> = [];
  let current: { start: number; end: number; words: string[] } | null = null;
  for (const word of words) {
    const gap = current ? word.start - current.end : 0;
    if (current && (gap > 0.7 || word.end - current.start > 4.5 || current.words.length >= 12)) {
      lines.push({ start: current.start, end: current.end, text: current.words.join(" ") });
      current = null;
    }
    if (!current) current = { start: word.start, end: word.end, words: [] };
    current.words.push(word.text);
    current.end = word.end;
  }
  if (current) lines.push({ start: current.start, end: current.end, text: current.words.join(" ") });
  return lines;
}

function lyricSheet(song: Song) {
  const lines = timedLyricLines(song);
  if (lines.length) return lines.map((line) => `[${clock(line.start)}–${clock(line.end)}] ${line.text}`).join("\n");
  return `(No word timing. The lyrics, in the order they are sung over ${Math.round(song.durationSeconds)} seconds:)\n${song.lyrics}`;
}

const SYSTEM = [
  "You match a video brief to a song. The video is an ad cut to this song. The song plays over the picture.",
  "You get the song length, the lyrics with the time each phrase is sung, and the user's brief. Return the brief as a timeline of beats on the song's clock.",
  'Return JSON only, no markdown: {"beats":[{"start":0,"end":4.5,"section":"Hook","picture":"what is on screen","product":false}]}',
  "Rules:",
  "- The beats cover the whole song, from 0 to the song length, in order, with no gaps and no overlaps.",
  "- If the brief gives times (0:00-0:05, 0-5s, 00:05, second 12, and so on), keep those exact times for those beats. They were written for this song. If a time runs past the song length, end it at the song length.",
  "- If the brief gives no times, place each beat where the lyric that matches it is sung: the problem under the lines about the problem, the turn and the product where the words turn to the fix or name it, the result under the lines about the result. Put each boundary in a gap between sung phrases, so a beat does not cut a word.",
  "- Keep every beat of the brief, in the brief's order, in the brief's meaning. Do not invent a different story. If the brief does not cover the whole song, continue its last beat or add the next moment of the same story, staged from the lyric sung there.",
  `- A beat is at least ${MIN_BEAT_SECONDS} seconds. Short beats in a row can be one beat.`,
  "- section is a short label from the brief, such as Hook, Problem, Turn, Product, Result, CTA.",
  "- picture is in English, one or two concrete sentences: the place, who is in frame, and the physical action, taken from the brief and made specific by the words sung in that window. Nobody sings, mouths the words, or stands at a mic. Do not write dialogue, camera tags, a slogan, or on-screen text unless the brief asks for that text.",
  "- product is true only for beats where the brief shows the product or the brand on screen.",
].join("\n");

function parseBeats(text: string) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Couldn't match the brief to the song.");
  const parsed = JSON.parse(text.slice(start, end + 1)) as {
    beats?: Array<{ start?: unknown; end?: unknown; section?: unknown; picture?: unknown; product?: unknown }>;
  };
  return (parsed.beats || []).map((beat) => ({
    start: Number(beat.start),
    end: Number(beat.end),
    section: String(beat.section || "").replace(/\s+/g, " ").trim().slice(0, 40),
    picture: String(beat.picture || "").replace(/\s+/g, " ").trim().slice(0, 600),
    product: beat.product === true,
  }));
}

// The words sung during a beat. A word on a boundary belongs to the beat that
// holds its middle, so no word shows in two beats.
function beatLyric(song: Pick<Song, "words" | "lyrics" | "durationSeconds">, start: number, end: number, last: boolean) {
  const words = song.words || [];
  if (!words.length) return lyricForWindow(song, start, end);
  return words
    .filter((word) => {
      const middle = (word.start + word.end) / 2;
      return middle >= start && (middle < end || (last && middle <= end + 1));
    })
    .map((word) => word.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

// Makes the beats one clean timeline: in order, from 0 to the end of the song,
// no gaps, nothing shorter than the minimum, each with the words sung in it.
export function normalizeBeats(raw: Array<Omit<SongBeat, "lyric">>, song: Pick<Song, "words" | "lyrics" | "durationSeconds">): SongBeat[] {
  const duration = song.durationSeconds;
  const sorted = raw
    .filter((beat) => Number.isFinite(beat.start) && beat.picture)
    .map((beat) => ({ ...beat, start: Math.max(0, Math.min(duration, beat.start)) }))
    .sort((a, b) => a.start - b.start);
  if (!sorted.length) throw new Error("Couldn't match the brief to the song.");
  sorted[0].start = 0;
  const merged: Array<Omit<SongBeat, "lyric">> = [];
  for (let index = 0; index < sorted.length; index += 1) {
    const beat = { ...sorted[index] };
    beat.end = index + 1 < sorted.length ? sorted[index + 1].start : duration;
    const previous = merged[merged.length - 1];
    if (previous && beat.end - beat.start < MIN_BEAT_SECONDS) {
      // Too short to show: fold it into the beat before.
      previous.end = beat.end;
      previous.product = previous.product || beat.product;
      continue;
    }
    merged.push(beat);
  }
  const first = merged[0];
  if (merged.length > 1 && first.end - first.start < MIN_BEAT_SECONDS) {
    merged[1].start = 0;
    merged.shift();
  }
  merged[merged.length - 1].end = duration;
  return merged.map((beat, index) => ({
    start: +beat.start.toFixed(2),
    end: +beat.end.toFixed(2),
    section: beat.section,
    picture: beat.picture,
    product: beat.product,
    lyric: beatLyric(song, beat.start, beat.end, index === merged.length - 1),
  }));
}

export async function alignSongBrief(song: Song, brief: string, options: { productName?: string; signal?: AbortSignal } = {}) {
  const text = brief.trim().slice(0, SONG_BRIEF_MAX_CHARS);
  if (!text) throw new Error("The brief is empty.");
  if (!song.lyrics.trim()) throw new Error("Couldn't hear lyrics in that song.");
  const product = options.productName ? `Product: ${options.productName}\n` : "";
  const user = `Song length: ${song.durationSeconds.toFixed(1)} seconds.\n${product}\nLYRICS WITH TIMES:\n${lyricSheet(song)}\n\nBRIEF:\n${text}`;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const answer = await sonnetText(SYSTEM, user, { maxTokens: 8000, signal: options.signal, effort: false });
      return normalizeBeats(parseBeats(answer), song);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Couldn't match the brief to the song.");
}
