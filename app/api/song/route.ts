import path from "node:path";
import { NextResponse } from "next/server";
import { loadWorkspaceProject as loadOwnedProject } from "@/lib/access";
import { detectDialogueLanguage } from "@/lib/dialogue-detect";
import { storeGeneratedFile } from "@/lib/assets";
import {
  probeAudioDuration,
  sliceAudioMp3,
  songPartDurations,
  songScriptText,
  SONG_MAX_SECONDS,
  SONG_MIN_SECONDS,
  transcribeLyrics,
} from "@/lib/song";
import { resetStoryboard, saveProject } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

const AUDIO_EXT = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".webm", ".mpeg", ".mpga"]);

export async function POST(request: Request) {
  const form = await request.formData();
  const projectId = String(form.get("projectId") || "");
  const file = form.get("file");
  if (!projectId || !(file instanceof File)) {
    return NextResponse.json({ error: "Missing project or song." }, { status: 400 });
  }
  const ext = path.extname(file.name).toLowerCase();
  if (!AUDIO_EXT.has(ext) && !file.type.startsWith("audio/")) {
    return NextResponse.json({ error: "Upload an audio file, such as an mp3 from Suno." }, { status: 415 });
  }
  if (file.size > 25 * 1024 * 1024) {
    return NextResponse.json({ error: "That song is too large. Use an mp3 under 25 MB." }, { status: 413 });
  }
  const loaded = await loadOwnedProject(projectId);
  if ("response" in loaded) return loaded.response;
  const { project } = loaded;
  const buffer = Buffer.from(await file.arrayBuffer());
  const safeExt = AUDIO_EXT.has(ext) ? ext : ".mp3";
  let duration = 0;
  try {
    duration = await probeAudioDuration(buffer, safeExt);
  } catch {
    return NextResponse.json({ error: "Couldn't read that audio file." }, { status: 422 });
  }
  if (duration < SONG_MIN_SECONDS - 0.5) {
    return NextResponse.json({ error: "That song is too short." }, { status: 422 });
  }
  if (duration > SONG_MAX_SECONDS + 0.5) {
    const minutes = Math.max(1, Math.round(duration / 60));
    return NextResponse.json(
      { error: `Songs can be up to 10 minutes. This one is ${minutes} min.` },
      { status: 422 },
    );
  }
  const rounded = Math.min(SONG_MAX_SECONDS, Math.max(SONG_MIN_SECONDS, Math.round(duration)));
  let lyrics = "";
  let words: Awaited<ReturnType<typeof transcribeLyrics>>["words"] = [];
  try {
    const timed = await transcribeLyrics(buffer, file.name);
    lyrics = timed.text;
    words = timed.words;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't read the lyrics.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
  if (lyrics.length < 8) {
    return NextResponse.json({ error: "Couldn't hear lyrics in that song." }, { status: 422 });
  }
  const parts = songPartDurations(rounded);
  const full = await sliceAudioMp3(buffer, safeExt, 0, rounded);
  const fullSaved = await storeGeneratedFile({
    project,
    buffer: full,
    relativeParts: [project.id, "song", "full.mp3"],
    contentType: "audio/mpeg",
  });
  const clips = [];
  let start = 0;
  for (let index = 0; index < parts.length; index += 1) {
    const length = parts[index];
    const slice = await sliceAudioMp3(buffer, safeExt, start, length);
    const saved = await storeGeneratedFile({
      project,
      buffer: slice,
      relativeParts: [project.id, "song", `part-${String(index + 1).padStart(2, "0")}.mp3`],
      contentType: "audio/mpeg",
    });
    clips.push({
      index: index + 1,
      startSeconds: start,
      durationSeconds: length,
      publicPath: saved.publicPath,
    });
    start += length;
  }
  const productBrief = project.song?.productBrief || "";
  // The brief carries over to a new song; it is matched again on Continue.
  const brief = project.song?.brief;
  const briefName = project.song?.briefName;
  resetStoryboard(project);
  project.song = {
    fileName: file.name,
    durationSeconds: rounded,
    lyrics,
    words,
    productBrief,
    ...(brief ? { brief, briefName } : {}),
    performance: "voiceover",
    fullPublicPath: fullSaved.publicPath,
    clips,
  };
  project.scriptName = file.name;
  project.scriptText = songScriptText(project.song);
  const detected = detectDialogueLanguage(lyrics);
  if (detected) project.dialogueLanguage = detected;
  project.targetDurationSeconds = rounded;
  project.durationAuto = false;
  project.durationPending = false;
  project.workflowStep = "song";
  await saveProject(project);
  return NextResponse.json({ project });
}
