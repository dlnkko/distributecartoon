import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { getSecrets } from "./config";
import { speakingCutLine, speakingCutsTooLong } from "./seen-continuity";

const GEMINI_MODEL = "gemini-3.8-flash";
const WATCH_BYTES = 8 * 1024 * 1024;

function ffmpegBinary() {
  if (!ffmpegPath) throw new Error("ffmpeg is not available.");
  return ffmpegPath;
}

function runFfmpeg(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    execFile(ffmpegBinary(), args, { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (error) reject(new Error((stderr || error.message).trim().slice(0, 400)));
      else resolve();
    });
  });
}

async function compactVideo(buffer: Buffer, crf: string, width: number) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "seen-"));
  const input = path.join(dir, "in.mp4");
  const out = path.join(dir, "out.mp4");
  await writeFile(input, buffer);
  try {
    await runFfmpeg([
      "-y",
      "-i",
      input,
      "-an",
      "-vf",
      `scale='min(${width},iw)':-2`,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      crf,
      "-movflags",
      "+faststart",
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function compactSpeech(buffer: Buffer, crf: string, width: number) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "speak-"));
  const input = path.join(dir, "in.mp4");
  const out = path.join(dir, "out.mp4");
  await writeFile(input, buffer);
  try {
    await runFfmpeg([
      "-y",
      "-i",
      input,
      "-vf",
      `scale='min(${width},iw)':-2`,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      crf,
      "-c:a",
      "aac",
      "-b:a",
      "64k",
      "-movflags",
      "+faststart",
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function videoForSpeech(buffer: Buffer) {
  try {
    const compact = await compactSpeech(buffer, "32", 640);
    if (compact.length <= WATCH_BYTES) return compact;
    return compactSpeech(buffer, "38", 480);
  } catch (error) {
    if (buffer.length <= WATCH_BYTES) return buffer;
    throw error;
  }
}

async function videoForWatch(buffer: Buffer) {
  try {
    const compact = await compactVideo(buffer, "32", 640);
    if (compact.length <= WATCH_BYTES) return compact;
    return compactVideo(buffer, "38", 480);
  } catch (error) {
    if (buffer.length <= WATCH_BYTES) return buffer;
    throw error;
  }
}

export async function watchRenderedPart(video: Buffer, context: string, options?: { describeLooks?: boolean }) {
  const key = getSecrets().geminiApiKey;
  if (!key) throw new Error("GEMINI_API_KEY is missing.");
  const clip = await videoForWatch(video);
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: [
                  "You watch a finished part of a film the user already wrote. You do not write the next video prompt.",
                  "The user's script decides what happens. Report what this video shows, then what is still true at the handoff.",
                  "Describe only people, clothes, place, pose, and the product.",
                  "The product notes tell you what to look for. If you see it, say who has it, where it sits, and its color.",
                  "If you saw the product on someone in this video and nothing takes it off, it is still on, even when the last frame crops it out. Say you did not see it only when it never appears. Do not say it was removed.",
                  "Describe the moment after the last gesture finishes. If someone puts the product on or takes it off and that action ends in this clip, say the result. Do not say they are still peeling, sticking, or taking it off.",
                  "Clothes stay only when OUTFIT is same. When the next moment needs different clothes, those clothes do not carry. Face and hair stay.",
                  "CARRY_POSE is the resting position after that gesture. If the next part is a new scene, leave the finished gesture out of CARRY_POSE. If the next part opens somewhere else, leave CARRY_POSE empty.",
                  "CARRY_PRODUCT is yes when the product is on a person or still with them, including while they sleep. Watch the whole video, not only the last frame. A close-up that crops it out does not take it off. It is no only when this video shows it taken off or left behind.",
                  "CARRY_DETAIL names who has it and where it sits, so the next morning keeps it in that same place. Empty if CARRY_PRODUCT is no.",
                  "OUTFIT is same when the clothes in this video still fit the next part. When the next part is a new time or a different situation, OUTFIT is one short phrase of the clothes that fit that moment. A jump of a day or more, a few days later, or weeks later is never OUTFIT same, even if they return to the same room. Use the different clothes that next part names. If it names none, name a different everyday outfit for that place. Face and hair stay. Minutes later stays same. Do not copy a street outfit onto someone now in bed, and do not keep sleep clothes on someone who is leaving.",
                  "Do not invent a new event, a new line, or a camera direction.",
                  options?.describeLooks
                    ? "LOOKS: one short sentence per named person who is visible, including someone who leaves before the ending. Start with the name, then 'is the same', then only what this video shows: skin, hair, clothes, and where they are, such as in bed or in a doorway. Do not copy a planned description. Example shape only: Sam is the same white man in a white t-shirt, sitting in bed. Ana is the same woman standing in the doorway."
                    : "",
                  options?.describeLooks
                    ? "VOICES: one range per named person who speaks in this video. The range is while their mouth is moving and their voice is heard. At most 4 seconds. Leave out anyone who is only visible and silent. Use the real times. Example shape only: Sam 8.0-12.0, Ana 24.0-28.0."
                    : "",
                  "Return these lines only:",
                  "PEOPLE: who is visible at the end, and what each is doing",
                  "PLACE: the place at the end",
                  "CLOTHES: what each visible person is wearing at the end",
                  "POSE: how they are positioned at the end",
                  "PRODUCT: where the product sits, including color, or not in this clip",
                  "CARRY_PRODUCT: yes or no",
                  "CARRY_DETAIL: one sentence of where the product still sits. Use the words \"the product\". Empty if CARRY_PRODUCT is no.",
                  "CARRY_CLOTHES: the clothes that stay, only when OUTFIT is same. Empty when the next moment needs different clothes.",
                  "CARRY_POSE: one sentence of the ending position. Empty if the next part opens in a different place.",
                  "OUTFIT: same, or the clothes for the next moment",
                  options?.describeLooks ? "LOOKS: the sentences described above. Empty if no person is visible." : "",
                  options?.describeLooks ? "VOICES: the speaking ranges described above. Empty if nobody speaks." : "",
                  "UNSEEN: what the script still needs that you could not see. Empty if you saw everything that should carry.",
                  "",
                  context.trim(),
                ].join("\n"),
              },
              { inlineData: { mimeType: "video/mp4", data: clip.toString("base64") } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: options?.describeLooks ? 1100 : 600 },
      }),
    },
  );
  const json = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  if (!response.ok) throw new Error(json.error?.message || "Couldn't watch that part.");
  const text = (json.candidates || [])
    .flatMap((candidate) => candidate.content?.parts || [])
    .map((part) => part.text || "")
    .join("\n")
    .replace(/\*\*/g, "")
    .trim();
  if (!/CARRY_PRODUCT\s*:/i.test(text)) throw new Error("Couldn't read the handoff from that part.");
  return text.slice(0, options?.describeLooks ? 2200 : 1500);
}

