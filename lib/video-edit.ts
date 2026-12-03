import { downloadToPublic, readPublicFile, storeGeneratedFile } from "./assets";
import { compressVideoBuffer, cutVoiceClip, sliceVideoBuffer } from "./concat";
import { refundEditSeconds, spendEditSeconds } from "./edit-seconds";
import { blockedEditMessage, peekFluxEditVideo, submitFluxEditVideo, uploadFalBuffer } from "./fal";
import { getSecrets } from "./config";
import { createId, nowIso, slugify } from "./ids";
import { peekKieTask, submitSeedance25ReferenceVideo, uploadKieFile } from "./kie";
import { realisticProseCast, storyClipCast } from "./realistic-prose";
import { chooseVoiceSpans } from "./seen-continuity";
import { getProject, saveProject } from "./store";
import type { Project, ProjectClip, VideoEditJob } from "./types";
import { videoAccountForUser } from "./user-kie";
import { isRevanaContentUrl, withVideoAccount } from "./video-account";
import { durableVideoSrc, isProviderContentUrl, projectDeliveredSrc } from "./video-jobs";
import { probeVideoDuration } from "./product-use-video";
import { buildVideoEditPrompt, editGuardLines, editRequestCannotBeSafe, EDIT_BLOCKED_MESSAGE, noteAsksForOnScreenText, noteChangesDialogue, noteChangesLook, noteNeedsSafeLook, softenEditPrompt, speechGuard, type VideoEditMode } from "./video-edit-prompt";

const GEMINI_MODEL = "gemini-3.8-flash";
const finishes = new Map<string, Promise<Project>>();

export function readVideoEditRequest(project: Project, input: { mode: VideoEditMode; start: number; end: number; note: string; characters?: string[]; sourcePath?: string; outputSeconds?: number; referenceFragment?: boolean }) {
  const delivered = projectDeliveredSrc(project);
  const allowed = new Set<string>();
  if (delivered) allowed.add(delivered);
  for (const clip of project.clips || []) if (clip.publicPath) allowed.add(clip.publicPath);
  for (const batch of project.batches || []) {
    const src = batch.videoPublicPath || batch.videoRemoteUrl || "";
    if (src && !isProviderContentUrl(src)) allowed.add(src);
  }
  const requested = (input.sourcePath || "").trim();
  const sourcePath = requested && allowed.has(requested) ? requested : delivered;
  if (!sourcePath) throw new Error("Generate the video first.");
  const start = Math.max(0, Number(input.start));
  const end = Number(input.end);
  const span = end - start;
  const note = input.note.replace(/\s+/g, " ").trim();
  if (note.length < 2 || note.length > 500) throw new Error("Describe the change in a sentence.");
  if (editRequestCannotBeSafe(note)) throw new Error(EDIT_BLOCKED_MESSAGE);
  if (input.mode !== "edit" && input.mode !== "add") throw new Error("Choose Edit or Add Scene.");
  const referenceFragment = input.mode !== "add" || input.referenceFragment !== false;
  if (referenceFragment && (!Number.isFinite(span) || span < 3.95 || span > 10.05)) throw new Error("Select between 4 and 10 seconds.");
  const requestedLength = Math.round(Number(input.outputSeconds));
  const outputSeconds = input.mode === "add" ? requestedLength : 0;
  if (input.mode === "add" && (!Number.isFinite(requestedLength) || requestedLength < 4 || requestedLength > 30)) {
    throw new Error("Choose a scene length from 4 to 30 seconds.");
  }
  const live = project.videoEdit;
  if (live && (live.status === "generating" || live.status === "splicing" || freshPrepare(live))) {
    throw new Error("An edit is already running on this video.");
  }
  const cast = castNames(project);
  const names =
    input.mode === "add"
      ? (input.characters || []).flatMap((name) => {
          const known = cast.find((item) => item.toLowerCase() === name.trim().toLowerCase());
          return known ? [known] : [];
        }).filter((name, index, list) => list.findIndex((item) => item.toLowerCase() === name.toLowerCase()) === index).slice(0, 8)
      : [];
  return { sourcePath, start, end, note, names, mode: input.mode, outputSeconds, referenceFragment };
}

export async function referencePathsForEdit(project: Project, names: string[]) {
  const paths: string[] = [];
  for (const name of names) paths.push(await characterReference(project, name));
  return paths;
}

export async function startVideoEdit(
  project: Project,
  input: {
    mode: VideoEditMode;
    start: number;
    end: number;
    note: string;
    sourcePath: string;
    names: string[];
    referencePaths: string[];
    outputSeconds: number;
    referenceFragment: boolean;
  },
) {
  const { sourcePath, start, end, note, names, mode, outputSeconds, referenceFragment } = input;
  const job: VideoEditJob = {
    id: createId("edit"),
    sourcePath,
    mode,
    start,
    end,
    note,
    characters: names,
    outputSeconds: mode === "add" ? outputSeconds : undefined,
    referenceFragment,
    status: "preparing",
    createdAt: nowIso(),
  };
  project.videoEdit = job;
  await saveProject(project);
  try {
    let fragment: Buffer | null = null;
    let fragmentPath = "";
    if (referenceFragment) {
      fragment = await sliceVideoBuffer(await readPublicFile(sourcePath), start, end);
      if (!fragment) throw new Error("Couldn't cut that moment.");
      const stored = await storeGeneratedFile({
        project,
        buffer: fragment,
        relativeParts: [project.id, "edits", `${job.id}-source.mp4`],
        contentType: "video/mp4",
      });
      fragmentPath = stored.publicPath;
    }
    const rewritten = await rewriteRequest(fragment, mode, note, names, castNames(project));
    const prompt = softenEditPrompt(
      [
        buildVideoEditPrompt(mode, rewritten.sentence, names, { referenceFragment }),
        ...editGuardLines(mode, note, castNames(project)),
        mode === "edit" ? speechGuard(rewritten.heard, noteChangesDialogue(note)) : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    job.prompt = prompt;
    if (mode === "edit") {
      if (!fragment) throw new Error("Couldn't cut that moment.");
      const seconds = Math.max(1, Math.round(end - start));
      const userId = project.ownerId || "";
      const spent = await spendEditSeconds(userId, seconds, job.id);
      if (!spent.ok) throw new Error(spent.error);
      try {
        let clip = fragment;
        if (clip.length > 40 * 1024 * 1024) clip = await compressVideoBuffer(clip);
        const videoUrl = await uploadFalBuffer(clip, `${job.id}-source.mp4`, "video/mp4");
        const requestId = await submitFluxEditVideo(prompt, videoUrl);
        job.taskId = `fal:${requestId}`;
        job.status = "generating";
        await saveProject(project);
        return project;
      } catch (error) {
        await refundEditSeconds(userId, job.id);
        throw error;
      }
    }
    await withOwnerKey(project, async () => {
      const references: string[] = [];
      for (const referencePath of input.referencePaths) references.push(await uploadKieFile(referencePath));
      const videos = fragmentPath ? [await uploadKieFile(fragmentPath), ...references] : references;
      await submitSeedance25ReferenceVideo({
        prompt,
        duration: outputSeconds,
        aspectRatio: "adaptive",
        referenceVideoUrls: videos,
        generateAudio: true,
        resolution: "480p",
        provider: "kie",
        flash: project.videoModel === "seedance-2.5-flash",
        onTaskCreated: async (taskId) => {
          job.taskId = taskId;
          job.status = "generating";
          await saveProject(project);
        },
      });
    });
    if (!job.taskId) throw new Error("Couldn't start that edit.");
    job.status = "generating";
    await saveProject(project);
    return project;
  } catch (error) {
    if (project.videoEdit?.id === job.id && !job.taskId) {
      job.status = "error";
      job.error = blockedEditMessage(error) || (error instanceof Error ? error.message : "Couldn't start that edit.");
      await saveProject(project).catch(() => undefined);
    }
    throw error;
  }
}

export function finishVideoEdit(project: Project) {
  const existing = finishes.get(project.id);
  if (existing) return existing;
  const job = runFinish(project).finally(() => {
    if (finishes.get(project.id) === job) finishes.delete(project.id);
  });
  finishes.set(project.id, job);
  return job;
}

async function runFinish(fallback: Project) {
  const project = (await getProject(fallback.id)) || fallback;
  if (!project.videoEdit) return project;
  const job = project.videoEdit;
  if (job.status !== "generating" && job.status !== "splicing") return project;
  if (!job.taskId) return project;
  if (job.status === "splicing") {
    const age = Date.now() - new Date(job.splicingAt || 0).getTime();
    if (Number.isFinite(age) && age >= 0 && age < 180_000) return project;
  }
  try {
    if (!job.clipPath) {
      const taskId = job.taskId || "";
      const peeked = taskId.startsWith("fal:")
        ? await peekFluxEditVideo(taskId.slice(4))
        : await withOwnerKey(project, () => peekKieTask(taskId));
      if (peeked.status === "pending") return project;
      if (peeked.status === "fail") {
        job.status = "error";
        job.error = peeked.error || "Couldn't generate that change.";
        if (job.mode === "edit") await refundEditSeconds(project.ownerId || "", job.id);
        await saveProject(project);
        return project;
      }
      if (!peeked.url) throw new Error("Couldn't generate that change.");
      const clipUrl = peeked.url;
      job.status = "splicing";
      job.splicingAt = nowIso();
      await saveProject(project);
      const savedClip = isRevanaContentUrl(clipUrl)
        ? await withOwnerKey(project, () => downloadToPublic(clipUrl, [project.id, "edits", `${job.id}-clip.mp4`], project))
        : await downloadToPublic(clipUrl, [project.id, "edits", `${job.id}-clip.mp4`], project);
      job.clipPath = savedClip.publicPath;
      await saveProject(project);
    } else if (job.status !== "splicing") {
      job.status = "splicing";
      job.splicingAt = nowIso();
      await saveProject(project);
    }
    if (!job.clipPath) throw new Error("Couldn't generate that change.");
    const saved = { fileName: `${job.id}-clip.mp4`, publicPath: job.clipPath };
    let seconds = job.mode === "add" ? job.outputSeconds || 8 : Math.max(4, Math.round((job.end || 0) - (job.start || 0)));
    try {
      const media = await readPublicFile(job.clipPath);
      seconds = Math.max(1, Math.round(await probeVideoDuration(media, ".mp4")));
    } catch {
      // The chosen length still labels the clip.
    }
    publishEditedFilm(project, saved, 0, seconds);
    job.status = "done";
    job.resultPath = saved.publicPath;
    delete job.error;
    await saveProject(project);
    return project;
  } catch (error) {
    job.status = "error";
    job.error = blockedEditMessage(error) || (error instanceof Error ? error.message : "Couldn't save that clip.");
    if (job.mode === "edit" && !job.clipPath) await refundEditSeconds(project.ownerId || "", job.id);
    await saveProject(project).catch(() => undefined);
    return project;
  }
}

function freshPrepare(job: VideoEditJob) {
  if (job.status !== "preparing") return false;
  const age = Date.now() - new Date(job.createdAt).getTime();
  return Number.isFinite(age) && age >= 0 && age < 3 * 60 * 1000;
}

function castNames(project: Project) {
  return project.characters
    .filter((character) => character.name.trim() && !character.isExtra)
    .map((character) => character.name.trim());
}

async function characterReference(project: Project, name: string) {
  const batches = [...project.batches].sort((left, right) => left.index - right.index);
  for (const batch of batches) {
    const hit = (batch.voiceRefs || []).find((item) => item.name.trim().toLowerCase() === name.toLowerCase());
    const src = hit?.remoteUrl || hit?.publicPath || "";
    if (src && !isProviderContentUrl(src)) return src;
  }
  if (realisticProseCast(project) || storyClipCast(project)) {
    const spans = chooseVoiceSpans(
      [name],
      batches.map((part) => ({
        index: part.index,
        voices: part.voiceCuts || part.seenContinuity || "",
        duration: part.duration || 0,
      })),
    );
    const span = spans[0];
    const part = span ? batches.find((item) => item.index === span.partIndex) : undefined;
    const src = part ? durableVideoSrc(part) : "";
    if (span && src) {
      const saved = await storeGeneratedFile({
        project,
        buffer: await cutVoiceClip(await readPublicFile(src), span.ranges),
        relativeParts: [project.id, "voices", `edit-${slugify(name)}.mp4`],
        contentType: "video/mp4",
      });
      return saved.publicPath;
    }
  }
  const character = project.characters.find((item) => item.name.trim().toLowerCase() === name.toLowerCase());
  const anchor = character?.anchorVideoRemoteUrl || character?.anchorVideoPublicPath || "";
  if (anchor) return anchor;
  throw new Error(`${name} has no reference video yet.`);
}

async function rewriteRequest(fragment: Buffer | null, mode: VideoEditMode, note: string, names: string[], cast: string[]) {
  const key = getSecrets().geminiApiKey;
  if (!key) {
    console.warn("edit rewrite skipped", "GEMINI_API_KEY is missing.");
    return { sentence: note, heard: "" };
  }
  let heard = "";
  if (mode === "edit" && fragment) {
    try {
      heard = await heardLines(key, fragment, cast);
    } catch (error) {
      console.warn("edit lines skipped", error instanceof Error ? error.message : error);
    }
  }
  try {
    const first = cleanRewrite(await askRewrite(key, fragment, mode, note, names, cast, heard), note);
    if (!opensWithRecap(first)) return { sentence: first, heard };
    return { sentence: cleanRewrite(await askRewrite(key, fragment, mode, note, names, cast, heard, "Sentence one is the change. Do not retell the clip."), note), heard };
  } catch (error) {
    console.warn("edit rewrite skipped", error instanceof Error ? error.message : error);
    if (!fragment) return { sentence: note, heard };
    try {
      return { sentence: cleanRewrite(await askRewrite(key, null, mode, note, names, cast, heard), note), heard };
    } catch (retryError) {
      console.warn("edit rewrite skipped", retryError instanceof Error ? retryError.message : retryError);
      return { sentence: note, heard };
    }
  }
}

async function askRewrite(key: string, fragment: Buffer | null, mode: VideoEditMode, note: string, names: string[], cast: string[], heard = "", nudge = "") {
  try {
    return await callRewrite(key, fragment, mode, note, names, cast, true, heard, nudge);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/thinking|budget|unknown field/i.test(message)) return callRewrite(key, fragment, mode, note, names, cast, false, heard, nudge);
    throw error;
  }
}

function opensWithRecap(text: string) {
  return /^(the scene begins|the clip (opens|begins|starts)|the original|it (starts|begins) with|first,|the fragment (opens|begins|starts)|we open|the video (opens|begins|starts)|the shot begins)/i.test(text);
}

function rewriteBrief(fragment: Buffer | null, mode: VideoEditMode, note: string, names: string[], cast: string[], heard = "", nudge = "") {
  const people = [...new Set([...names, ...cast].map((name) => name.trim()).filter(Boolean))];
  const lock = mode === "edit" && noteChangesDialogue(note);
  const task = mode === "edit"
    ? "This is an edit of the source clip, called #Video1. Write only the change. Leave out every moment that already happens and stays the same. When you point at the source clip, call it #Video1."
    : fragment
      ? "This is a new scene after the fragment. Write the new scene itself. Do not recap the fragment."
      : "This is a new scene in another place. There is no clip. Write the new scene itself, using only the people and the words they named.";
  return [
    fragment ? "Watch the fragment so you know who is who and how it is framed. Then write the change, not a summary of the clip." : "The user's note can be vague. Write the change, not a summary.",
    task,
    "The first sentence is the change. Do not start with the original shot, with someone speaking first, or with \"the scene begins\".",
    lock
      ? "Stay detailed about the change only. Name the new shot when the request changes the camera: where the camera sits, how close it is, who fills the frame, and who is left out. Then name each person and the exact words they will say."
      : "Stay detailed about the change only. Name the new shot: where the camera sits, how close it is, who fills the frame, and who is left out. Name the one person who moves or speaks, who they are, and where they are. Keep their spoken words exactly. Say the other people stay silent when a line belongs to one person.",
    noteChangesLook(note) ? editGuardLines(mode, note, people)[0] || "" : "",
    noteChangesLook(note)
      ? "Watch the clip and match that appearance change to the one person the request refers to. Do not restate anyone else's clothes, hair, or face except to say they stay the same."
      : "",
    noteNeedsSafeLook(note)
      ? "Phrase a thinner or heavier look only as the silhouette inside the same clothes. Do not write pregnancy, belly, weight, anatomy, nudity, or that a body is modified."
      : "",
    mode === "edit" && !noteAsksForOnScreenText(note)
      ? "Do not add captions, subtitles, titles, signs, or any text on screen. The user did not ask for text."
      : "",
    mode === "edit" ? speechGuard(heard, lock) : "",
    "Do not walk through the clip from the start. A video model that hears the old scene first will repeat it and skip the change.",
    people.length ? `People in this film, use these names when they match who you see: ${people.join(", ")}.` : "",
    names.length
      ? noteChangesLook(note)
        ? `These people may be in frame: ${names.join(", ")}. Only the person named in the request changes appearance.`
        : `The user pulled these people in, so they are the ones who can appear: ${names.join(", ")}.`
      : "",
    lock
      ? "Do not invent a new person or an event they did not ask for. The only new spoken words are the ones in the request. Do not give a line to someone else."
      : "Do not invent a new person, a new line, or an event they did not ask for. Do not give a line to someone else.",
    nudge,
    "",
    `User request: ${note}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function heardLines(key: string, fragment: Buffer, cast: string[]) {
  const people = cast.map((name) => name.trim()).filter(Boolean);
  const instruction = [
    "Watch this clip and write only the spoken words.",
    people.length ? `Use these names when they match who you see: ${people.join(", ")}.` : "",
    "One person per line, in the order they speak. Format: Name: \"exact words\"",
    "List every visible person. If they say nothing, write Name: silent.",
    "Keep the words exact. Do not describe the shot. Do not add a line nobody said. Do not leave a visible person off the list.",
    "If nobody speaks, write LINES: none.",
  ]
    .filter(Boolean)
    .join("\n");
  let clip = fragment;
  if (clip.length > 6_000_000) clip = await compressVideoBuffer(clip);
  try {
    return usableLines(await geminiClipText(key, instruction, clip, true, false));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!/thinking|budget|unknown field/i.test(message)) throw error;
    return usableLines(await geminiClipText(key, instruction, clip, false, false));
  }
}

function usableLines(text: string) {
  const clean = text.replace(/\*\*/g, "").replace(/@Video\d+/gi, "").trim();
  if (!clean || clean.length > 1200) return "";
  if (/^LINES:\s*none\b/i.test(clean)) return "LINES: none";
  const spoken = clean
    .split(/\n+/)
    .map((row) => row.replace(/^[-*\d.)\s]+/, "").trim())
    .filter((row) => /^\p{L}[^:]{0,40}:\s+\S/u.test(row));
  return spoken.join("\n");
}

async function callRewrite(key: string, fragment: Buffer | null, mode: VideoEditMode, note: string, names: string[], cast: string[], thinking: boolean, heard = "", nudge = "") {
  let clip = fragment;
  if (clip && clip.length > 6_000_000) clip = await compressVideoBuffer(clip);
  const instruction = rewriteBrief(clip, mode, note, names, cast, heard, nudge);
  return geminiClipText(key, instruction, clip, thinking, true);
}

async function geminiClipText(key: string, instruction: string, clip: Buffer | null, thinking: boolean, collapse: boolean) {
  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [{ text: instruction }];
  if (clip) parts.push({ inlineData: { mimeType: "video/mp4", data: clip.toString("base64") } });
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1400,
          ...(thinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      }),
    },
  );
  const json = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  if (!response.ok) throw new Error(json.error?.message || "Couldn't rewrite that request.");
  const text = (json.candidates || [])
    .flatMap((candidate) => candidate.content?.parts || [])
    .filter((part) => part.text && !part.thought)
    .map((part) => part.text || "")
    .join(collapse ? " " : "\n")
    .replace(/\*\*/g, "")
    .replace(/@Video\d+/gi, "")
    .replace(collapse ? /\s+/g : /[ \t]+/g, collapse ? " " : " ")
    .trim();
  if (!text) throw new Error("The rewrite came back empty.");
  return text;
}

function cleanRewrite(raw: string, note: string) {
  const sentence = raw.replace(/^["']+|["']+$/g, "").trim();
  if (!sentence || sentence.length > 2500) return note;
  return sentence;
}

function publishEditedFilm(project: Project, saved: { fileName: string; publicPath: string }, extraSeconds: number, fixedDuration?: number) {
  const job = project.videoEdit;
  if (!job) return;
  const clips = Array.isArray(project.clips) ? project.clips : [];
  project.clips = clips;
  if (clips.some((clip) => clip.id === job.id || clip.publicPath === saved.publicPath)) return;
  const known = clips.find((clip) => clip.publicPath === job.sourcePath);
  const delivered = projectDeliveredSrc(project);
  const base =
    known?.duration ||
    (job.sourcePath === delivered
      ? project.batches.reduce((sum, batch) => sum + (batch.duration || 0), 0) || project.targetDurationSeconds || 0
      : 0);
  const kind = job.mode === "add" ? "scene" : "edit";
  const number = clips.filter((clip) => clip.kind === kind).length + 1;
  const title = kind === "scene" ? `New scene ${number}` : `Edit ${number}`;
  const clip: ProjectClip = {
    id: job.id,
    kind,
    title,
    note: job.note,
    publicPath: saved.publicPath,
    duration: Math.max(1, Math.round(fixedDuration ?? (base || 0) + extraSeconds)),
    createdAt: nowIso(),
    sourcePath: job.sourcePath,
  };
  clips.push(clip);
}

async function withOwnerKey<T>(project: Project, run: () => Promise<T>) {
  const account = project.ownerId ? await videoAccountForUser(project.ownerId) : null;
  if (!account?.apiKey && process.env.NODE_ENV !== "development") {
    throw new Error("Add your KIE or Revana API key. Video runs on your account.");
  }
  return account?.apiKey ? withVideoAccount(account, run) : run();
}