export async function watchSpeakingCuts(video: Buffer, names: string[], durationSeconds: number) {
  const key = getSecrets().geminiApiKey;
  if (!key) throw new Error("GEMINI_API_KEY is missing.");
  const people = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  if (!people.length) return "VOICES: none";
  const clip = await videoForSpeech(video);
  const duration = Math.max(1, Math.round(durationSeconds || 0));
  const ask = (extra: string, thinking: boolean) =>
    requestSpeakingCuts(key, clip, people, duration, extra, thinking).catch((error) => {
      const message = error instanceof Error ? error.message : "";
      if (thinking && /thinking|budget|unknown field/i.test(message)) return requestSpeakingCuts(key, clip, people, duration, extra, false);
      throw error;
    });
  let text = await ask("", true);
  if (speakingCutsTooLong(text)) {
    text = await ask("A range was longer than 4 seconds. Each VOICES range is at most 4 seconds. Each LOOKS range is 3 to 4 seconds.", true);
  }
  const line = speakingCutLine(text, duration);
  if (!line) throw new Error("Couldn't find a speaking cut.");
  return line;
}

async function requestSpeakingCuts(key: string, clip: Buffer, names: string[], duration: number, extra: string, thinking: boolean) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: [
                  `This video is ${duration} seconds long. Listen to it.`,
                  `People who may speak: ${names.join(", ")}.`,
                  "For each person who speaks, choose the speaking cut. One cut per person.",
                  "VOICES is while their mouth is moving and their voice is heard. Use the real length, even when the line is under 2 seconds. Never longer than 4 seconds.",
                  "LOOKS is a separate moment where that same person is visible and the face is clear, even if they are silent. Use it when the line is short. Each LOOKS range is 3 to 4 seconds.",
                  "Skip anyone who never appears. Do not return the whole scene.",
                  "Reply with these two lines and nothing else:",
                  "VOICES: Name start-end, Name start-end",
                  "LOOKS: Name start-end, Name start-end",
                  "Times are seconds from the start of this video. Example shape only: VOICES: Sam 8.2-9.6",
                  extra,
                ]
                  .filter(Boolean)
                  .join("\n"),
              },
              { inlineData: { mimeType: "video/mp4", data: clip.toString("base64") } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 1024,
          ...(thinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      }),
    },
  );
  const json = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  if (!response.ok) throw new Error(json.error?.message || "Couldn't watch who speaks.");
  const text = (json.candidates || [])
    .flatMap((candidate) => candidate.content?.parts || [])
    .map((part) => part.text || "")
    .join("\n")
    .replace(/\*\*/g, "")
    .trim();
  if (!text) throw new Error("Couldn't watch who speaks.");
  return text;
}
